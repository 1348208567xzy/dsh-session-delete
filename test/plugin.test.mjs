import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pluginDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hostModule = await import(pathToFileURL(path.join(pluginDirectory, 'index.js')).href);

assert.deepEqual(hostModule.inject, [
  'connection',
  'sessions',
  'sessionPersistence',
  'workspaceRegistry',
  'agents',
]);

const ID_A = 'session-11111111-1111-4111-8111-111111111111';
const ID_B = 'session-22222222-2222-4222-8222-222222222222';
const ID_C = 'session-33333333-3333-4333-8333-333333333333';
const ID_D = 'session-44444444-4444-4444-8444-444444444444';
const ID_E = 'session-55555555-5555-4555-8555-555555555555';

async function exists(target) {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function createHarness() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-session-delete-test-'));
  const home = path.join(root, 'home');
  const sessionsRoot = path.join(home, 'sessions');
  const projectA = path.join(sessionsRoot, '--project-a--');
  const projectB = path.join(sessionsRoot, '--project-b--');
  const cacheRoot = path.join(home, 'storages', 'session_projcache', 'sessions');

  await fs.mkdir(path.join(projectA, ID_A), { recursive: true });
  await fs.mkdir(path.join(projectA, ID_B), { recursive: true });
  await fs.mkdir(path.join(projectB, ID_A), { recursive: true });
  await fs.mkdir(path.join(projectA, ID_C), { recursive: true });
  await fs.mkdir(cacheRoot, { recursive: true });

  await fs.writeFile(path.join(projectA, ID_A, 'session.v4.jsonl.zstd'), 'log-a');
  await fs.writeFile(path.join(projectB, ID_A, 'session.v4.jsonl.zstd'), 'log-a-second-copy');
  await fs.writeFile(path.join(projectA, ID_B, 'session.v4.jsonl.zstd'), 'log-b');
  await fs.writeFile(path.join(projectA, ID_C, 'session.v4.jsonl.zstd'), 'log-c');
  await fs.writeFile(path.join(projectA, 'unrelated.txt'), 'keep me');
  await fs.writeFile(path.join(cacheRoot, `${ID_A}.json`), '{"cached":true}');
  await fs.writeFile(path.join(cacheRoot, `${ID_B}.json`), '{"cached":true}');

  function createWorkspace(id, sessionIds) {
    return {
      id,
      title: id,
      path: path.join(root, id),
      sessionIds: [...sessionIds],
      detached: [],
      attached: [],
      async detachSession(sessionId) {
        this.sessionIds = this.sessionIds.filter((value) => value !== sessionId);
        this.detached.push(sessionId);
      },
      async attachSession(sessionId) {
        if (!this.sessionIds.includes(sessionId)) this.sessionIds.push(sessionId);
        this.attached.push(sessionId);
      },
    };
  }

  const workspaceA = createWorkspace('workspace-a', [ID_A, ID_B]);
  const workspaceB = createWorkspace('workspace-b', [ID_A]);
  const workspaceC = createWorkspace('workspace-c', [ID_C]);
  const workspaces = [workspaceA, workspaceB, workspaceC];
  const archived = new Set([ID_A]);
  const pinned = new Set([ID_A]);
  const archiveCalls = [];

  const workspaceRegistry = {
    list: async () => workspaces,
    async unarchiveSession(sessionId) {
      archived.delete(sessionId);
      archiveCalls.push(['unarchive', sessionId]);
    },
    async unpinSession(sessionId) {
      pinned.delete(sessionId);
      archiveCalls.push(['unpin', sessionId]);
    },
  };

  const sessions = {
    live: new Set(),
    get(sessionId) {
      return this.live.has(sessionId) ? { id: sessionId } : undefined;
    },
    list() {
      return [...this.live].map((id) => ({ id }));
    },
  };

  const agents = new Map();
  const fibers = [];

  function addEffect(label, cleanup) {
    const dispose = async () => {
      await cleanup();
    };
    Object.defineProperty(dispose, Symbol.for('cordis.effect'), {
      value: { label, children: [] },
    });
    fibers.push({ _disposables: new Set([dispose]) });
    return dispose;
  }

  function installLifecycle(sessionId, cleanup) {
    return addEffect(`agentLoop.lifecycle(${sessionId})`, cleanup);
  }

  const sessionPersistence = {
    config: { root: sessionsRoot },
    async stat(sessionId) {
      if (sessionId === ID_D) return { id: sessionId };
      for (const directory of await fs.readdir(sessionsRoot)) {
        if (await exists(path.join(sessionsRoot, directory, sessionId))) {
          return { id: sessionId };
        }
      }
      return undefined;
    },
  };

  const routes = new Map();
  const logs = [];
  const ctx = {
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route);
          return () => routes.delete(route.path);
        },
      },
    },
    sessions,
    agents: {
      get(sessionId) {
        return agents.get(sessionId);
      },
    },
    registry: {
      values() {
        return [{ fibers }];
      },
    },
    sessionPersistence,
    workspaceRegistry,
    logger: {
      info(message) {
        logs.push(['info', message]);
      },
      warn(message, error) {
        logs.push(['warn', message, error]);
      },
    },
    effect(factory) {
      factory();
    },
  };

  hostModule.apply(ctx);
  const route = routes.get('/api/session-delete');
  assert.ok(route, 'the host route must be registered');
  assert.deepEqual(route.methods, ['POST']);
  assert.equal(route.requestBody, 'buffered');
  assert.equal(typeof route.fetch, 'function');

  async function request(sessionId) {
    const response = await route.fetch(
      new Request('http://localhost/api/session-delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      }),
    );
    return { status: response.status, body: await response.json() };
  }

  async function requestRaw(body) {
    const response = await route.fetch(
      new Request('http://localhost/api/session-delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
    );
    return { status: response.status, body: await response.json() };
  }

  async function dispose() {
    await fs.rm(root, { recursive: true, force: true });
  }

  return {
    root,
    home,
    sessionsRoot,
    projectA,
    projectB,
    cacheRoot,
    workspaceA,
    workspaceB,
    workspaceC,
    archived,
    pinned,
    archiveCalls,
    sessions,
    agents,
    fibers,
    addEffect,
    installLifecycle,
    logs,
    request,
    requestRaw,
    dispose,
  };
}

const harness = await createHarness();
try {
  {
    const result = await harness.requestRaw('{');
    assert.equal(result.status, 400);
    assert.equal(result.body.code, 'BAD_REQUEST');
  }

  {
    const result = await harness.request('not-a-session');
    assert.equal(result.status, 400);
    assert.equal(result.body.code, 'INVALID_SESSION_ID');
  }

  {
    const result = await harness.request(ID_E);
    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'NOT_FOUND');
  }

  {
    const result = await harness.request(ID_D);
    assert.equal(result.status, 500);
    assert.equal(result.body.code, 'STORE_LAYOUT');
    assert.equal(await exists(path.join(harness.sessionsRoot, 'unrelated.txt')), false);
  }

  {
    harness.sessions.live.add(ID_B);
    const result = await harness.request(ID_B);
    assert.equal(result.status, 409);
    assert.equal(result.body.code, 'SESSION_ACTIVE');
    assert.equal(
      await exists(path.join(harness.projectA, ID_B, 'session.v4.jsonl.zstd')),
      true,
    );
    assert.ok(harness.workspaceA.sessionIds.includes(ID_B));
    harness.sessions.live.delete(ID_B);
  }

  {
    const result = await harness.request(ID_A);
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.sessionId, ID_A);
    assert.equal(result.body.releasedLiveAgent, false);
    assert.equal(result.body.removedDirectories, 2);
    assert.equal(result.body.removedCacheFiles, 1);
    assert.deepEqual(result.body.warnings, []);
    assert.equal(await exists(path.join(harness.projectA, ID_A)), false);
    assert.equal(await exists(path.join(harness.projectB, ID_A)), false);
    assert.equal(await exists(path.join(harness.cacheRoot, `${ID_A}.json`)), false);
    assert.equal(await exists(path.join(harness.cacheRoot, `${ID_B}.json`)), true);
    assert.equal(await exists(path.join(harness.projectA, 'unrelated.txt')), true);
    assert.equal(await exists(path.join(harness.projectA, ID_B, 'session.v4.jsonl.zstd')), true);
    assert.equal(harness.workspaceA.sessionIds.includes(ID_A), false);
    assert.equal(harness.workspaceB.sessionIds.includes(ID_A), false);
    assert.equal(harness.archived.has(ID_A), false);
    assert.equal(harness.pinned.has(ID_A), false);
    assert.ok(harness.archiveCalls.some(([action, id]) => action === 'unarchive' && id === ID_A));
    assert.ok(harness.archiveCalls.some(([action, id]) => action === 'unpin' && id === ID_A));
  }

  {
    const originalRemove = fs.rm;
    fs.rm = async () => {
      throw new Error('simulated delete failure');
    };
    try {
      const result = await harness.request(ID_C);
      assert.equal(result.status, 500);
      assert.equal(result.body.code, 'DELETE_FAILED');
      assert.equal(
        await exists(path.join(harness.projectA, ID_C, 'session.v4.jsonl.zstd')),
        true,
      );
      assert.ok(harness.workspaceC.sessionIds.includes(ID_C));
      assert.deepEqual(harness.workspaceC.attached, [ID_C]);
    } finally {
      fs.rm = originalRemove;
    }
  }

  {
    const result = await harness.request(ID_A);
    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'NOT_FOUND');
  }
} finally {
  await harness.dispose();
}

{
  const liveHarness = await createHarness();
  const lifecycleCalls = [];
  try {
    liveHarness.sessions.live.add(ID_B);
    liveHarness.archived.add(ID_B);
    liveHarness.pinned.add(ID_B);
    liveHarness.agents.set(ID_B, { status: 'running' });
    liveHarness.installLifecycle(ID_B, () => {
      lifecycleCalls.push(ID_B);
      liveHarness.sessions.live.delete(ID_B);
      liveHarness.agents.delete(ID_B);
    });

    const running = await liveHarness.request(ID_B);
    assert.equal(running.status, 409);
    assert.equal(running.body.code, 'SESSION_RUNNING');
    assert.equal(liveHarness.sessions.live.has(ID_B), true);
    assert.equal(liveHarness.agents.has(ID_B), true);
    assert.deepEqual(lifecycleCalls, []);
    assert.equal(
      await exists(path.join(liveHarness.projectA, ID_B, 'session.v4.jsonl.zstd')),
      true,
    );
    assert.ok(liveHarness.workspaceA.sessionIds.includes(ID_B));

    liveHarness.agents.get(ID_B).status = 'idle';
    const released = await liveHarness.request(ID_B);
    assert.equal(released.status, 200);
    assert.equal(released.body.ok, true);
    assert.equal(released.body.releasedLiveAgent, true);
    assert.equal(released.body.removedDirectories, 1);
    assert.equal(released.body.removedCacheFiles, 1);
    assert.deepEqual(released.body.warnings, []);
    assert.deepEqual(lifecycleCalls, [ID_B]);
    assert.equal(liveHarness.sessions.live.has(ID_B), false);
    assert.equal(liveHarness.agents.has(ID_B), false);
    assert.equal(await exists(path.join(liveHarness.projectA, ID_B)), false);
    assert.equal(await exists(path.join(liveHarness.cacheRoot, `${ID_B}.json`)), false);
    assert.equal(liveHarness.workspaceA.sessionIds.includes(ID_B), false);
    assert.equal(liveHarness.archived.has(ID_B), false);
    assert.equal(liveHarness.pinned.has(ID_B), false);

    // A live session whose internal lifecycle effect cannot be located must
    // never be detached or deleted behind its back.
    liveHarness.sessions.live.add(ID_C);
    liveHarness.agents.set(ID_C, { status: 'idle' });
    const unknownEffect = await liveHarness.request(ID_C);
    assert.equal(unknownEffect.status, 409);
    assert.equal(unknownEffect.body.code, 'SESSION_ACTIVE');
    assert.equal(liveHarness.sessions.live.has(ID_C), true);
    assert.equal(
      await exists(path.join(liveHarness.projectA, ID_C, 'session.v4.jsonl.zstd')),
      true,
    );
    assert.ok(liveHarness.workspaceC.sessionIds.includes(ID_C));
  } finally {
    await liveHarness.dispose();
  }
}

{
  const failureHarness = await createHarness();
  try {
    failureHarness.sessions.live.add(ID_B);
    failureHarness.agents.set(ID_B, { status: 'idle' });
    failureHarness.installLifecycle(ID_B, () => {
      throw new Error('simulated release failure');
    });

    const failed = await failureHarness.request(ID_B);
    assert.equal(failed.status, 500);
    assert.equal(failed.body.code, 'SESSION_RELEASE_FAILED');
    assert.match(failed.body.message, /simulated release failure/);
    assert.equal(failureHarness.sessions.live.has(ID_B), true);
    assert.equal(
      await exists(path.join(failureHarness.projectA, ID_B, 'session.v4.jsonl.zstd')),
      true,
    );
    assert.ok(failureHarness.workspaceA.sessionIds.includes(ID_B));
    assert.equal(failureHarness.archiveCalls.length, 0);
  } finally {
    await failureHarness.dispose();
  }
}

// The client module is loaded through DSH's browser ModuleLoader, not Node's.
let loadedClientModule;
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      loadedClientModule = definition;
    },
  },
};
await import(`${pathToFileURL(path.join(pluginDirectory, 'client.js')).href}?test=${Date.now()}`);
assert.equal(loadedClientModule.id, 'dsh-session-delete');

const fakeReact = {
  useState(initialValue) {
    return [initialValue, () => {}];
  },
  createElement(type, props, ...children) {
    return { type, props: { ...(props || {}), children } };
  },
};
const clientPlugin = loadedClientModule.factory((request) => {
  assert.equal(request, 'react');
  return fakeReact;
});
assert.deepEqual(clientPlugin.inject, ['slots', 'sessions']);

const registrations = [];
const slotCalls = [];
let menuClosed = false;
let refreshCalls = 0;
clientPlugin.apply({
  sessions: {
    async refresh() {
      refreshCalls += 1;
    },
  },
  slots: {
    inject(name, callback) {
      slotCalls.push(name);
      callback();
    },
    register(definition, component) {
      registrations.push({ definition, component });
    },
  },
});
await Promise.resolve();
assert.deepEqual(slotCalls, ['sidebar.workspaces.session.menu.item']);
assert.equal(registrations.length, 1);
assert.equal(refreshCalls, 1, 'loading the plugin reconciles any stale session-list rows');
assert.deepEqual(registrations[0].definition, {
  name: 'sidebar.workspaces.session.menu.item',
  id: 'delete-session',
  order: 500,
});

const wrapper = registrations[0].component({
  sessionId: ID_A,
  displayTitle: '测试会话',
  useMenuOpenState() {
    return [true, (open) => {
      if (!open) menuClosed = true;
    }];
  },
});
assert.equal(typeof wrapper.type, 'function');
const tree = wrapper.type(wrapper.props);
assert.equal(tree.type, 'button');
assert.equal(tree.props.role, 'menuitem');
assert.equal(tree.props.type, 'button');
assert.equal(tree.props.children[1].props.children[0], '删除会话');
assert.equal(typeof tree.props.onClick, 'function');
assert.equal(menuClosed, false);

function fakeElement(tagName) {
  return {
    tagName,
    style: {},
    attributes: {},
    children: [],
    listeners: {},
    open: false,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    addEventListener(type, listener) {
      (this.listeners[type] ||= []).push(listener);
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    focus() {},
    remove() {},
  };
}

function descendantElements(node, output = []) {
  for (const child of node.children || []) {
    if (typeof child === 'object' && child !== null) {
      output.push(child);
      descendantElements(child, output);
    }
  }
  return output;
}

const fakeDocument = {
  body: fakeElement('body'),
  createElement: fakeElement,
  createElementNS(_namespace, tagName) {
    return fakeElement(tagName);
  },
};
globalThis.document = fakeDocument;
const fetchCalls = [];
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url, init });
  return {
    ok: true,
    status: 200,
    async json() {
      return { ok: true, sessionId: ID_C };
    },
  };
};

const clickPromise = tree.props.onClick({ stopPropagation() {} });
await new Promise((resolve) => setTimeout(resolve, 0));
const confirmButton = descendantElements(fakeDocument.body)
  .find((element) => element.tagName === 'button' && element.textContent === '永久删除');
assert.ok(confirmButton, 'confirmation dialog must have a permanent-delete button');
for (const listener of confirmButton.listeners.click || []) listener({});
await clickPromise;

assert.equal(fetchCalls.length, 1);
assert.equal(fetchCalls[0].url, '/api/session-delete');
assert.deepEqual(JSON.parse(fetchCalls[0].init.body), { sessionId: ID_A });
assert.equal(menuClosed, true);
assert.equal(refreshCalls, 2, 'a successful deletion refreshes the client session list');

delete globalThis.document;
delete globalThis.fetch;

console.log('plugin tests passed');
