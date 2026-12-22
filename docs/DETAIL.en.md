# Session Delete

Adds **Delete session** to the context menu of a session in the sidebar.

After you confirm the dialog, the session is removed from the sidebar and its workspace, its archived and pinned state is cleared, and its local chat log and rebuildable projection cache are permanently deleted. The session list refreshes immediately afterwards, so deleted sessions do not remain behind under **Ungrouped**. This cannot be undone, but project files in the workspace are not touched.

Recently viewed sessions that are not generating a reply can also be deleted: the plugin closes the session safely before removing its files. If a reply is currently being generated, stop it first and try again.
