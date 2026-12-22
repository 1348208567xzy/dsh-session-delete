# dsh-session-delete

一个给 [DeepSeek Harness](https://github.com/deepseek-ai/DeepSeek-Harness) 用的本地插件：在侧栏会话的右键菜单中添加 **「删除会话」**，确认后把该会话连同本地记录一起永久删除。

[![Tests](https://github.com/1348208567xzy/dsh-session-delete/actions/workflows/test.yml/badge.svg)](https://github.com/1348208567xzy/dsh-session-delete/actions/workflows/test.yml)

## 功能

- 在会话右键菜单中添加红色的 **「删除会话」** 菜单项。
- 确认后永久删除该会话的本地聊天记录和投影缓存，同时从侧栏、所属工作区、归档和置顶状态中移除。
- 删除完成后立即刷新会话列表，不会在 **「未分组」** 里留下已删除会话的残影。
- 可以删除最近查看过、当前空闲但仍在内存中的会话：先安全关闭会话再删除。
- 正在生成回复的会话不会被强行删除，会提示先停止回复。
- 保留工作区里的项目源码和普通文件；只删除会话数据。
- 所有操作都在本机完成，不向外部发送会话内容。

> **警告：删除是永久的，不会进入回收站，也没有内置撤销。** 删除前请确认不再需要该会话。

## 安装

已在 Windows 版 DeepSeek Harness Desktop `0.3.0-rc.4` 上测试。

### 从 GitHub 安装

1. 打开 DeepSeek Harness，在侧栏点击 **「插件」**。
2. 点击 **「添加插件」**。
3. 填入仓库地址：

   ```text
   https://github.com/1348208567xzy/dsh-session-delete
   ```

4. 点击 **「安装」**，按界面提示启用插件。

### 从本地目录安装

```bash
git clone https://github.com/1348208567xzy/dsh-session-delete.git
```

然后在 **「添加插件」** 中填入克隆后的目录绝对路径。支持 `plugin_manager` 的 Agent 会话也可以直接安装这个本地目录。

## 使用

1. 在侧栏找到不需要的会话，右键点击。
2. 选择 **「删除会话」**。
3. 在确认对话框中点击 **「永久删除」**。

如果会话正在进行回复，请先停止回复再删除。删除成功后会立即从列表消失；如果失败，界面会显示原因，未完成的删除会尽量回滚，不会把会话留在不可见状态。

### 会删掉哪些内容

| 内容 | 是否删除 |
| --- | --- |
| `~/.dsh/sessions/<项目>/session-<会话ID>/` 会话日志目录 | 是 |
| `~/.dsh/storages/session_projcache/sessions/session-<会话ID>.json` 投影缓存 | 是 |
| 工作区中的会话成员关系、归档 / 置顶状态 | 是（清掉） |
| 工作区项目目录里的源码、文档和普通文件 | 否 |

会话 ID 会经过严格格式校验；查找时会在所有项目目录下查找同一会话 ID 的日志副本。桌面端路径以实际安装的 `~/.dsh` 目录为准。

## 兼容性

插件通过 DeepSeek Harness 的 Host / Client 插件接口工作。为了能安全删除「空闲但仍被界面保留在内存中」的会话，它使用了当前版本 Cordis 运行时中带名称的生命周期清理 effect 来关闭代理；如果未来 DSH 的内部结构变化导致无法确认生命周期，插件会**拒绝删除并报错**，而不会直接删除仍被占用的文件。

DSH 升级后如果右键菜单没有出现或删除失败，请先在本仓库提交 issue，并附上 DSH 版本与错误信息。

## 开发与测试

```bash
node test/plugin.test.mjs
```

测试使用临时目录和模拟的 DSH `ctx`，覆盖：

- 非法会话 ID、缺失会话、目录定位与多工作区删除；
- 会话日志、投影缓存、归档 / 置顶状态清理；
- 失败回滚与部分删除错误提示；
- 空闲但仍存活的会话释放、正在运行的会话保护；
- 删除成功后客户端刷新会话列表。

项目没有第三方运行时依赖，Node.js 版本要求见 `package.json`。

### 目录结构

```text
.
├─ index.js              Host 端：路由、校验、释放会话、删除文件
├─ client.js             客户端：右键菜单项、确认对话框、刷新列表
├─ cordis.patch.yml      DSH 插件注册补丁
├─ locale/               插件管理器的中英文文案
├─ docs/                 插件详情说明
├─ icon.svg              插件图标
├─ test/plugin.test.mjs  自动化测试
└─ .github/workflows/    GitHub Actions 测试
```

## English

**dsh-session-delete** adds a **Delete session** action to the right-click menu of sessions in DeepSeek Harness. After confirmation, it permanently removes the session and its local logs from disk, detaches it from workspaces, clears its archived/pinned state, and refreshes the sidebar so no ghost row remains under **Ungrouped**. Project source files are untouched.

To install, open **Plugins → Add plugin** in DeepSeek Harness and paste:

```text
https://github.com/1348208567xzy/dsh-session-delete
```

**Deletion is permanent and cannot be undone.** A session that is currently generating a reply must be stopped first.

## License

[MIT](LICENSE)
