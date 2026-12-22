window.__ModuleLoader__.load({
  id: 'dsh-session-delete',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const DELETE_ENDPOINT = '/api/session-delete';
    const pendingSessions = new Set();
    let dialogSequence = 0;

    function assignStyle(element, style) {
      Object.assign(element.style, style);
      return element;
    }

    function state(target) {
      const styles = {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        width: '100vw',
        maxWidth: 'none',
        height: '100vh',
        maxHeight: 'none',
        margin: '0',
        padding: '24px',
        border: '0',
        background: 'rgba(0, 0, 0, 0.44)',
        color: 'var(--dsw-alias-label-primary, #ececec)',
        fontFamily: 'inherit',
        overflow: 'auto',
      };
      return assignStyle(target, styles);
    }

    function createDialog() {
      const dialog = document.createElement('dialog');
      dialog.setAttribute('aria-modal', 'true');
      assignStyle(dialog, {
        position: 'fixed',
        inset: '0',
        boxSizing: 'border-box',
        width: '100vw',
        maxWidth: 'none',
        height: '100vh',
        maxHeight: 'none',
        margin: '0',
        padding: '24px',
        border: '0',
        background: 'rgba(0, 0, 0, 0.44)',
        color: 'var(--dsw-alias-label-primary, #ececec)',
        fontFamily: 'inherit',
        overflow: 'auto',
      });
      return dialog;
    }

    function createWarningIcon() {
      const namespace = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(namespace, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '22');
      svg.setAttribute('height', '22');
      svg.setAttribute('aria-hidden', 'true');
      assignStyle(svg, {
        flex: '0 0 auto',
        marginTop: '1px',
        color: 'var(--dsw-alias-state-error-primary, #ef6468)',
      });
      const outline = document.createElementNS(namespace, 'path');
      outline.setAttribute('d', 'M12 3.5 21.5 20H2.5L12 3.5Z');
      outline.setAttribute('fill', 'none');
      outline.setAttribute('stroke', 'currentColor');
      outline.setAttribute('stroke-width', '1.8');
      outline.setAttribute('stroke-linejoin', 'round');
      const stem = document.createElementNS(namespace, 'path');
      stem.setAttribute('d', 'M12 9v5');
      stem.setAttribute('fill', 'none');
      stem.setAttribute('stroke', 'currentColor');
      stem.setAttribute('stroke-width', '1.8');
      stem.setAttribute('stroke-linecap', 'round');
      const dot = document.createElementNS(namespace, 'circle');
      dot.setAttribute('cx', '12');
      dot.setAttribute('cy', '17');
      dot.setAttribute('r', '1');
      dot.setAttribute('fill', 'currentColor');
      svg.append(outline, stem, dot);
      return svg;
    }

    function createButton(label, options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      const primary = options?.primary === true;
      assignStyle(button, {
        minWidth: '72px',
        height: '36px',
        padding: '0 14px',
        border: '0',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        boxSizing: 'border-box',
        background: primary
          ? 'var(--dsw-alias-state-error-primary, #e5484d)'
          : 'transparent',
        color: primary
          ? 'var(--dsw-alias-label-primary-foreground, #ffffff)'
          : 'var(--dsw-alias-label-primary, #ececec)',
        fontFamily: 'inherit',
        fontSize: '14px',
        fontWeight: primary ? '500' : '400',
        lineHeight: '22px',
        cursor: 'pointer',
        transition: 'background-color 120ms ease',
      });
      button.addEventListener('mouseenter', () => {
        if (primary) button.style.filter = 'brightness(1.08)';
        else button.style.backgroundColor = 'var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08))';
      });
      button.addEventListener('mouseleave', () => {
        if (primary) button.style.filter = '';
        else button.style.backgroundColor = 'transparent';
      });
      return button;
    }

    function openDialog(options) {
      return new Promise((resolve) => {
        const dialog = createDialog();
        const card = document.createElement('div');
        dialogSequence += 1;
        const titleId = `dsh-session-delete-title-${dialogSequence}`;
        const descriptionId = `dsh-session-delete-description-${dialogSequence}`;
        dialog.setAttribute('aria-labelledby', titleId);
        dialog.setAttribute('aria-describedby', descriptionId);

        assignStyle(card, {
          boxSizing: 'border-box',
          width: 'min(400px, 100%)',
          padding: '24px',
          border: '1px solid rgba(255, 255, 255, 0.06)',
          borderRadius: 'var(--dsw-radius-panel, 16px)',
          background: 'var(--dsw-alias-bg-layer-2, #24262b)',
          boxShadow: 'var(--dsw-elevation-prominent, 0 18px 48px rgba(0, 0, 0, 0.42))',
          color: 'var(--dsw-alias-label-primary, #ececec)',
          display: 'flex',
          flexDirection: 'column',
          textAlign: 'left',
        });

        const heading = document.createElement('div');
        assignStyle(heading, {
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          marginBottom: '12px',
        });
        const title = document.createElement('div');
        title.id = titleId;
        title.textContent = options.title;
        assignStyle(title, {
          flex: '1 1 auto',
          minWidth: '0',
          fontFamily: 'inherit',
          fontSize: '16px',
          fontWeight: '600',
          lineHeight: '24px',
          color: 'var(--dsw-alias-label-primary, #ececec)',
          overflowWrap: 'anywhere',
        });
        heading.append(createWarningIcon(), title);

        const message = document.createElement('p');
        message.id = descriptionId;
        message.textContent = options.message;
        assignStyle(message, {
          margin: '0',
          color: 'var(--dsw-alias-label-secondary, #b8b8b8)',
          fontSize: '14px',
          lineHeight: '22px',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        });
        const bodyParts = [heading, message];

        if (typeof options.detail === 'string' && options.detail.length > 0) {
          const detail = document.createElement('p');
          detail.textContent = options.detail;
          assignStyle(detail, {
            margin: '10px 0 0',
            color: 'var(--dsw-alias-label-tertiary, #8d8d8d)',
            fontSize: '13px',
            lineHeight: '20px',
          });
          bodyParts.push(detail);
        }

        const actions = document.createElement('div');
        assignStyle(actions, {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '8px',
          marginTop: '24px',
        });

        const confirmButton = createButton(options.confirmLabel, {
          primary: options.danger === true,
        });
        let cancelButton;
        if (typeof options.cancelLabel === 'string') {
          cancelButton = createButton(options.cancelLabel, { primary: false });
          actions.append(cancelButton);
        }
        actions.append(confirmButton);
        bodyParts.push(actions);
        card.append(...bodyParts);
        dialog.append(card);

        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          if (dialog.open) dialog.close();
          dialog.remove();
          resolve(value);
        };

        if (cancelButton) cancelButton.addEventListener('click', () => finish(false));
        confirmButton.addEventListener('click', () => finish(true));
        dialog.addEventListener('cancel', (event) => {
          event.preventDefault();
          finish(cancelButton ? false : true);
        });
        dialog.addEventListener('click', (event) => {
          if (event.target === dialog) finish(cancelButton ? false : true);
        });

        document.body.append(dialog);
        dialog.showModal();
        state(dialog);
        (cancelButton || confirmButton).focus();
      });
    }

    function confirmDelete(title) {
      const safeTitle = typeof title === 'string' && title.trim().length > 0 ? title : '未命名会话';
      return openDialog({
        title: '永久删除会话？',
        message: `将从侧栏和会话列表中移除“${safeTitle}”，并永久删除这条会话保存在本地的全部记录和文件。此操作无法恢复。`,
        detail: '不会删除工作区中的项目文件。',
        confirmLabel: '永久删除',
        cancelLabel: '取消',
        danger: true,
      });
    }

    function showNotice(title, message) {
      return openDialog({
        title,
        message,
        confirmLabel: '知道了',
      });
    }

    async function requestDelete(sessionId) {
      let response;
      try {
        response = await fetch(DELETE_ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        });
      } catch (error) {
        const wrapped = new Error('无法连接到 DeepSeek Harness 服务。请确认应用仍在运行后重试。');
        wrapped.cause = error;
        throw wrapped;
      }

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        // The status code and fallback message below still explain the failure.
      }
      if (!response.ok || payload?.ok !== true) {
        const error = new Error(
          payload?.message || `删除请求失败（HTTP ${response.status}）。`,
        );
        error.code = payload?.code;
        throw error;
      }
      return payload;
    }

    function TrashIcon() {
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: 14,
          height: 14,
          'aria-hidden': true,
          style: { flex: '0 0 auto', display: 'block' },
        },
        h('path', {
          d: 'M4 7h16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M6.2 7 7.3 19a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.8 7',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M10 11v5.5M14 11v5.5',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
      );
    }

    function DeleteSessionMenuItem(props) {
      const { sessionId, displayTitle } = props;
      const [, setMenuOpen] = props.useMenuOpenState();
      const [active, setActive] = React.useState(false);

      const handleClick = async (event) => {
        event.stopPropagation();
        if (pendingSessions.has(sessionId)) return;
        let confirmed = false;
        try {
          confirmed = await confirmDelete(displayTitle);
        } catch (error) {
          await showNotice('无法打开确认对话框', error instanceof Error ? error.message : String(error));
          return;
        }
        if (!confirmed) return;
        pendingSessions.add(sessionId);
        setMenuOpen(false);
        try {
          await requestDelete(sessionId);
          await props.onSessionDeleted?.();
        } catch (error) {
          await showNotice(
            '无法删除会话',
            error instanceof Error ? error.message : '删除会话时发生了未知错误。',
          );
        } finally {
          pendingSessions.delete(sessionId);
        }
      };

      return h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          title: '永久删除此会话及其本地记录',
          disabled: pendingSessions.has(sessionId),
          onMouseEnter: () => setActive(true),
          onMouseLeave: () => setActive(false),
          onFocus: () => setActive(true),
          onBlur: () => setActive(false),
          onClick: handleClick,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            width: '100%',
            minHeight: '34px',
            padding: '6px 8px',
            border: 'none',
            borderRadius: 'var(--dsw-radius-md, 8px)',
            boxSizing: 'border-box',
            outline: 'none',
            cursor: 'pointer',
            background: active
              ? 'var(--dsw-alias-interactive-bg-hover-danger)'
              : 'transparent',
            color: 'var(--dsw-alias-state-error-primary, #ef6468)',
            fontFamily: 'inherit',
            fontSize: '13px',
            lineHeight: '20px',
            textAlign: 'left',
          },
        },
        h(TrashIcon),
        h(
          'span',
          {
            style: {
              flex: '1 1 auto',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
          },
          '删除会话',
        ),
      );
    }

    return {
      inject: ['slots', 'sessions'],
      apply(ctx) {
        const refreshSessionList = async () => {
          try {
            await ctx.sessions.refresh();
          } catch (error) {
            console.warn('[dsh-session-delete] 无法刷新会话列表', error);
          }
        };
        // Also reconcile the list on load/HMR, so a previously deleted session
        // cannot stay behind in the client-side snapshot as an ungrouped row.
        void refreshSessionList();
        const DeleteSessionMenuItemWithRefresh = (props) => h(DeleteSessionMenuItem, {
          ...props,
          onSessionDeleted: refreshSessionList,
        });
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            {
              name: 'sidebar.workspaces.session.menu.item',
              id: 'delete-session',
              order: 500,
            },
            DeleteSessionMenuItemWithRefresh,
          ),
        );
      },
    };
  },
});
