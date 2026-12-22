import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROUTE = '/api/session-delete';
const SESSION_ID_PATTERN = /^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const inject = ['connection', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'agents'];

function response(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}

function failure(status, code, message) {
  return response({ ok: false, code, message }, status);
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function warn(ctx, message, error) {
  try {
    if (error === undefined) ctx.logger?.warn?.(message);
    else ctx.logger?.warn?.(message, error);
  } catch {
    // Logging must never change the outcome of a delete request.
  }
}

function hasEffectLabel(dispose, label) {
  let descriptors;
  try {
    descriptors = Object.getOwnPropertySymbols(dispose);
  } catch {
    return false;
  }
  for (const symbol of descriptors) {
    try {
      const metadata = dispose[symbol];
      if (metadata && typeof metadata === 'object' && metadata.label === label) return true;
    } catch {
      // A throwing property cannot identify the lifecycle effect.
    }
  }
  return false;
}

/**
 * Find the owner effect that created an agent for this session.
 *
 * DSH has no public "dispose one agent" method. The agent loop nevertheless
 * registers its per-agent cleanup as a named Cordis effect. Reading the public
 * runtime registry lets us invoke that very cleanup (abort, wait for idle,
 * dispose the scope, close and detach the session) without deleting files under
 * an open writer. If DSH's internals ever change, the caller gets zero or
 * multiple matches and refuses to delete rather than guessing.
 */
function findLifecycleEffects(ctx, sessionId) {
  const label = `agentLoop.lifecycle(${sessionId})`;
  const registry = ctx.registry;
  if (!registry || typeof registry.values !== 'function') return [];

  const found = new Set();
  let runtimes;
  try {
    runtimes = registry.values();
  } catch {
    return [];
  }
  for (const runtime of runtimes) {
    let fibers;
    try {
      fibers = runtime?.fibers;
    } catch {
      continue;
    }
    if (!fibers || typeof fibers[Symbol.iterator] !== 'function') continue;
    for (const fiber of fibers) {
      let disposables;
      try {
        disposables = fiber?._disposables;
      } catch {
        continue;
      }
      if (!disposables || typeof disposables[Symbol.iterator] !== 'function') continue;
      for (const dispose of disposables) {
        if (typeof dispose === 'function' && hasEffectLabel(dispose, label)) found.add(dispose);
      }
    }
  }
  return [...found];
}

/**
 * Locate the JSONL log directories belonging to one session.
 * The session id is validated before this helper is called, so it cannot
 * contain path separators or traverse out of the configured sessions root.
 */
async function findSessionDirectories(root, sessionId) {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch (error) {
    const wrapped = new Error(`无法读取会话存储目录：${errorMessage(error)}`);
    wrapped.code = 'STORE_UNAVAILABLE';
    wrapped.cause = error;
    throw wrapped;
  }

  const directories = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, entry.name, sessionId);
    try {
      const stat = await fs.lstat(directory);
      if (stat.isDirectory()) directories.push(directory);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') continue;
      throw error;
    }
  }
  return directories;
}

async function reattachWorkspaces(workspaces, sessionId, ctx) {
  for (let index = workspaces.length - 1; index >= 0; index -= 1) {
    try {
      await workspaces[index].attachSession(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 回滚工作区挂接失败：${sessionId}`, error);
    }
  }
}

async function removeProjectionCache(root, sessionId, ctx) {
  const cacheFile = path.join(
    path.dirname(root),
    'storages',
    'session_projcache',
    'sessions',
    `${sessionId}.json`,
  );
  try {
    await fs.unlink(cacheFile);
    return { removed: 1, warning: undefined };
  } catch (error) {
    if (error?.code === 'ENOENT') return { removed: 0, warning: undefined };
    warn(ctx, `[session-delete] 清理投影缓存失败：${sessionId}`, error);
    return { removed: 0, warning: `投影缓存未能删除：${errorMessage(error)}` };
  }
}

async function handleDelete(ctx, request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return failure(400, 'BAD_REQUEST', '请求内容不是有效的 JSON。');
  }

  const sessionId = body && typeof body.sessionId === 'string' ? body.sessionId : '';
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    return failure(400, 'INVALID_SESSION_ID', '无效的会话 ID。');
  }

  // Read-only validation happens before releasing a live session. A live
  // session without a materialized log must not be torn down and then reported
  // as a store-layout failure.
  let live;
  try {
    live = ctx.sessions.get(sessionId) !== undefined;
  } catch (error) {
    warn(ctx, `[session-delete] 检查会话运行状态失败：${sessionId}`, error);
    return failure(500, 'LIVE_CHECK_FAILED', `无法检查会话状态：${errorMessage(error)}`);
  }

  const root = ctx.sessionPersistence?.config?.root;
  if (typeof root !== 'string' || root.length === 0) {
    return failure(501, 'UNSUPPORTED_STORE', '当前会话存储未提供可删除的本地存储目录。');
  }
  const resolvedRoot = path.resolve(root);

  let directories;
  try {
    directories = await findSessionDirectories(resolvedRoot, sessionId);
  } catch (error) {
    warn(ctx, `[session-delete] 查找会话目录失败：${sessionId}`, error);
    return failure(500, error?.code === 'STORE_UNAVAILABLE' ? error.code : 'STORE_SCAN_FAILED', errorMessage(error));
  }

  if (directories.length === 0) {
    if (live) {
      return failure(
        409,
        'SESSION_PENDING',
        '该会话尚未保存到磁盘，请稍后再试。',
      );
    }
    let stored;
    try {
      stored = await ctx.sessionPersistence.stat(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 查询会话记录失败：${sessionId}`, error);
      return failure(500, 'STORE_LOOKUP_FAILED', `无法查询会话记录：${errorMessage(error)}`);
    }
    if (stored) {
      return failure(
        500,
        'STORE_LAYOUT',
        '会话记录仍存在，但在配置的会话存储目录中找不到对应的日志文件夹。请检查会话存储配置后重试。',
      );
    }
    return failure(404, 'NOT_FOUND', '该会话已经不存在，可能已被删除。');
  }

  let owners;
  try {
    const workspaces = await ctx.workspaceRegistry.list();
    owners = workspaces.filter(
      (workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId),
    );
  } catch (error) {
    warn(ctx, `[session-delete] 查询会话所属工作区失败：${sessionId}`, error);
    return failure(500, 'WORKSPACE_LOOKUP_FAILED', `无法查询会话所属工作区：${errorMessage(error)}`);
  }

  // Closing a recently viewed session must release its live agent first. Its
  // writer would otherwise recreate the log or fail after the files disappear.
  // Running turns are rejected; an idle agent is released through exactly the
  // lifecycle effect its owner registered, then verified gone from `sessions`.
  let releasedLiveAgent = false;
  if (live) {
    let agent;
    try {
      agent = ctx.agents?.get?.(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 读取会话代理状态失败：${sessionId}`, error);
      return failure(500, 'AGENT_STATUS_FAILED', `无法检查会话代理状态：${errorMessage(error)}`);
    }
    if (agent?.status === 'running') {
      return failure(
        409,
        'SESSION_RUNNING',
        '该会话正在生成回复。请先停止当前回复，再重试删除。',
      );
    }

    const effects = findLifecycleEffects(ctx, sessionId);
    if (effects.length !== 1) {
      warn(
        ctx,
        `[session-delete] 未找到唯一的安全清理入口：${sessionId}（找到 ${effects.length} 个）`,
      );
      return failure(
        409,
        'SESSION_ACTIVE',
        '该会话仍被程序占用，暂时无法安全删除。请重新启动应用后再试。',
      );
    }

    // A turn could have started while the cleanup effect was being located.
    try {
      agent = ctx.agents?.get?.(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 再次读取会话代理状态失败：${sessionId}`, error);
      return failure(500, 'AGENT_STATUS_FAILED', `无法检查会话代理状态：${errorMessage(error)}`);
    }
    if (agent?.status === 'running') {
      return failure(
        409,
        'SESSION_RUNNING',
        '该会话正在生成回复。请先停止当前回复，再重试删除。',
      );
    }

    try {
      await effects[0]();
    } catch (error) {
      warn(ctx, `[session-delete] 释放在用会话失败：${sessionId}`, error);
      return failure(
        500,
        'SESSION_RELEASE_FAILED',
        `无法安全关闭该会话：${errorMessage(error)}`,
      );
    }

    let stillLive;
    try {
      stillLive = ctx.sessions.get(sessionId) !== undefined;
    } catch (error) {
      warn(ctx, `[session-delete] 复查会话释放状态失败：${sessionId}`, error);
      return failure(500, 'LIVE_CHECK_FAILED', `无法复查会话状态：${errorMessage(error)}`);
    }
    if (stillLive) {
      warn(ctx, `[session-delete] 清理入口已执行但会话仍处于打开状态：${sessionId}`);
      return failure(
        409,
        'SESSION_ACTIVE',
        '该会话仍被程序占用，暂时无法安全删除。请重新启动应用后再试。',
      );
    }
    releasedLiveAgent = true;
  }

  const detached = [];
  try {
    for (const workspace of owners) {
      await workspace.detachSession(sessionId);
      detached.push(workspace);
    }
  } catch (error) {
    warn(ctx, `[session-delete] 从工作区移除会话失败：${sessionId}`, error);
    await reattachWorkspaces(detached, sessionId, ctx);
    return failure(500, 'DETACH_FAILED', `无法从工作区移除会话：${errorMessage(error)}`);
  }

  let removedDirectories = 0;
  try {
    for (const directory of directories) {
      await fs.rm(directory, {
        recursive: true,
        force: false,
        maxRetries: 4,
        retryDelay: 120,
      });
      removedDirectories += 1;
    }
  } catch (error) {
    warn(ctx, `[session-delete] 删除会话文件失败：${sessionId}`, error);
    if (removedDirectories === 0) {
      await reattachWorkspaces(detached, sessionId, ctx);
      return failure(500, 'DELETE_FAILED', `无法删除会话文件：${errorMessage(error)}`);
    }
    return failure(
      500,
      'DELETE_PARTIAL',
      `部分会话文件已删除，但清理没有全部完成：${errorMessage(error)}。请稍后重试。`,
    );
  }

  const warnings = [];
  const archiveState = ctx.workspaceRegistry;
  if (typeof archiveState.unarchiveSession === 'function') {
    try {
      await archiveState.unarchiveSession(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 清理归档状态失败：${sessionId}`, error);
      warnings.push(`归档状态未能清理：${errorMessage(error)}`);
    }
  }
  if (typeof archiveState.unpinSession === 'function') {
    try {
      await archiveState.unpinSession(sessionId);
    } catch (error) {
      warn(ctx, `[session-delete] 清理置顶状态失败：${sessionId}`, error);
      warnings.push(`置顶状态未能清理：${errorMessage(error)}`);
    }
  }

  const cache = await removeProjectionCache(resolvedRoot, sessionId, ctx);
  if (cache.warning) warnings.push(cache.warning);

  try {
    ctx.logger?.info?.(
      `[session-delete] 已删除会话 ${sessionId}（${removedDirectories} 个日志目录，${cache.removed} 个投影缓存文件）`,
    );
  } catch {
    // Ignore logging failures after the delete has succeeded.
  }

  return response({
    ok: true,
    sessionId,
    releasedLiveAgent,
    removedDirectories,
    removedCacheFiles: cache.removed,
    warnings,
  });
}

export function apply(ctx) {
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: (request) => handleDelete(ctx, request),
      }),
    'session-delete: /api/session-delete',
  );
}
