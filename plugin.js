// src/composer-bridge.ts
var HEX_64 = /^[0-9a-f]{64}$/i;
var keyFor = (scope, channelId, threadRootId) => `${scope}::${channelId}::${threadRootId ?? ""}`;
function isVisible(element) {
  if (!element || !element.isConnected) return false;
  const host = element.parentElement;
  if (!host) return false;
  const rect = host.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}
function composerContainer(element) {
  if (!element) return null;
  return element.closest(
    "[data-composer], form, [role='dialog'], [data-panel-workspace], [data-main-workspace], [data-solo-focus-pane]"
  ) ?? element.parentElement;
}
function workspacePaneContainer(element) {
  if (!element) return null;
  return element.closest(
    "[role='dialog'], [data-panel-workspace], [data-main-workspace], [data-solo-focus-pane]"
  );
}
function selectedMessageRow(node) {
  if (!node) return void 0;
  const el = typeof Element !== "undefined" && node instanceof Element ? node : node.parentElement;
  const row = el?.closest("[data-message-id]") ?? null;
  if (!row || !row.isConnected) return void 0;
  if (row.closest(
    '[inert], [hidden], [aria-hidden="true"], [data-iloveitaly-annotate="root"]'
  )) {
    return void 0;
  }
  const id = row.dataset.messageId?.trim();
  if (!id || !HEX_64.test(id)) return void 0;
  return { messageId: id.toLowerCase(), element: row };
}
function resolveSelectedMessage(doc = typeof document !== "undefined" ? document : void 0) {
  if (!doc) return void 0;
  const focused = selectedMessageRow(doc.activeElement);
  if (focused) return focused;
  const selection = doc.defaultView?.getSelection?.() ?? globalThis.getSelection?.();
  if (selection && !selection.isCollapsed) {
    return selectedMessageRow(selection.anchorNode) ?? selectedMessageRow(selection.focusNode);
  }
  return void 0;
}
async function writeClipboard(host, text) {
  if (!text) return false;
  try {
    if (host?.writeClipboardText) {
      await host.writeClipboardText(text);
      return true;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
  }
  return false;
}
function createComposerBridge() {
  const handles = /* @__PURE__ */ new Map();
  let lastFocusedKey;
  function register(handle) {
    handles.set(handle.key, handle);
    if (handle.threadRootId) {
      lastFocusedKey = handle.key;
    }
    return () => {
      if (handles.get(handle.key) === handle) {
        handles.delete(handle.key);
      }
      if (lastFocusedKey === handle.key) {
        lastFocusedKey = void 0;
      }
    };
  }
  function markFocused(key) {
    if (handles.has(key)) {
      lastFocusedKey = key;
    }
  }
  function observeFocusIn(target) {
    if (typeof Node === "undefined" || !(target instanceof Node)) return;
    for (const handle of handles.values()) {
      const container = composerContainer(handle.getElement());
      if (container && container.contains(target)) {
        lastFocusedKey = handle.key;
        return;
      }
    }
  }
  function findHandle(target) {
    const candidates = [...handles.values()].filter(
      (handle) => handle.channelId === target.channelId && (handle.threadRootId ?? void 0) === (target.threadId ?? void 0) && (!target.scope || !handle.scope || handle.scope === target.scope)
    );
    return candidates.find((h) => !h.disabled && isVisible(h.getElement())) ?? candidates.find((h) => !h.disabled) ?? candidates[0];
  }
  function resolveActiveTarget(ctx) {
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const focus = ctx.reflect.get("conversationFocus")?.snapshot();
    const sortedHandles = [...handles.values()].sort(
      (a, b) => Number(Boolean(b.threadRootId)) - Number(Boolean(a.threadRootId))
    );
    if (typeof Node !== "undefined" && activeEl instanceof Node) {
      for (const handle of sortedHandles) {
        const container = composerContainer(handle.getElement());
        if (container && container.contains(activeEl) && isVisible(handle.getElement())) {
          return {
            scope: handle.scope,
            channelId: handle.channelId,
            ...handle.threadRootId ? { threadId: handle.threadRootId } : {}
          };
        }
      }
    }
    const selected = resolveSelectedMessage();
    if (selected) {
      for (const handle of sortedHandles) {
        if (!isVisible(handle.getElement())) continue;
        const pane = workspacePaneContainer(handle.getElement());
        if (pane && pane.contains(selected.element)) {
          return {
            scope: handle.scope,
            channelId: handle.channelId,
            ...handle.threadRootId ? { threadId: handle.threadRootId } : {}
          };
        }
      }
    }
    const visibleThreadHandles = [...handles.values()].filter(
      (handle) => Boolean(handle.threadRootId) && isVisible(handle.getElement())
    );
    if (visibleThreadHandles.length === 1 && (!focus || focus.pane === "main")) {
      const threadHandle = visibleThreadHandles[0];
      if (!focus?.threadId || focus.threadId === threadHandle.threadRootId) {
        return {
          scope: threadHandle.scope,
          channelId: threadHandle.channelId,
          threadId: threadHandle.threadRootId
        };
      }
    }
    if (lastFocusedKey) {
      const last = handles.get(lastFocusedKey);
      if (last && last.threadRootId && isVisible(last.getElement())) {
        return {
          scope: last.scope,
          channelId: last.channelId,
          threadId: last.threadRootId
        };
      }
    }
    if (focus?.channelId) {
      return targetFromFocus(focus);
    }
    if (lastFocusedKey) {
      const last = handles.get(lastFocusedKey);
      if (last && isVisible(last.getElement())) {
        return {
          scope: last.scope,
          channelId: last.channelId,
          ...last.threadRootId ? { threadId: last.threadRootId } : {}
        };
      }
    }
    const navTarget = ctx.reflect.get("navigation")?.snapshot()?.entry?.target;
    if (navTarget?.channelId) {
      return {
        channelId: navTarget.channelId,
        ...navTarget.threadId ? { threadId: navTarget.threadId } : {}
      };
    }
    const anyVisible = [...handles.values()].find((h) => isVisible(h.getElement()));
    if (anyVisible) {
      return {
        scope: anyVisible.scope,
        channelId: anyVisible.channelId,
        ...anyVisible.threadRootId ? { threadId: anyVisible.threadRootId } : {}
      };
    }
    return void 0;
  }
  async function deliverToComposer(target, text, host) {
    const handle = findHandle(target);
    if (handle && !handle.disabled) {
      const inserted = handle.insertText(text);
      if (inserted) {
        handle.focus?.();
        return {
          ok: true,
          mode: "composer",
          destination: target.threadId ? "thread" : "channel"
        };
      }
    }
    if (await writeClipboard(host, text)) {
      return { ok: true, mode: "clipboard", destination: "clipboard" };
    }
    return { ok: false, mode: "none", destination: "none" };
  }
  return {
    keyFor,
    register,
    markFocused,
    observeFocusIn,
    findHandle,
    resolveSelectedMessage,
    resolveActiveTarget,
    deliverToComposer
  };
}
function targetFromFocus(focus) {
  return {
    scope: focus.scope?.communityOrigin,
    channelId: focus.channelId,
    ...focus.threadId ? { threadId: focus.threadId } : {}
  };
}

// src/styles.ts
var ANNOTATE_STYLES = `
.buzz-dialog:has([data-iloveitaly-annotate="root"]) {
  --dialog-top: 3.25rem;
  --dialog-available-height: calc(100dvh - 5rem);
  width: min(76rem, calc(100vw - 3rem));
  max-width: none;
  height: min(56rem, var(--dialog-available-height));
  max-height: var(--dialog-available-height);
}

.buzz-dialog:has([data-iloveitaly-annotate="root"][data-fullscreen="true"]) {
  --dialog-top: 3.25rem;
  --dialog-available-height: calc(100dvh - 4.5rem);
  width: calc(100vw - 2.5rem);
  max-width: none;
  height: var(--dialog-available-height);
  max-height: var(--dialog-available-height);
}

[data-iloveitaly-annotate="root"] {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--text-standard, #1a1a1a);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  outline: none;
}

[data-iloveitaly-annotate="root"] * {
  box-sizing: border-box;
}

.ba-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  flex-shrink: 0;
}

.ba-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.ba-title {
  font-weight: 600;
  font-size: var(--type-size-14, 14px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ba-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.3;
  background: var(--affordance-subtle, rgba(128, 128, 128, 0.14));
  color: var(--text-subtle, #666);
  white-space: nowrap;
}

.ba-pill-accent {
  background: rgba(59, 130, 246, 0.16);
  color: var(--text-standard, inherit);
  font-weight: 500;
}

.ba-pill-visual {
  background: rgba(234, 179, 8, 0.22);
  color: var(--text-standard, inherit);
  font-weight: 600;
}

.ba-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ba-btn {
  appearance: none;
  border: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.25));
  background: var(--affordance-subtle, rgba(128, 128, 128, 0.1));
  color: var(--text-standard, inherit);
  border-radius: 6px;
  padding: 4px 9px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.4;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.ba-btn:hover:not(:disabled) {
  background: var(--affordance-subtle-hover, rgba(128, 128, 128, 0.18));
}

.ba-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.ba-btn-primary {
  background: var(--affordance-accent-prominent, var(--affordance-prominent, #2563eb));
  border-color: transparent;
  color: var(--text-on-accent, var(--text-on-prominent, #fff));
  font-weight: 500;
}

.ba-btn-primary:hover:not(:disabled) {
  background: var(
    --affordance-accent-prominent-hover,
    var(--affordance-prominent-hover, #1d4ed8)
  );
}

.ba-btn-yes {
  background: color-mix(in srgb, #2d8a60 20%, transparent);
  border-color: color-mix(in srgb, #2d8a60 48%, transparent);
  color: var(--text-standard, inherit);
}

.ba-btn-yes:hover:not(:disabled) {
  background: color-mix(in srgb, #2d8a60 30%, transparent);
}

.ba-btn-no {
  background: color-mix(in srgb, #c94558 20%, transparent);
  border-color: color-mix(in srgb, #c94558 48%, transparent);
  color: var(--text-standard, inherit);
}

.ba-btn-no:hover:not(:disabled) {
  background: color-mix(in srgb, #c94558 30%, transparent);
}

.ba-kbd {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.16);
  opacity: 0.85;
}

.ba-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 0;
}

.ba-empty {
  padding: 28px 18px;
  text-align: center;
  color: var(--text-subtle, #666);
}

.ba-line-wrap {
  border-left: 3px solid transparent;
  transition: background 80ms ease;
}

.ba-line-wrap[data-active="true"] {
  background: var(--affordance-selected, rgba(59, 130, 246, 0.12));
  border-left-color: var(--affordance-accent, #3b82f6);
}

.ba-line-wrap[data-selected="true"] {
  background: rgba(234, 179, 8, 0.16);
  border-left-color: rgba(234, 179, 8, 0.85);
}

.ba-line-wrap[data-verdict="yes"] {
  background: color-mix(in srgb, #2d8a60 11%, transparent);
}

.ba-line-wrap[data-verdict="no"] {
  background: color-mix(in srgb, #c94558 11%, transparent);
}

.ba-line-wrap[data-verdict="comment"] {
  background: color-mix(in srgb, #3b82f6 10%, transparent);
}

.ba-line-wrap[data-active="true"][data-verdict="yes"] {
  background: color-mix(in srgb, #2d8a60 20%, transparent);
  border-left-color: #2d8a60;
}

.ba-line-wrap[data-active="true"][data-verdict="no"] {
  background: color-mix(in srgb, #c94558 20%, transparent);
  border-left-color: #c94558;
}

.ba-line-wrap[data-active="true"][data-verdict="comment"] {
  background: color-mix(in srgb, #3b82f6 18%, transparent);
  border-left-color: #3b82f6;
}

.ba-line-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 128px;
  gap: 8px;
  align-items: start;
  padding: 3px 14px 3px 8px;
  cursor: pointer;
}

.ba-row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 21px;
}

.ba-row-btn {
  height: 21px;
  padding: 0 7px;
  font-size: 11.5px;
  line-height: 1;
}

.ba-line-num {
  text-align: right;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  line-height: 21px;
  color: var(--text-subtle, #888);
  user-select: none;
  opacity: 0.7;
}

.ba-line-text {
  min-width: 0;
  width: 100%;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 21px;
}

[data-raw="true"] .ba-line-text[data-kind="heading"] {
  font-weight: 700;
  font-size: 15px;
  padding-top: 4px;
}

.ba-line-text[data-kind="code"],
[data-raw="true"] .ba-line-text[data-kind="code-fence"] {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  line-height: 21px;
  background: var(--surface-inset, rgba(128, 128, 128, 0.09));
  padding: 0 6px;
  border-radius: 4px;
}

[data-raw="true"] .ba-line-text[data-kind="quote"] {
  color: var(--text-subtle, #666);
  border-left: 2px solid var(--border-prominent, rgba(128, 128, 128, 0.4));
  padding-left: 8px;
}

.ba-line-text[data-kind="blank"] {
  min-height: 14px;
}

.ba-md-code {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.88em;
  background: var(--surface-inset, rgba(128, 128, 128, 0.11));
  border: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.18));
  padding: 0 4px;
  border-radius: 4px;
}

.ba-md-link {
  color: var(--text-link, #2563eb);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.ba-md-link:hover {
  opacity: 0.85;
}

.ba-md-file-ref {
  display: inline-block;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.88em;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.11);
  border: 1px solid rgba(59, 130, 246, 0.25);
  color: var(--text-standard, inherit);
}

.ba-md-del {
  opacity: 0.7;
  text-decoration: line-through;
}

.ba-md-heading {
  display: block;
  font-weight: 700;
  line-height: 1.35;
  padding-top: 3px;
}

.ba-md-heading[data-level="1"] {
  font-size: 17px;
}

.ba-md-heading[data-level="2"] {
  font-size: 15.5px;
}

.ba-md-heading[data-level="3"] {
  font-size: 14.5px;
}

.ba-md-heading[data-level="4"],
.ba-md-heading[data-level="5"],
.ba-md-heading[data-level="6"] {
  font-size: 14px;
}

.ba-md-list {
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.ba-md-list-marker {
  color: var(--text-subtle, #666);
  font-weight: 600;
  flex-shrink: 0;
  user-select: none;
}

.ba-md-list-body {
  min-width: 0;
  flex: 1 1 auto;
}

.ba-md-check {
  flex-shrink: 0;
  user-select: none;
  font-size: 14px;
  line-height: 1;
  color: var(--text-subtle, #666);
}

.ba-md-check[data-checked="true"] {
  color: #2d8a60;
}

.ba-md-quote {
  display: block;
  color: var(--text-subtle, #666);
  border-left: 2px solid var(--border-prominent, rgba(128, 128, 128, 0.45));
  padding-left: 9px;
}

.ba-md-hr {
  display: block;
  height: 1px;
  margin: 10px 0;
  background: var(--border-prominent, rgba(128, 128, 128, 0.3));
}

.ba-md-fence {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 21px;
}

.ba-md-fence::after {
  content: "";
  flex: 1 1 auto;
  height: 1px;
  background: var(--border-subtle, rgba(128, 128, 128, 0.22));
}

.ba-md-fence-lang {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--text-subtle, #777);
  background: var(--surface-inset, rgba(128, 128, 128, 0.1));
  padding: 0 6px;
  border-radius: 4px;
  text-transform: lowercase;
}

.ba-line-wrap[data-table-role="separator"] .ba-line-row {
  padding-top: 1px;
  padding-bottom: 1px;
}

.ba-md-table-sep {
  display: block;
  height: 2px;
  margin: 2px 0;
  background: var(--border-prominent, rgba(128, 128, 128, 0.38));
  border-radius: 1px;
}

.ba-md-table-row {
  display: grid;
  gap: 12px;
  align-items: start;
  width: 100%;
  padding: 1px 0;
}

.ba-md-table-row[data-role="header"] {
  font-weight: 600;
  font-size: 13px;
  color: var(--text-standard, inherit);
}

.ba-md-table-cell {
  min-width: 0;
  word-break: break-word;
  line-height: 1.45;
}

.ba-line-note {
  margin: 2px 14px 6px 52px;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.4;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ba-line-note[data-tone="yes"] {
  background: color-mix(in srgb, #2d8a60 18%, transparent);
  border: 1px solid color-mix(in srgb, #2d8a60 45%, transparent);
  color: var(--text-standard, inherit);
}

.ba-line-note[data-tone="no"] {
  background: color-mix(in srgb, #c94558 18%, transparent);
  border: 1px solid color-mix(in srgb, #c94558 45%, transparent);
  color: var(--text-standard, inherit);
}

.ba-line-note[data-tone="comment"] {
  background: color-mix(in srgb, #3b82f6 16%, transparent);
  border: 1px solid color-mix(in srgb, #3b82f6 42%, transparent);
  color: var(--text-standard, inherit);
}

.ba-note-label {
  font-weight: 600;
  margin-right: 6px;
}

.ba-note-remove {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  cursor: pointer;
  padding: 0 3px;
  font-size: 12px;
  line-height: 1;
}

.ba-note-remove:hover {
  opacity: 1;
}

.ba-editor-drawer {
  border-top: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.3));
  background: var(--surface-inset, rgba(128, 128, 128, 0.06));
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.ba-editor-quote {
  margin: 0;
  padding: 6px 10px;
  border-left: 3px solid var(--affordance-accent, #3b82f6);
  background: rgba(128, 128, 128, 0.08);
  border-radius: 0 6px 6px 0;
  font-size: var(--type-size-12, 12px);
  max-height: 76px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.ba-textarea {
  width: 100%;
  resize: vertical;
  min-height: 62px;
  max-height: 160px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.35));
  background: var(--surface-panel, transparent);
  color: var(--text-standard, inherit);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  line-height: 1.45;
  outline: none;
}

.ba-textarea:focus {
  border-color: var(--affordance-accent, #3b82f6);
}

.ba-editor-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ba-editor-hint {
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
}

.ba-general-bar {
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  padding: 7px 14px;
  background: rgba(59, 130, 246, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: var(--type-size-12, 12px);
  cursor: pointer;
  flex-shrink: 0;
}

.ba-general-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.ba-picker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  border-left: 3px solid transparent;
  cursor: pointer;
}

.ba-picker-row[data-active="true"] {
  background: var(--affordance-selected, rgba(59, 130, 246, 0.14));
  border-left-color: var(--affordance-accent, #3b82f6);
}

.ba-picker-main {
  min-width: 0;
  flex: 1 1 auto;
}

.ba-picker-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
  margin-bottom: 2px;
}

.ba-picker-preview {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--type-size-14, 14px);
}

.ba-picker-detail {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
  margin-top: 2px;
}

.ba-filter-bar {
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  flex-shrink: 0;
}

.ba-filter-input {
  width: 100%;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.35));
  background: var(--surface-panel, transparent);
  color: var(--text-standard, inherit);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  outline: none;
}

.ba-filter-input:focus {
  border-color: var(--affordance-accent, #3b82f6);
}

.ba-preview-pre {
  margin: 0;
  padding: 14px 16px;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 13px;
  line-height: 1.55;
}

.ba-status {
  padding: 7px 14px;
  font-size: var(--type-size-12, 12px);
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  background: var(--surface-inset, rgba(128, 128, 128, 0.08));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.ba-status[data-tone="warn"] {
  background: rgba(234, 179, 8, 0.18);
}

.ba-status[data-tone="error"] {
  background: rgba(190, 56, 74, 0.18);
}

.ba-footer {
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  padding: 7px 14px;
  font-size: 11.5px;
  color: var(--text-subtle, #777);
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
  flex-shrink: 0;
}
`;

// src/markdown.ts
var SEPARATOR_CELL_RE = /^:?-{1,}:?$/;
var STRICT_SINGLE_SEP_RE = /^:?-{3,}:?$/;
var HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
var LIST_DETAIL_RE = /^(\s*)(?:([-*+])|(\d+[.)]))\s+(?:\[([ xX])\]\s+)?(.*)$/;
var ESCAPABLE_RE = /^[\\`*_{}[\]()#+\-.!|~]/;
var BARE_URL_RE = /^https?:\/\/[^\s<>()]+/i;
var MAX_INLINE_DEPTH = 4;
function countPrecedingBackslashes(value, index) {
  let count = 0;
  for (let i = index - 1; i >= 0 && value[i] === "\\"; i--) {
    count++;
  }
  return count;
}
function findClosingBackticks(text, from, tickCount) {
  let i = from;
  while (i < text.length) {
    if (text[i] === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      if (run === tickCount) return i;
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}
function splitTableRow(raw) {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes("|")) return null;
  let start = 0;
  let end = trimmed.length;
  if (trimmed[0] === "|") start = 1;
  if (end > start && trimmed[end - 1] === "|" && countPrecedingBackslashes(trimmed, end - 1) % 2 === 0) {
    end -= 1;
  }
  const slice = trimmed.slice(start, end);
  const cells = [];
  let current = "";
  let inCodeTicks = 0;
  let sawUnescapedPipe = trimmed.startsWith("|") || trimmed.endsWith("|");
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (ch === "`") {
      let run = 0;
      while (i + run < slice.length && slice[i + run] === "`") run++;
      if (inCodeTicks === 0) {
        if (findClosingBackticks(slice, i + run, run) !== -1) {
          inCodeTicks = run;
        }
      } else if (run === inCodeTicks) {
        inCodeTicks = 0;
      }
      current += slice.slice(i, i + run);
      i += run - 1;
      continue;
    }
    if (inCodeTicks === 0 && ch === "\\" && i + 1 < slice.length) {
      const next = slice[i + 1];
      if (next === "|") {
        current += "|";
        i++;
        continue;
      }
      current += ch + next;
      i++;
      continue;
    }
    if (inCodeTicks === 0 && ch === "|") {
      sawUnescapedPipe = true;
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (!sawUnescapedPipe) return null;
  cells.push(current.trim());
  return cells;
}
function parseSeparatorRow(raw) {
  const cells = splitTableRow(raw);
  if (!cells || cells.length === 0) return null;
  const trimmed = raw.trim();
  if (cells.length === 1) {
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
    if (!STRICT_SINGLE_SEP_RE.test(cells[0])) return null;
  } else if (!cells.every((cell) => SEPARATOR_CELL_RE.test(cell))) {
    return null;
  }
  return cells.map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}
function estimateCellDisplayWidth(cell) {
  const plain = cell.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*_~]/g, "").trim();
  return plain.length;
}
function normalizeRowCells(cells, columnCount) {
  if (cells.length === columnCount) return cells;
  if (cells.length < columnCount) {
    return [...cells, ...Array(columnCount - cells.length).fill("")];
  }
  const head = cells.slice(0, columnCount - 1);
  const tail = cells.slice(columnCount - 1).join(" | ");
  return [...head, tail];
}
function isTableEligibleLine(line) {
  return Boolean(
    line && line.kind !== "blank" && line.kind !== "code" && line.kind !== "code-fence"
  );
}
function analyzeTableLines(lines) {
  const result = /* @__PURE__ */ new Map();
  for (let i = 0; i < lines.length - 1; i++) {
    const headerLine = lines[i];
    const sepLine = lines[i + 1];
    if (!isTableEligibleLine(headerLine) || !isTableEligibleLine(sepLine)) continue;
    const headerTrimmed = headerLine.raw.trim();
    const headerCells = splitTableRow(headerLine.raw);
    if (!headerCells) continue;
    if (headerCells.length < 2 && !(headerTrimmed.startsWith("|") && headerTrimmed.endsWith("|"))) {
      continue;
    }
    const alignments = parseSeparatorRow(sepLine.raw);
    if (!alignments || alignments.length !== headerCells.length) continue;
    const columnCount = headerCells.length;
    const bodyRows = [];
    let j = i + 2;
    while (j < lines.length) {
      const candidate = lines[j];
      if (!isTableEligibleLine(candidate)) break;
      const rowCells = splitTableRow(candidate.raw);
      if (!rowCells) break;
      bodyRows.push({
        index: candidate.index,
        cells: normalizeRowCells(rowCells, columnCount)
      });
      j++;
    }
    const allRows = [headerCells, ...bodyRows.map((row) => row.cells)];
    const tracks = [];
    for (let col = 0; col < columnCount; col++) {
      let maxLen = 0;
      let totalLen = 0;
      for (const row of allRows) {
        const len = estimateCellDisplayWidth(row[col] ?? "");
        if (len > maxLen) maxLen = len;
        totalLen += len;
      }
      const avgLen = totalLen / allRows.length;
      const weight = Math.min(72, Math.max(6, Math.round(avgLen * 0.6 + maxLen * 0.4)));
      const minWidth = maxLen <= 4 ? "2.25rem" : "3.5rem";
      tracks.push(`minmax(${minWidth}, ${weight}fr)`);
    }
    const colTemplate = tracks.join(" ");
    result.set(headerLine.index, {
      role: "header",
      cells: headerCells,
      alignments,
      colTemplate
    });
    result.set(sepLine.index, {
      role: "separator",
      cells: [],
      alignments,
      colTemplate
    });
    for (const row of bodyRows) {
      result.set(row.index, {
        role: "row",
        cells: row.cells,
        alignments,
        colTemplate
      });
    }
    i = j - 1;
  }
  return result;
}
function analyzeCodeFences(lines) {
  const result = /* @__PURE__ */ new Map();
  let open = false;
  for (const line of lines) {
    if (line.kind !== "code-fence") continue;
    if (!open) {
      const lang = line.raw.trim().replace(/^(?:`{3,}|~{3,})/, "").trim();
      result.set(line.index, { role: "open", lang });
      open = true;
    } else {
      result.set(line.index, { role: "close", lang: "" });
      open = false;
    }
  }
  return result;
}
function pushText(tokens, text) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last?.type === "text") {
    tokens[tokens.length - 1] = { type: "text", text: last.text + text };
  } else {
    tokens.push({ type: "text", text });
  }
}
function findMatchingBracket(text, openIdx) {
  let i = openIdx + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\n") return -1;
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      const close = findClosingBackticks(text, i + run, run);
      if (close !== -1) {
        i = close + run;
        continue;
      }
      i += run;
      continue;
    }
    if (ch === "[") return -1;
    if (ch === "]") return i;
    i++;
  }
  return -1;
}
function findClosingParen(text, openIdx) {
  let depth = 1;
  let i = openIdx + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\n") return -1;
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}
function findDelimitedSpan(text, from, marker, options) {
  const len = marker.length;
  const firstAfterOpen = text[from + len];
  if (!firstAfterOpen || /\s/.test(firstAfterOpen)) return -1;
  if (options?.forbidSameCharNeighbor && firstAfterOpen === marker[0]) return -1;
  if (options?.wordBoundary && from > 0 && /\w/.test(text[from - 1])) return -1;
  let i = from + len;
  while (i + len <= text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      const close = findClosingBackticks(text, i + run, run);
      if (close !== -1) {
        i = close + run;
        continue;
      }
      i += run;
      continue;
    }
    if (text.startsWith(marker, i)) {
      const beforeClose = text[i - 1];
      const afterClose = text[i + len];
      const validBefore = Boolean(beforeClose && !/\s/.test(beforeClose));
      const validNeighbor = !options?.forbidSameCharNeighbor || afterClose !== marker[0];
      const validBoundary = !options?.wordBoundary || !afterClose || !/\w/.test(afterClose);
      if (validBefore && validNeighbor && validBoundary && i > from + len) {
        return i;
      }
    }
    i++;
  }
  return -1;
}
function parseInlineMarkdown(text, depth = 0) {
  if (!text) return [];
  if (depth >= MAX_INLINE_DEPTH) return [{ type: "text", text }];
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE_RE.test(text[i + 1])) {
      pushText(tokens, text[i + 1]);
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      const close = findClosingBackticks(text, i + run, run);
      if (close !== -1) {
        let code = text.slice(i + run, close);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        tokens.push({ type: "code", text: code });
        i = close + run;
        continue;
      }
      pushText(tokens, text.slice(i, i + run));
      i += run;
      continue;
    }
    if (ch === "[") {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = findClosingParen(text, closeBracket + 1);
        if (closeParen !== -1) {
          const rawLabel = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          const kind = /^https?:\/\//i.test(rawHref) ? "external" : /^file:\/\//i.test(rawHref) ? "file" : null;
          if (kind && rawLabel) {
            const label = rawLabel.replace(/^`([^`]+)`$/, "$1");
            tokens.push({ type: "link", label, href: rawHref, kind });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }
    if ((ch === "h" || ch === "H") && (i === 0 || !/\w/.test(text[i - 1]))) {
      const match = BARE_URL_RE.exec(text.slice(i));
      if (match) {
        const url = match[0].replace(/[.,;:!?]+$/, "");
        if (url.length > 8) {
          tokens.push({ type: "link", label: url, href: url, kind: "external" });
          i += url.length;
          continue;
        }
      }
    }
    if (text.startsWith("***", i)) {
      const close = findDelimitedSpan(text, i, "***", {
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        const inner = text.slice(i + 3, close);
        tokens.push({
          type: "strong",
          children: [{ type: "em", children: parseInlineMarkdown(inner, depth + 1) }]
        });
        i = close + 3;
        continue;
      }
    }
    if (text.startsWith("**", i)) {
      const close = findDelimitedSpan(text, i, "**", {
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        tokens.push({
          type: "strong",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1)
        });
        i = close + 2;
        continue;
      }
    }
    if (text.startsWith("__", i)) {
      const close = findDelimitedSpan(text, i, "__", {
        wordBoundary: true,
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        tokens.push({
          type: "strong",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1)
        });
        i = close + 2;
        continue;
      }
    }
    if (text.startsWith("~~", i)) {
      const close = findDelimitedSpan(text, i, "~~", {
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        tokens.push({
          type: "del",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1)
        });
        i = close + 2;
        continue;
      }
    }
    if (ch === "*") {
      const close = findDelimitedSpan(text, i, "*", {
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        tokens.push({
          type: "em",
          children: parseInlineMarkdown(text.slice(i + 1, close), depth + 1)
        });
        i = close + 1;
        continue;
      }
    }
    if (ch === "_") {
      const close = findDelimitedSpan(text, i, "_", {
        wordBoundary: true,
        forbidSameCharNeighbor: true
      });
      if (close !== -1) {
        tokens.push({
          type: "em",
          children: parseInlineMarkdown(text.slice(i + 1, close), depth + 1)
        });
        i = close + 1;
        continue;
      }
    }
    pushText(tokens, ch);
    i++;
  }
  return tokens;
}
function renderInlineTokens(h, tokens, keyPrefix) {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case "text":
        return token.text;
      case "code":
        return h("code", { key, className: "ba-md-code" }, token.text);
      case "strong":
        return h(
          "strong",
          { key },
          ...renderInlineTokens(h, token.children, key)
        );
      case "em":
        return h("em", { key }, ...renderInlineTokens(h, token.children, key));
      case "del":
        return h(
          "del",
          { key, className: "ba-md-del" },
          ...renderInlineTokens(h, token.children, key)
        );
      case "link":
        if (token.kind === "file") {
          return h(
            "span",
            { key, className: "ba-md-file-ref", title: token.href },
            token.label
          );
        }
        return h(
          "a",
          {
            key,
            className: "ba-md-link",
            href: token.href,
            target: "_blank",
            rel: "noopener noreferrer",
            onClick: (event) => event.stopPropagation()
          },
          token.label
        );
    }
  });
}
function renderFormattedLine(h, line, options) {
  if (line.kind === "blank") return " ";
  if (line.kind === "code-fence") {
    const role = options?.fence?.role ?? "open";
    if (role === "close") {
      return h("span", {
        className: "ba-md-fence",
        "data-role": "close",
        "aria-hidden": "true"
      });
    }
    return h(
      "span",
      { className: "ba-md-fence", "data-role": "open" },
      h("span", { className: "ba-md-fence-lang" }, options?.fence?.lang || "code")
    );
  }
  if (line.kind === "code") {
    return line.raw || " ";
  }
  const table = options?.table;
  if (table) {
    if (table.role === "separator") {
      return h("span", {
        className: "ba-md-table-sep",
        "aria-hidden": "true"
      });
    }
    return h(
      "span",
      {
        className: "ba-md-table-row",
        "data-role": table.role,
        style: { gridTemplateColumns: table.colTemplate }
      },
      ...table.cells.map((cell, idx) => {
        const children = cell ? renderInlineTokens(h, parseInlineMarkdown(cell), `c${idx}`) : [" "];
        return h(
          "span",
          {
            key: idx,
            className: "ba-md-table-cell",
            style: { textAlign: table.alignments[idx] ?? "left" }
          },
          ...children
        );
      })
    );
  }
  if (line.kind === "heading") {
    const text = line.raw.replace(/^#{1,6}\s+/, "");
    return h(
      "span",
      {
        className: "ba-md-heading",
        "data-level": String(line.headingLevel ?? 2)
      },
      ...renderInlineTokens(h, parseInlineMarkdown(text), "h")
    );
  }
  if (line.kind === "text" && HR_RE.test(line.raw)) {
    return h("span", { className: "ba-md-hr", "aria-hidden": "true" });
  }
  if (line.kind === "list") {
    const match = LIST_DETAIL_RE.exec(line.raw);
    if (match) {
      const indent = match[1] ?? "";
      const bullet = match[2];
      const ordered = match[3];
      const checked = match[4];
      const body = match[5] ?? "";
      const indentLevel = Math.min(
        6,
        Math.floor(indent.replace(/\t/g, "  ").length / 2)
      );
      const markerEl = checked ? h(
        "span",
        {
          className: "ba-md-check",
          "data-checked": checked.toLowerCase() === "x" ? "true" : "false"
        },
        checked.toLowerCase() === "x" ? "\u2611" : "\u2610"
      ) : h("span", { className: "ba-md-list-marker" }, ordered ?? (bullet ? "\u2022" : "\u2022"));
      return h(
        "span",
        {
          className: "ba-md-list",
          ...indentLevel > 0 ? { style: { paddingLeft: `${indentLevel * 16}px` } } : {}
        },
        markerEl,
        h(
          "span",
          { className: "ba-md-list-body" },
          ...renderInlineTokens(h, parseInlineMarkdown(body), "li")
        )
      );
    }
  }
  if (line.kind === "quote") {
    const text = line.raw.replace(/^\s*(?:>\s*)+/, "");
    const children = text ? renderInlineTokens(h, parseInlineMarkdown(text), "q") : [" "];
    return h("span", { className: "ba-md-quote" }, ...children);
  }
  const rendered = renderInlineTokens(h, parseInlineMarkdown(line.raw), "t");
  return rendered.length ? rendered : " ";
}

// src/model.ts
var HEADING_RE = /^(#{1,6})\s+\S/;
var LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
var FENCE_RE = /^\s*(?:`{3,}|~{3,})/;
var QUOTE_RE = /^\s*>/;
var LOCAL_FILE_LINK_RE = /\[([^\[\]]+)\]\(file:\/\/[^\s()]+\)/g;
function parseMessageLines(content) {
  const normalized = content.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const parsed = [];
  let inCodeBlock = false;
  let fenceChar = "";
  let fenceLen = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i] ?? "";
    const trimmed = raw.trim();
    if (!inCodeBlock) {
      const fenceMatch = FENCE_RE.exec(raw);
      if (fenceMatch) {
        const token = fenceMatch[0].trim();
        inCodeBlock = true;
        fenceChar = token[0] ?? "`";
        fenceLen = token.length;
        parsed.push({ index: i, raw, kind: "code-fence", jumpStop: false });
        continue;
      }
    } else {
      const closeRe = new RegExp(`^\\s*${fenceChar === "`" ? "`" : "~"}{${fenceLen},}\\s*$`);
      if (closeRe.test(raw)) {
        inCodeBlock = false;
        fenceChar = "";
        fenceLen = 0;
        parsed.push({ index: i, raw, kind: "code-fence", jumpStop: false });
        continue;
      }
      parsed.push({ index: i, raw, kind: "code", jumpStop: false });
      continue;
    }
    if (trimmed === "") {
      parsed.push({ index: i, raw, kind: "blank", jumpStop: false });
      continue;
    }
    const headingMatch = HEADING_RE.exec(raw);
    if (headingMatch) {
      parsed.push({
        index: i,
        raw,
        kind: "heading",
        headingLevel: headingMatch[1]?.length ?? 1,
        jumpStop: true
      });
      continue;
    }
    if (LIST_ITEM_RE.test(raw)) {
      parsed.push({ index: i, raw, kind: "list", jumpStop: true });
      continue;
    }
    if (QUOTE_RE.test(raw)) {
      parsed.push({ index: i, raw, kind: "quote", jumpStop: false });
      continue;
    }
    parsed.push({ index: i, raw, kind: "text", jumpStop: false });
  }
  return parsed;
}
function firstContentLine(lines) {
  const found = lines.find((line) => line.kind !== "blank");
  return found ? found.index : 0;
}
function jumpSectionLine(lines, current, direction) {
  if (!lines.length) return 0;
  for (let i = current + direction; i >= 0 && i < lines.length; i += direction) {
    if (lines[i]?.jumpStop) return i;
  }
  return direction === 1 ? lines.length - 1 : 0;
}
function sliceLineRange(lines, startLine, endLine) {
  const from = Math.max(0, Math.min(startLine, endLine));
  const to = Math.min(lines.length - 1, Math.max(startLine, endLine));
  return lines.slice(from, to + 1).map((line) => line.raw).join("\n").trim();
}
function normalizeRange(a, b) {
  return a <= b ? [a, b] : [b, a];
}
function findAnnotationAtLine(annotations, line) {
  return annotations.find((item) => item.startLine === line && item.endLine === line) ?? annotations.find((item) => line >= item.startLine && line <= item.endLine);
}
function upsertLineAnnotation(annotations, input) {
  const comment = input.comment.trim();
  const quote = input.quote.trim();
  if (!comment || !quote) return annotations;
  const [startLine, endLine] = normalizeRange(input.startLine, input.endLine);
  const existingIndex = input.existingId ? annotations.findIndex((item) => item.id === input.existingId) : annotations.findIndex(
    (item) => item.startLine === startLine && item.endLine === endLine
  );
  const nextItem = {
    id: existingIndex >= 0 ? annotations[existingIndex].id : `ann-${startLine}-${endLine}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startLine,
    endLine,
    quote,
    comment,
    ...input.verdict ? { verdict: input.verdict } : {}
  };
  const next = existingIndex >= 0 ? annotations.map((item, idx) => idx === existingIndex ? nextItem : item) : [...annotations, nextItem];
  return sortAnnotations(next);
}
function toggleQuickVerdict(annotations, startLine, endLine, quote, verdict) {
  const [from, to] = normalizeRange(startLine, endLine);
  const existing = annotations.find(
    (item) => item.startLine === from && item.endLine === to
  );
  if (existing && existing.verdict === verdict) {
    return annotations.filter((item) => item.id !== existing.id);
  }
  return upsertLineAnnotation(annotations, {
    startLine: from,
    endLine: to,
    quote,
    comment: verdict === "yes" ? "Yes" : "No",
    verdict,
    existingId: existing?.id
  });
}
function removeAnnotationById(annotations, id) {
  return annotations.filter((item) => item.id !== id);
}
function sortAnnotations(annotations) {
  return [...annotations].sort(
    (a, b) => a.startLine - b.startLine || a.endLine - b.endLine
  );
}
function nextAnnotatedLine(annotations, currentLine, direction) {
  const sorted = sortAnnotations(annotations);
  if (!sorted.length) return void 0;
  if (direction === 1) {
    const after = sorted.find((item) => item.startLine > currentLine);
    return (after ?? sorted[0])?.startLine;
  }
  const before = [...sorted].reverse().find((item) => item.startLine < currentLine);
  return (before ?? sorted[sorted.length - 1])?.startLine;
}
function stripLocalFileLinks(value) {
  return value.replace(LOCAL_FILE_LINK_RE, "$1");
}
function formatSingleNote(note, stripFileUrls) {
  const rawQuote = stripFileUrls ? stripLocalFileLinks(note.quote) : note.quote;
  const quoted = rawQuote.replace(/\r\n?/g, "\n").split("\n").map((line) => line === "" ? ">" : `> ${line}`).join("\n");
  const comment = note.comment.replace(/\r\n?/g, "\n").trim();
  if (!comment.includes("\n")) {
    return `${quoted}

Feedback: ${comment}`;
  }
  let fenceLen = 3;
  for (const match of comment.matchAll(/~+/g)) {
    fenceLen = Math.max(fenceLen, match[0].length + 1);
  }
  const fence = "~".repeat(fenceLen);
  return `${quoted}

Feedback:

${fence}
${comment}
${fence}`;
}
function formatDraftPayload(messages, annotationsByMessage, generalComment, options = {}) {
  const stripFileUrls = options.stripFileUrls !== false;
  const sections = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (!message) continue;
    const notes = sortAnnotations(annotationsByMessage[message.id] ?? []);
    if (!notes.length) continue;
    const body = notes.map((note) => formatSingleNote(note, stripFileUrls)).join("\n\n");
    sections.push({ replyIndex: i + 1, body });
  }
  const trimmedGeneral = generalComment.replace(/\r\n?/g, "\n").trim();
  if (!sections.length && !trimmedGeneral) return "";
  const parts = [];
  if (sections.length === 1) {
    if (options.heading) parts.push(options.heading);
    parts.push(sections[0].body);
  } else if (sections.length > 1) {
    const multiHeading = options.heading === void 0 ? "Feedback on your previous replies:" : options.heading;
    if (multiHeading) parts.push(multiHeading);
    for (const section of sections) {
      parts.push(`## Reply ${section.replyIndex}

${section.body}`);
    }
  }
  if (trimmedGeneral) {
    parts.push(trimmedGeneral);
  }
  return parts.join("\n\n");
}
function countAllAnnotations(annotationsByMessage, generalComment) {
  let total = 0;
  for (const list of Object.values(annotationsByMessage)) {
    total += list.length;
  }
  if (generalComment.trim()) total += 1;
  return total;
}
function summarizeMessage(content, maxLength = 96) {
  const firstLine = content.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? "(empty message)";
  const cleaned = firstLine.replace(/^#{1,6}\s+/, "").replace(/\s+/g, " ");
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}\u2026` : cleaned;
}

// src/messages.ts
var HEX_642 = /^[0-9a-f]{64}$/;
var SUB_SECOND = /^(0|[1-9]\d{0,2})$/;
var MESSAGE_KINDS = [9, 40002];
var EDIT_KIND = 40003;
var DELETE_KINDS = [5, 9005];
function eventMs(event) {
  const value = event.tags.find((tag) => tag[0] === "ms")?.[1];
  const offset = value && SUB_SECOND.test(value) ? Number(value) : 0;
  return event.created_at * 1e3 + offset;
}
function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function compareEventsDesc(a, b) {
  return eventMs(b) - eventMs(a) || compareIds(b.id, a.id);
}
function tagValue(event, name) {
  return event.tags.find((tag) => tag[0] === name)?.[1];
}
function isChannelBroadcast(event) {
  return event.tags.some((tag) => tag[0] === "broadcast" && tag[1] === "1");
}
function threadRootOf(event) {
  const eTags = event.tags.filter((tag) => tag[0] === "e" && HEX_642.test(tag[1] ?? ""));
  const explicitRoot = eTags.find((tag) => tag[3] === "root")?.[1];
  if (explicitRoot) return explicitRoot;
  const replyTag = eTags.find((tag) => tag[3] === "reply")?.[1];
  if (replyTag) return replyTag;
  return eTags[0]?.[1];
}
function resolveAuthorName(session, pubkey) {
  const profile = session.profiles?.snapshot()?.get(pubkey);
  const name = profile?.displayName?.trim() || profile?.name?.trim() || `${pubkey.slice(0, 8)}\u2026`;
  return { name, isAgent: Boolean(profile?.isAgent) };
}
function relayedFromTag(event) {
  const matches = event.tags.filter((tag) => tag[0] === "relayed-from");
  if (matches.length !== 1) return void 0;
  const candidate = matches[0]?.[1];
  return candidate && HEX_642.test(candidate) ? candidate : void 0;
}
function resolveEffectiveAuthor(event, edit, session) {
  const active = edit ?? event;
  const claimed = relayedFromTag(active) ?? (edit ? relayedFromTag(event) : void 0);
  if (claimed && claimed !== active.pubkey) {
    const profile = session.profiles?.snapshot()?.get(claimed);
    const ownerMatches = !profile?.owner || profile.owner === active.pubkey;
    if (profile?.isAgent && ownerMatches) {
      return {
        pubkey: claimed,
        ...resolveAuthorName(session, claimed),
        isAgent: true
      };
    }
  }
  return { pubkey: event.pubkey, ...resolveAuthorName(session, event.pubkey) };
}
function effectiveAuthorPubkey(event, session) {
  const claimed = relayedFromTag(event);
  if (claimed && claimed !== event.pubkey) {
    const profile = session.profiles?.snapshot()?.get(claimed);
    const ownerMatches = !profile?.owner || profile.owner === event.pubkey;
    if (profile?.isAgent && ownerMatches) return claimed;
  }
  return event.pubkey;
}
function ownerOfAgent(pubkey, session) {
  const profile = session.profiles?.snapshot()?.get(pubkey);
  return profile?.isAgent && profile.owner ? profile.owner : void 0;
}
function indexDeletions(deleteEvents) {
  const byTarget = /* @__PURE__ */ new Map();
  for (const del of deleteEvents) {
    if (!DELETE_KINDS.includes(del.kind)) continue;
    for (const tag of del.tags) {
      if (tag[0] !== "e" || !tag[1]) continue;
      const list = byTarget.get(tag[1]) ?? [];
      list.push(del);
      byTarget.set(tag[1], list);
    }
  }
  return byTarget;
}
function isEventDeleted(event, deletionsByTarget, session) {
  const deletions = deletionsByTarget.get(event.id);
  if (!deletions?.length) return false;
  const isMessage = MESSAGE_KINDS.includes(event.kind);
  const effectiveAuthor = isMessage ? effectiveAuthorPubkey(event, session) : event.pubkey;
  const owner = isMessage ? ownerOfAgent(effectiveAuthor, session) : void 0;
  return deletions.some(
    (del) => del.pubkey === event.pubkey || isMessage && del.pubkey === effectiveAuthor || isMessage && Boolean(owner) && del.pubkey === owner || del.kind === 5 && isMessage && del.tags.some((t) => t[0] === "k" && t[1] === String(event.kind))
  );
}
function canEditEvent(edit, event, channelId, session) {
  if (edit.pubkey === event.pubkey) return true;
  const effectiveAuthor = effectiveAuthorPubkey(event, session);
  if (edit.pubkey === effectiveAuthor) return true;
  const owner = ownerOfAgent(effectiveAuthor, session);
  return Boolean(owner && edit.pubkey === owner && tagValue(edit, "h") === channelId);
}
function indexActiveEdits(editEvents, deletionsByTarget, session) {
  const editsByTarget = /* @__PURE__ */ new Map();
  for (const edit of editEvents) {
    if (edit.kind !== EDIT_KIND) continue;
    if (isEventDeleted(edit, deletionsByTarget, session)) continue;
    const originalId = tagValue(edit, "e");
    if (!originalId) continue;
    const list = editsByTarget.get(originalId) ?? [];
    list.push(edit);
    editsByTarget.set(originalId, list);
  }
  return editsByTarget;
}
function latestAuthorizedEdit(event, editsByTarget, channelId, session) {
  const candidates = editsByTarget.get(event.id);
  if (!candidates?.length) return void 0;
  let best;
  for (const edit of candidates) {
    if (!canEditEvent(edit, event, channelId, session)) continue;
    if (!best || compareEventsDesc(edit, best) < 0) {
      best = edit;
    }
  }
  return best;
}
function materializeMessages(rawMessages, editEvents, deleteEvents, session, target) {
  const deletionsByTarget = indexDeletions(deleteEvents);
  const editsByTarget = indexActiveEdits(editEvents, deletionsByTarget, session);
  const byId = /* @__PURE__ */ new Map();
  for (const event of rawMessages) {
    if (!MESSAGE_KINDS.includes(event.kind)) continue;
    if (tagValue(event, "h") !== target.channelId) continue;
    if (isEventDeleted(event, deletionsByTarget, session)) continue;
    byId.set(event.id, event);
  }
  const filtered = [];
  for (const event of byId.values()) {
    const root = threadRootOf(event);
    if (target.threadId) {
      const isRoot = event.id === target.threadId;
      const isReplyInThread = root === target.threadId;
      if (!isRoot && !isReplyInThread) continue;
    } else {
      const isCopy = Boolean(tagValue(event, "buzz:copy-of"));
      if (root && !isCopy && !isChannelBroadcast(event)) continue;
    }
    const edit = latestAuthorizedEdit(event, editsByTarget, target.channelId, session);
    const content = (edit ? edit.content : event.content).trim();
    if (!content) continue;
    const author = resolveEffectiveAuthor(event, edit, session);
    filtered.push({
      id: event.id,
      channelId: target.channelId,
      ...target.threadId ? { threadRootId: target.threadId } : {},
      authorId: author.pubkey,
      authorName: author.name,
      isAgent: author.isAgent,
      createdAt: event.created_at,
      createdAtMs: eventMs(event),
      content
    });
  }
  filtered.sort(
    (a, b) => (b.createdAtMs ?? b.createdAt * 1e3) - (a.createdAtMs ?? a.createdAt * 1e3) || compareIds(b.id, a.id)
  );
  return filtered;
}
async function loadConversationMessages(session, target, options) {
  const limit = options?.limit ?? 60;
  const signal = options?.signal;
  const filters = target.threadId ? [
    {
      ids: [target.threadId],
      kinds: MESSAGE_KINDS,
      "#h": [target.channelId],
      limit: 1
    },
    {
      kinds: MESSAGE_KINDS,
      "#h": [target.channelId],
      "#e": [target.threadId],
      limit
    },
    {
      kinds: [EDIT_KIND, ...DELETE_KINDS],
      "#h": [target.channelId],
      limit: 100
    }
  ] : [
    {
      kinds: MESSAGE_KINDS,
      "#h": [target.channelId],
      limit
    },
    {
      kinds: [EDIT_KIND, ...DELETE_KINDS],
      "#h": [target.channelId],
      limit: 100
    }
  ];
  const events = await session.read(filters, signal ? { signal } : void 0);
  const rawMessages = events.filter((e) => MESSAGE_KINDS.includes(e.kind));
  const edits = events.filter((e) => e.kind === EDIT_KIND);
  const deletes = events.filter((e) => DELETE_KINDS.includes(e.kind));
  return materializeMessages(rawMessages, edits, deletes, session, target);
}
function materializeChannelThreads(rawMessages, editEvents, deleteEvents, session, channelId) {
  const deletionsByTarget = indexDeletions(deleteEvents);
  const editsByTarget = indexActiveEdits(editEvents, deletionsByTarget, session);
  const byId = /* @__PURE__ */ new Map();
  for (const event of rawMessages) {
    if (!MESSAGE_KINDS.includes(event.kind)) continue;
    if (tagValue(event, "h") !== channelId) continue;
    if (isEventDeleted(event, deletionsByTarget, session)) continue;
    byId.set(event.id, event);
  }
  const editFor = (event) => latestAuthorizedEdit(event, editsByTarget, channelId, session);
  const contentOf = (event) => (editFor(event)?.content ?? event.content).trim();
  const repliesByRoot = /* @__PURE__ */ new Map();
  for (const event of byId.values()) {
    const root = threadRootOf(event);
    if (!root) continue;
    if (tagValue(event, "buzz:copy-of")) continue;
    if (!contentOf(event)) continue;
    const list = repliesByRoot.get(root) ?? [];
    list.push(event);
    repliesByRoot.set(root, list);
  }
  const summaries = [];
  for (const [rootId, replies] of repliesByRoot.entries()) {
    replies.sort(compareEventsDesc);
    const latest = replies[0];
    if (!latest) continue;
    const rootEvent = byId.get(rootId);
    const rootContent = rootEvent ? contentOf(rootEvent) : "";
    const rootAuthor = rootEvent ? resolveEffectiveAuthor(rootEvent, editFor(rootEvent), session).name : "Thread";
    const latestAuthor = resolveEffectiveAuthor(
      latest,
      editFor(latest),
      session
    ).name;
    const latestContent = contentOf(latest);
    summaries.push({
      channelId,
      threadId: rootId,
      rootAuthorName: rootAuthor,
      rootPreview: rootContent ? summarizeMessage(rootContent, 88) : summarizeMessage(latestContent, 88),
      latestAuthorName: latestAuthor,
      latestPreview: summarizeMessage(latestContent, 88),
      replyCount: replies.length,
      lastActivityAt: latest.created_at,
      lastActivityMs: eventMs(latest)
    });
  }
  summaries.sort(
    (a, b) => b.lastActivityMs - a.lastActivityMs || compareIds(b.threadId, a.threadId)
  );
  return summaries.map(({ lastActivityMs: _ms, ...summary }) => summary);
}
async function loadChannelThreads(session, channelId, options) {
  const signal = options?.signal;
  const events = await session.read(
    [
      { kinds: MESSAGE_KINDS, "#h": [channelId], limit: 200 },
      { kinds: [EDIT_KIND, ...DELETE_KINDS], "#h": [channelId], limit: 150 }
    ],
    signal ? { signal } : void 0
  );
  const rawMessages = events.filter((e) => MESSAGE_KINDS.includes(e.kind));
  const edits = events.filter((e) => e.kind === EDIT_KIND);
  const deletes = events.filter((e) => DELETE_KINDS.includes(e.kind));
  const presentIds = new Set(rawMessages.map((e) => e.id));
  const missingRootIds = [
    ...new Set(
      rawMessages.map((e) => threadRootOf(e)).filter((id) => Boolean(id && !presentIds.has(id)))
    )
  ].slice(0, 30);
  let allMessages = rawMessages;
  if (missingRootIds.length > 0) {
    try {
      const roots = await session.read(
        [{ ids: missingRootIds, kinds: MESSAGE_KINDS, "#h": [channelId], limit: missingRootIds.length }],
        signal ? { signal } : void 0
      );
      allMessages = [...rawMessages, ...roots.filter((e) => MESSAGE_KINDS.includes(e.kind))];
    } catch {
    }
  }
  const threads = materializeChannelThreads(allMessages, edits, deletes, session, channelId);
  const channelList = session.channels?.list?.()?.channels ?? [];
  const currentChannel = channelList.find((c) => c.id === channelId);
  const currentLabel = channelDisplayName(currentChannel, channelId);
  const items = [
    {
      kind: "channel-timeline",
      channelId,
      label: `${currentLabel} (main timeline)`,
      detail: "Top-level messages in this conversation",
      ...currentChannel?.lastMessageAt ? { lastActivityAt: currentChannel.lastMessageAt } : {}
    },
    ...threads.map(
      (thread) => ({
        kind: "thread",
        channelId,
        threadId: thread.threadId,
        label: thread.rootPreview,
        detail: `${thread.latestAuthorName}: ${thread.latestPreview}`,
        replyCount: thread.replyCount,
        lastActivityAt: thread.lastActivityAt
      })
    )
  ];
  const otherChannels = channelList.filter((c) => c.id !== channelId && !c.archived && !c.system).sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0)).slice(0, 25);
  for (const ch of otherChannels) {
    items.push({
      kind: "other-channel",
      channelId: ch.id,
      label: channelDisplayName(ch, ch.id),
      detail: ch.solo ? "Solo chat" : ch.kind === "dm" ? "Direct message" : "Channel",
      ...ch.lastMessageAt ? { lastActivityAt: ch.lastMessageAt } : {}
    });
  }
  return items;
}
function channelDisplayName(channel, fallbackId) {
  const name = channel?.name?.trim();
  if (name) return channel?.solo || channel?.kind === "dm" ? name : `#${name}`;
  return `#${fallbackId.slice(0, 12)}`;
}
function resolveReplyMentions(targetMessage, composerHandle, viewerPubkey) {
  const keys = /* @__PURE__ */ new Set();
  if (composerHandle) {
    for (const recipient of composerHandle.audienceRecipients) {
      if (HEX_642.test(recipient.pubkey)) keys.add(recipient.pubkey);
    }
    for (const recipient of composerHandle.recipients) {
      if (HEX_642.test(recipient.pubkey)) keys.add(recipient.pubkey);
    }
  }
  if (keys.size === 0 && targetMessage?.isAgent && targetMessage.authorId !== viewerPubkey && HEX_642.test(targetMessage.authorId)) {
    keys.add(targetMessage.authorId);
  }
  return [...keys];
}
async function sendConsolidatedReply(session, target, content, mentions) {
  if (target.threadId) {
    return await session.messages.reply(
      target.channelId,
      target.threadId,
      content,
      mentions
    );
  }
  return await session.messages.send(target.channelId, content, mentions);
}

// src/ui.ts
function relativeTime(unixSeconds) {
  const diff = Math.max(0, Math.floor(Date.now() / 1e3) - unixSeconds);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
function targetKey(target) {
  if (!target) return "";
  return `${target.channelId}::${target.threadId ?? ""}`;
}
function switchableKey(choice) {
  return `${choice.channelId}::${choice.kind === "thread" ? choice.threadId : ""}`;
}
function sameTarget(a, b) {
  if (!a || a.channelId !== b.channelId) return false;
  if (b.kind === "thread") return a.threadId === b.threadId;
  return !a.threadId;
}
function keepFocus(event) {
  event.preventDefault();
}
var FULLSCREEN_STORAGE_KEY = "com.iloveitaly.annotate.fullscreen";
var RAW_MARKDOWN_STORAGE_KEY = "com.iloveitaly.annotate.rawMarkdown";
function readBoolPreference(key) {
  try {
    return globalThis.localStorage?.getItem(key) === "true";
  } catch {
    return false;
  }
}
function writeBoolPreference(key, next) {
  try {
    globalThis.localStorage?.setItem(key, next ? "true" : "false");
  } catch {
  }
}
function createAnnotateQuickView(ctx, bridge, consumeRequest) {
  const React = ctx.react;
  const h = React.createElement;
  return function AnnotateQuickView({ close }) {
    const initialRequest = React.useMemo(() => consumeRequest(), []);
    const [target, setTarget] = React.useState(
      () => initialRequest?.target ?? bridge.resolveActiveTarget(ctx)
    );
    const [loading, setLoading] = React.useState(true);
    const [loadError, setLoadError] = React.useState(null);
    const [messages, setMessages] = React.useState([]);
    const [messageIndex, setMessageIndex] = React.useState(0);
    const [mode, setMode] = React.useState(
      initialRequest?.initialMode ?? "annotate"
    );
    const [pickerIndex, setPickerIndex] = React.useState(0);
    const [replyFilter, setReplyFilter] = React.useState("");
    const [filteringReplies, setFilteringReplies] = React.useState(false);
    const [threadsLoading, setThreadsLoading] = React.useState(false);
    const [threadsError, setThreadsError] = React.useState(null);
    const [threadChoices, setThreadChoices] = React.useState([]);
    const [threadIndex, setThreadIndex] = React.useState(0);
    const [threadFilter, setThreadFilter] = React.useState("");
    const [filteringThreads, setFilteringThreads] = React.useState(false);
    const [cursorLine, setCursorLine] = React.useState(0);
    const [visualAnchor, setVisualAnchor] = React.useState(null);
    const [annotationsByMessage, setAnnotationsByMessage] = React.useState({});
    const [messageTargetMap, setMessageTargetMap] = React.useState({});
    const [generalByTarget, setGeneralByTarget] = React.useState({});
    const [editor, setEditor] = React.useState(null);
    const [editorText, setEditorText] = React.useState("");
    const [status, setStatus] = React.useState(null);
    const [confirmDiscard, setConfirmDiscard] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [fullscreen, setFullscreen] = React.useState(
      () => readBoolPreference(FULLSCREEN_STORAGE_KEY)
    );
    const [rawMarkdown, setRawMarkdown] = React.useState(
      () => readBoolPreference(RAW_MARKDOWN_STORAGE_KEY)
    );
    const toggleFullscreen = () => {
      setFullscreen((prev) => {
        const next = !prev;
        writeBoolPreference(FULLSCREEN_STORAGE_KEY, next);
        return next;
      });
    };
    const toggleRawMarkdown = () => {
      setRawMarkdown((prev) => {
        const next = !prev;
        writeBoolPreference(RAW_MARKDOWN_STORAGE_KEY, next);
        return next;
      });
    };
    const rootRef = React.useRef(null);
    const textareaRef = React.useRef(null);
    const filterInputRef = React.useRef(null);
    const replyFilterInputRef = React.useRef(null);
    const lineRefs = React.useRef({});
    const pendingChordRef = React.useRef(null);
    const initialLoadRef = React.useRef(true);
    const activeKey = targetKey(target);
    const generalComment = generalByTarget[activeKey] ?? "";
    const currentMessage = messages[messageIndex];
    const parsedLines = React.useMemo(
      () => parseMessageLines(currentMessage?.content ?? ""),
      [currentMessage?.content]
    );
    const tableLines = React.useMemo(
      () => analyzeTableLines(parsedLines),
      [parsedLines]
    );
    const codeFences = React.useMemo(
      () => analyzeCodeFences(parsedLines),
      [parsedLines]
    );
    const currentAnnotations = currentMessage ? annotationsByMessage[currentMessage.id] ?? [] : [];
    const activeTargetNotes = React.useMemo(() => {
      let count = generalComment.trim() ? 1 : 0;
      for (const msg of messages) {
        count += (annotationsByMessage[msg.id] ?? []).length;
      }
      return count;
    }, [messages, annotationsByMessage, generalComment]);
    const notesByTargetKey = React.useMemo(() => {
      const counts = {};
      for (const [msgId, notes] of Object.entries(annotationsByMessage)) {
        if (!notes.length) continue;
        const tKey = messageTargetMap[msgId];
        if (!tKey) continue;
        counts[tKey] = (counts[tKey] ?? 0) + notes.length;
      }
      for (const [tKey, comment] of Object.entries(generalByTarget)) {
        if (comment.trim()) {
          counts[tKey] = (counts[tKey] ?? 0) + 1;
        }
      }
      return counts;
    }, [annotationsByMessage, messageTargetMap, generalByTarget]);
    const totalUnsavedNotes = React.useMemo(() => {
      const anyGeneral = Object.values(generalByTarget).some((v) => v.trim().length > 0);
      return countAllAnnotations(annotationsByMessage, anyGeneral ? "x" : "");
    }, [annotationsByMessage, generalByTarget]);
    const payload = React.useMemo(
      () => formatDraftPayload(messages, annotationsByMessage, generalComment),
      [messages, annotationsByMessage, generalComment]
    );
    const filteredThreadChoices = React.useMemo(() => {
      const q = threadFilter.trim().toLowerCase();
      if (!q) return threadChoices;
      return threadChoices.filter(
        (item) => item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q)
      );
    }, [threadChoices, threadFilter]);
    const filteredReplyEntries = React.useMemo(() => {
      const q = replyFilter.trim().toLowerCase();
      return messages.map((msg, originalIndex) => ({ msg, originalIndex })).filter(
        ({ msg }) => !q || msg.content.toLowerCase().includes(q) || msg.authorName.toLowerCase().includes(q)
      );
    }, [messages, replyFilter]);
    React.useEffect(() => {
      const isInitial = initialLoadRef.current;
      initialLoadRef.current = false;
      if (!target) {
        setLoading(false);
        setLoadError("Open a channel, Solo chat, DM, or thread first.");
        return;
      }
      const connection = ctx.relay.snapshot();
      if (connection.status !== "ready" || !connection.session) {
        setLoading(false);
        setLoadError("Buzz is not connected to a community relay yet.");
        return;
      }
      setLoading(true);
      setLoadError(null);
      const abort = new AbortController();
      void (async () => {
        try {
          let loaded = await loadConversationMessages(connection.session, target, {
            signal: abort.signal
          });
          if (isInitial && initialRequest?.fallbackMessage && !loaded.some((m) => m.id === initialRequest.fallbackMessage.id)) {
            loaded = [initialRequest.fallbackMessage, ...loaded];
          }
          if (abort.signal.aborted) return;
          setMessages(loaded);
          const tKey = targetKey(target);
          setMessageTargetMap((prev) => {
            const next = { ...prev };
            for (const msg of loaded) next[msg.id] = tKey;
            return next;
          });
          if (!loaded.length) {
            setLoadError(
              target.threadId ? "No messages found in this thread." : "No messages found in this conversation."
            );
          } else {
            const preferredIdx = isInitial && initialRequest?.preferredMessageId ? loaded.findIndex((m) => m.id === initialRequest.preferredMessageId) : -1;
            const startIdx = preferredIdx >= 0 ? preferredIdx : 0;
            setMessageIndex(startIdx);
            setPickerIndex(startIdx);
            setVisualAnchor(null);
            setCursorLine(firstContentLine(parseMessageLines(loaded[startIdx].content)));
          }
        } catch (err) {
          if (abort.signal.aborted) return;
          setLoadError(
            err instanceof Error ? err.message : "Could not load messages."
          );
        } finally {
          if (!abort.signal.aborted) setLoading(false);
        }
      })();
      return () => abort.abort();
    }, [activeKey]);
    React.useEffect(() => {
      if (mode !== "threads" || !target?.channelId) return;
      const connection = ctx.relay.snapshot();
      if (connection.status !== "ready" || !connection.session) {
        setThreadsError("Buzz is not connected to a community relay yet.");
        return;
      }
      setThreadsLoading(true);
      setThreadsError(null);
      const abort = new AbortController();
      void (async () => {
        try {
          const items = await loadChannelThreads(
            connection.session,
            target.channelId,
            { signal: abort.signal }
          );
          if (abort.signal.aborted) return;
          setThreadChoices(items);
          const currentIdx = items.findIndex((item) => sameTarget(target, item));
          setThreadIndex(currentIdx >= 0 ? currentIdx : 0);
        } catch (err) {
          if (abort.signal.aborted) return;
          setThreadsError(
            err instanceof Error ? err.message : "Could not load threads."
          );
        } finally {
          if (!abort.signal.aborted) setThreadsLoading(false);
        }
      })();
      return () => abort.abort();
    }, [mode, target?.channelId]);
    React.useEffect(() => {
      if (threadIndex >= filteredThreadChoices.length) {
        setThreadIndex(Math.max(0, filteredThreadChoices.length - 1));
      }
    }, [filteredThreadChoices.length, threadIndex]);
    React.useEffect(() => {
      if (pickerIndex >= filteredReplyEntries.length) {
        setPickerIndex(Math.max(0, filteredReplyEntries.length - 1));
      }
    }, [filteredReplyEntries.length, pickerIndex]);
    React.useEffect(() => {
      if (mode !== "annotate") return;
      const el = lineRefs.current[cursorLine];
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest" });
      }
    }, [cursorLine, mode, messageIndex]);
    React.useEffect(() => {
      if (editor) {
        const area = textareaRef.current;
        if (area) {
          area.focus();
          area.setSelectionRange(area.value.length, area.value.length);
        }
      } else if (mode === "threads" && filteringThreads) {
        filterInputRef.current?.focus();
      } else if (mode === "picker" && filteringReplies) {
        replyFilterInputRef.current?.focus();
      } else {
        rootRef.current?.focus();
      }
    }, [editor, loading, mode, filteringThreads, filteringReplies]);
    const activeRange = () => visualAnchor !== null ? normalizeRange(visualAnchor, cursorLine) : [cursorLine, cursorLine];
    const selectMessage = (index) => {
      const clamped = Math.max(0, Math.min(messages.length - 1, index));
      const msg = messages[clamped];
      if (!msg) return;
      setMessageIndex(clamped);
      setPickerIndex(clamped);
      setReplyFilter("");
      setFilteringReplies(false);
      setVisualAnchor(null);
      setEditor(null);
      setConfirmDiscard(false);
      setCursorLine(firstContentLine(parseMessageLines(msg.content)));
      setMode("annotate");
    };
    const switchToTarget = (choice) => {
      const nextTarget = {
        ...target?.scope ? { scope: target.scope } : {},
        channelId: choice.channelId,
        ...choice.kind === "thread" ? { threadId: choice.threadId } : {}
      };
      setFilteringThreads(false);
      setThreadFilter("");
      setFilteringReplies(false);
      setReplyFilter("");
      setEditor(null);
      setVisualAnchor(null);
      setConfirmDiscard(false);
      setStatus(null);
      setTarget(nextTarget);
      setMode("annotate");
    };
    const openThreadPicker = () => {
      setEditor(null);
      setVisualAnchor(null);
      setThreadFilter("");
      setFilteringThreads(false);
      setConfirmDiscard(false);
      setStatus(null);
      setMode("threads");
    };
    const openReplyPicker = () => {
      setEditor(null);
      setVisualAnchor(null);
      setReplyFilter("");
      setFilteringReplies(false);
      setPickerIndex(messageIndex);
      setConfirmDiscard(false);
      setStatus(null);
      setMode("picker");
    };
    const applyVerdict = (verdict, rangeOverride) => {
      if (!currentMessage) return;
      const [from, to] = rangeOverride ?? activeRange();
      const quote = sliceLineRange(parsedLines, from, to);
      if (!quote) {
        setStatus({ tone: "warn", text: "Move to a non-empty line to annotate." });
        return;
      }
      setAnnotationsByMessage((prev) => ({
        ...prev,
        [currentMessage.id]: toggleQuickVerdict(
          prev[currentMessage.id] ?? [],
          from,
          to,
          quote,
          verdict
        )
      }));
      setVisualAnchor(null);
      setEditor(null);
      setConfirmDiscard(false);
      setStatus(null);
    };
    const openLineEditor = (lineOverride) => {
      if (!currentMessage) return;
      const [from, to] = lineOverride !== void 0 ? [lineOverride, lineOverride] : activeRange();
      const quote = sliceLineRange(parsedLines, from, to);
      if (!quote) {
        setStatus({ tone: "warn", text: "Move to a non-empty line to annotate." });
        return;
      }
      const existing = from === to ? findAnnotationAtLine(currentAnnotations, from) : currentAnnotations.find((a) => a.startLine === from && a.endLine === to);
      setEditor({
        kind: "line",
        startLine: existing ? existing.startLine : from,
        endLine: existing ? existing.endLine : to,
        quote: existing ? existing.quote : quote,
        ...existing ? { existingId: existing.id } : {}
      });
      setEditorText(existing ? existing.comment : "");
      setConfirmDiscard(false);
      setStatus(null);
    };
    const openGeneralEditor = () => {
      setEditor({ kind: "general" });
      setEditorText(generalComment);
      setConfirmDiscard(false);
      setStatus(null);
    };
    const saveEditor = (overrideVerdict) => {
      if (!editor) return;
      if (editor.kind === "general") {
        const nextText = editorText.trim();
        setGeneralByTarget((prev) => ({ ...prev, [activeKey]: nextText }));
        setEditor(null);
        setStatus(null);
        return;
      }
      if (!currentMessage) return;
      const nextComment = overrideVerdict ? overrideVerdict === "yes" ? "Yes" : "No" : editorText.trim();
      if (!nextComment) {
        if (editor.existingId) {
          setAnnotationsByMessage((prev) => ({
            ...prev,
            [currentMessage.id]: removeAnnotationById(
              prev[currentMessage.id] ?? [],
              editor.existingId
            )
          }));
        }
        setEditor(null);
        setVisualAnchor(null);
        return;
      }
      setAnnotationsByMessage((prev) => ({
        ...prev,
        [currentMessage.id]: upsertLineAnnotation(prev[currentMessage.id] ?? [], {
          startLine: editor.startLine,
          endLine: editor.endLine,
          quote: editor.quote,
          comment: nextComment,
          ...overrideVerdict ? { verdict: overrideVerdict } : {},
          ...editor.existingId ? { existingId: editor.existingId } : {}
        })
      }));
      setEditor(null);
      setVisualAnchor(null);
      setStatus(null);
    };
    const removeCurrentLineAnnotation = () => {
      if (!currentMessage) return;
      const existing = findAnnotationAtLine(currentAnnotations, cursorLine);
      if (!existing) return;
      setAnnotationsByMessage((prev) => ({
        ...prev,
        [currentMessage.id]: removeAnnotationById(
          prev[currentMessage.id] ?? [],
          existing.id
        )
      }));
      setStatus(null);
    };
    const noteLabel = (count) => `${count} ${count === 1 ? "annotation" : "annotations"}`;
    const showToast = (options) => {
      try {
        ctx.reflect.get("ui")?.toast?.(options);
      } catch {
      }
    };
    const handleCopy = async () => {
      if (!payload) {
        setStatus({ tone: "warn", text: "Add at least one annotation or general comment first." });
        return;
      }
      const ok = await writeClipboard(ctx.reflect.get("host"), payload);
      if (ok) {
        const message = `Copied ${noteLabel(activeTargetNotes)} to clipboard.`;
        setStatus({ tone: "info", text: message });
        showToast({ message, tone: "success" });
      } else {
        setStatus({ tone: "error", text: "Could not access clipboard." });
      }
    };
    const handleInsert = async () => {
      if (!payload) {
        setStatus({ tone: "warn", text: "Add at least one annotation or general comment first." });
        return;
      }
      if (!target || busy) return;
      setBusy(true);
      try {
        const result = await bridge.deliverToComposer(
          target,
          payload,
          ctx.reflect.get("host")
        );
        if (result.ok && result.mode === "composer") {
          showToast({
            message: `Inserted ${noteLabel(activeTargetNotes)} into ${result.destination === "thread" ? "thread" : "channel"} composer.`,
            tone: "success"
          });
          close();
          return;
        }
        if (result.ok && result.mode === "clipboard") {
          const message = "That thread's composer isn't open \u2014 copied annotations to clipboard (or press \u2318\u21B5 to send directly to it).";
          setStatus({ tone: "info", text: message });
          showToast({
            message: `Copied ${noteLabel(activeTargetNotes)} to clipboard (thread composer not open).`,
            tone: "info"
          });
          return;
        }
        setStatus({ tone: "error", text: "Could not insert into composer or copy." });
      } finally {
        setBusy(false);
      }
    };
    const handleSend = async () => {
      if (!payload) {
        setStatus({ tone: "warn", text: "Add at least one annotation or general comment first." });
        return;
      }
      if (!target || busy) return;
      const connection = ctx.relay.snapshot();
      if (connection.status !== "ready" || !connection.session) {
        setStatus({ tone: "error", text: "Buzz is not connected to the relay." });
        return;
      }
      setBusy(true);
      setStatus({ tone: "info", text: "Sending annotated reply\u2026" });
      try {
        const handle = bridge.findHandle(target);
        const mentions = resolveReplyMentions(
          currentMessage,
          handle,
          connection.session.viewer
        );
        await sendConsolidatedReply(connection.session, target, payload, mentions);
        showToast({
          message: `Sent ${noteLabel(activeTargetNotes)} to ${target.threadId ? "thread" : "channel"}.`,
          tone: "success"
        });
        close();
      } catch (err) {
        setStatus({
          tone: "error",
          text: err instanceof Error ? err.message : "Failed to send reply."
        });
      } finally {
        setBusy(false);
      }
    };
    const requestClose = () => {
      if (totalUnsavedNotes > 0 && !confirmDiscard) {
        setConfirmDiscard(true);
        setStatus({
          tone: "warn",
          text: `Discard ${totalUnsavedNotes} unsaved ${totalUnsavedNotes === 1 ? "note" : "notes"}? Press Esc/q again to discard, \u21E7\u21B5 to insert, or \u2318\u21B5 to send.`
        });
        return;
      }
      close();
    };
    const latestKeysRef = React.useRef(() => {
    });
    latestKeysRef.current = (event) => {
      if (busy) return;
      const key = event.key;
      const mod = event.metaKey || event.ctrlKey;
      if (editor) {
        if (key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setEditor(null);
          return;
        }
        if (event.ctrlKey && !event.metaKey && !event.altKey) {
          if ((key.toLowerCase() === "y" || event.code === "KeyY") && editor.kind === "line") {
            event.preventDefault();
            event.stopImmediatePropagation();
            saveEditor("yes");
            return;
          }
          if ((key.toLowerCase() === "n" || event.code === "KeyN") && editor.kind === "line") {
            event.preventDefault();
            event.stopImmediatePropagation();
            saveEditor("no");
            return;
          }
        }
        if (key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          event.stopImmediatePropagation();
          saveEditor();
          return;
        }
        return;
      }
      if (mode === "threads" && filteringThreads) {
        if (key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setFilteringThreads(false);
          return;
        }
        if (key === "ArrowDown") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setThreadIndex(
            (i) => Math.min(Math.max(0, filteredThreadChoices.length - 1), i + 1)
          );
          return;
        }
        if (key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setThreadIndex((i) => Math.max(0, i - 1));
          return;
        }
        if (key === "Enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const picked = filteredThreadChoices[threadIndex];
          if (picked) switchToTarget(picked);
          return;
        }
        return;
      }
      if (mode === "picker" && filteringReplies) {
        if (key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setFilteringReplies(false);
          return;
        }
        if (key === "ArrowDown") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setPickerIndex(
            (i) => Math.min(Math.max(0, filteredReplyEntries.length - 1), i + 1)
          );
          return;
        }
        if (key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setPickerIndex((i) => Math.max(0, i - 1));
          return;
        }
        if (key === "Enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const picked = filteredReplyEntries[pickerIndex];
          if (picked) selectMessage(picked.originalIndex);
          return;
        }
        return;
      }
      if (key === "f" && !mod && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleFullscreen();
        return;
      }
      if (key === "m" && !mod && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleRawMarkdown();
        return;
      }
      if (key === "Enter" && mod && !event.shiftKey && mode !== "threads") {
        event.preventDefault();
        event.stopImmediatePropagation();
        void handleSend();
        return;
      }
      if (key === "Enter" && event.shiftKey && !mod && mode !== "threads") {
        event.preventDefault();
        event.stopImmediatePropagation();
        void handleInsert();
        return;
      }
      if (mode === "threads") {
        if (key === "Escape" || key === "q" || key === "t") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (messages.length > 0) {
            setMode("annotate");
          } else {
            requestClose();
          }
          return;
        }
        if (key === "/") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setFilteringThreads(true);
          return;
        }
        if (key === "j" || key === "ArrowDown") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setThreadIndex(
            (i) => Math.min(Math.max(0, filteredThreadChoices.length - 1), i + 1)
          );
          return;
        }
        if (key === "k" || key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setThreadIndex((i) => Math.max(0, i - 1));
          return;
        }
        if (key === "Enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const picked = filteredThreadChoices[threadIndex];
          if (picked) switchToTarget(picked);
        }
        return;
      }
      if (mode === "preview") {
        if (key === "Escape" || key === "p" || key === "q") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setMode("annotate");
          return;
        }
        if (key === "y" && !mod && !event.shiftKey || key === "C" && event.shiftKey && !mod) {
          event.preventDefault();
          event.stopImmediatePropagation();
          void handleCopy();
        }
        return;
      }
      if (mode === "picker") {
        if (key === "Escape" || key === "q" || key === "r") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setReplyFilter("");
          setFilteringReplies(false);
          setMode("annotate");
          return;
        }
        if (key === "/") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setFilteringReplies(true);
          return;
        }
        if (key === "t") {
          event.preventDefault();
          event.stopImmediatePropagation();
          openThreadPicker();
          return;
        }
        if (key === "j" || key === "ArrowDown") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setPickerIndex(
            (i) => Math.min(Math.max(0, filteredReplyEntries.length - 1), i + 1)
          );
          return;
        }
        if (key === "k" || key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setPickerIndex((i) => Math.max(0, i - 1));
          return;
        }
        if (key === "Enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const picked = filteredReplyEntries[pickerIndex];
          if (picked) selectMessage(picked.originalIndex);
        }
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (visualAnchor !== null) {
          setVisualAnchor(null);
          return;
        }
        requestClose();
        return;
      }
      if (key === "q" && !mod) {
        event.preventDefault();
        event.stopImmediatePropagation();
        requestClose();
        return;
      }
      if (confirmDiscard) {
        setConfirmDiscard(false);
        setStatus(null);
      }
      if (event.ctrlKey && !event.metaKey && !event.altKey) {
        if (key.toLowerCase() === "y" || event.code === "KeyY") {
          event.preventDefault();
          event.stopImmediatePropagation();
          applyVerdict("yes");
          return;
        }
        if (key.toLowerCase() === "n" || event.code === "KeyN") {
          event.preventDefault();
          event.stopImmediatePropagation();
          applyVerdict("no");
          return;
        }
        if (key.toLowerCase() === "d" || event.code === "KeyD") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setCursorLine((i) => Math.min(Math.max(0, parsedLines.length - 1), i + 10));
          return;
        }
        if (key.toLowerCase() === "u" || event.code === "KeyU") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setCursorLine((i) => Math.max(0, i - 10));
          return;
        }
      }
      if (mod) return;
      const now = Date.now();
      const prev = pendingChordRef.current;
      if (prev && now - prev.at < 500) {
        if (prev.key === "g" && key === "g") {
          event.preventDefault();
          event.stopImmediatePropagation();
          pendingChordRef.current = null;
          setCursorLine(0);
          return;
        }
        if (prev.key === "]" && key === "]") {
          event.preventDefault();
          event.stopImmediatePropagation();
          pendingChordRef.current = null;
          setCursorLine((i) => jumpSectionLine(parsedLines, i, 1));
          return;
        }
        if (prev.key === "[" && key === "[") {
          event.preventDefault();
          event.stopImmediatePropagation();
          pendingChordRef.current = null;
          setCursorLine((i) => jumpSectionLine(parsedLines, i, -1));
          return;
        }
      }
      if (key === "g" || key === "]" || key === "[") {
        event.preventDefault();
        event.stopImmediatePropagation();
        pendingChordRef.current = { key, at: now };
        return;
      }
      pendingChordRef.current = null;
      if (key === "j" || key === "ArrowDown") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey && visualAnchor === null) setVisualAnchor(cursorLine);
        setCursorLine((i) => Math.min(Math.max(0, parsedLines.length - 1), i + 1));
        return;
      }
      if (key === "k" || key === "ArrowUp") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey && visualAnchor === null) setVisualAnchor(cursorLine);
        setCursorLine((i) => Math.max(0, i - 1));
        return;
      }
      if (key === "G" && event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setCursorLine(Math.max(0, parsedLines.length - 1));
        return;
      }
      if (key === "v" || key === "V") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setVisualAnchor((anchor) => anchor === null ? cursorLine : null);
        return;
      }
      if (key === "y" && !event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void handleCopy();
        return;
      }
      if (key === "n" || key === "N") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const next = nextAnnotatedLine(
          currentAnnotations,
          cursorLine,
          key === "N" ? -1 : 1
        );
        if (next !== void 0) setCursorLine(next);
        return;
      }
      if (key === "Enter") {
        event.preventDefault();
        event.stopImmediatePropagation();
        openLineEditor();
        return;
      }
      if (key === "c") {
        event.preventDefault();
        event.stopImmediatePropagation();
        openGeneralEditor();
        return;
      }
      if (key === "d" || key === "x" || key === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        removeCurrentLineAnnotation();
        return;
      }
      if (key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const next = nextAnnotatedLine(
          currentAnnotations,
          cursorLine,
          event.shiftKey ? -1 : 1
        );
        if (next !== void 0) setCursorLine(next);
        return;
      }
      if (key === "p") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMode("preview");
        return;
      }
      if (key === "r") {
        event.preventDefault();
        event.stopImmediatePropagation();
        openReplyPicker();
        return;
      }
      if (key === "t") {
        event.preventDefault();
        event.stopImmediatePropagation();
        openThreadPicker();
        return;
      }
      if (key === "C" && event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void handleCopy();
      }
    };
    React.useEffect(() => {
      const listener = (event) => latestKeysRef.current(event);
      window.addEventListener("keydown", listener, { capture: true });
      return () => window.removeEventListener("keydown", listener, { capture: true });
    }, []);
    const [selFrom, selTo] = visualAnchor !== null ? normalizeRange(visualAnchor, cursorLine) : [-1, -1];
    const notesEndingAt = React.useMemo(() => {
      const map = /* @__PURE__ */ new Map();
      for (const note of currentAnnotations) {
        const list = map.get(note.endLine) ?? [];
        list.push(note);
        map.set(note.endLine, list);
      }
      return map;
    }, [currentAnnotations]);
    const scopeLabel = target?.threadId ? "Thread" : "Channel";
    return h(
      "div",
      {
        ref: rootRef,
        tabIndex: -1,
        "data-iloveitaly-annotate": "root",
        "data-fullscreen": fullscreen ? "true" : "false",
        "data-raw": rawMarkdown ? "true" : "false"
      },
      // Header
      h(
        "header",
        { className: "ba-header" },
        h(
          "div",
          { className: "ba-header-left" },
          h(
            "span",
            { className: "ba-title" },
            mode === "threads" ? "Switch thread or conversation" : mode === "picker" ? "Pick a reply to annotate" : currentMessage ? `${currentMessage.authorName} \xB7 ${relativeTime(currentMessage.createdAt)}` : "Annotate message"
          ),
          mode !== "threads" ? h("span", { className: "ba-pill" }, scopeLabel) : null,
          mode !== "threads" && messages.length > 1 ? h("span", { className: "ba-pill" }, `${messageIndex + 1} / ${messages.length}`) : null,
          activeTargetNotes > 0 ? h(
            "span",
            { className: "ba-pill ba-pill-accent" },
            `${activeTargetNotes} ${activeTargetNotes === 1 ? "note" : "notes"}`
          ) : null,
          visualAnchor !== null && mode === "annotate" ? h(
            "span",
            { className: "ba-pill ba-pill-visual" },
            `SELECT L${selFrom + 1}\u2013L${selTo + 1}`
          ) : null
        ),
        h(
          "div",
          { className: "ba-header-actions" },
          mode === "annotate" ? h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              title: rawMarkdown ? "Show formatted Markdown (m)" : "Show raw Markdown source (m)",
              "aria-pressed": rawMarkdown ? "true" : "false",
              onMouseDown: keepFocus,
              onClick: toggleRawMarkdown
            },
            rawMarkdown ? "Formatted " : "Raw ",
            h("span", { className: "ba-kbd" }, "m")
          ) : null,
          h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              title: fullscreen ? "Exit fullscreen (f)" : "Expand to fullscreen (f)",
              "aria-pressed": fullscreen ? "true" : "false",
              onMouseDown: keepFocus,
              onClick: toggleFullscreen
            },
            fullscreen ? "Compact " : "Full ",
            h("span", { className: "ba-kbd" }, "f")
          ),
          h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              onMouseDown: keepFocus,
              onClick: () => mode === "threads" ? setMode("annotate") : openThreadPicker()
            },
            mode === "threads" ? "Back " : "Threads ",
            h("span", { className: "ba-kbd" }, "t")
          ),
          mode !== "threads" && messages.length > 1 ? h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              onMouseDown: keepFocus,
              onClick: () => mode === "picker" ? setMode("annotate") : openReplyPicker()
            },
            mode === "picker" ? "Back " : "Replies ",
            h("span", { className: "ba-kbd" }, "r")
          ) : null,
          mode !== "threads" ? h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              onMouseDown: keepFocus,
              onClick: () => openGeneralEditor()
            },
            generalComment ? "Edit general " : "General ",
            h("span", { className: "ba-kbd" }, "c")
          ) : null,
          mode !== "threads" ? h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              disabled: !payload,
              onMouseDown: keepFocus,
              onClick: () => setMode((m) => m === "preview" ? "annotate" : "preview")
            },
            mode === "preview" ? "Back " : "Preview ",
            h("span", { className: "ba-kbd" }, "p")
          ) : null,
          mode !== "threads" ? h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              disabled: !payload || busy,
              onMouseDown: keepFocus,
              onClick: () => void handleInsert()
            },
            "Insert ",
            h("span", { className: "ba-kbd" }, "\u21E7\u21B5")
          ) : null,
          mode !== "threads" ? h(
            "button",
            {
              type: "button",
              className: "ba-btn ba-btn-primary",
              disabled: !payload || busy,
              onMouseDown: keepFocus,
              onClick: () => void handleSend()
            },
            "Send ",
            h("span", { className: "ba-kbd" }, "\u2318\u21B5")
          ) : null
        )
      ),
      // Filter bar in thread picker mode
      mode === "threads" ? h(
        "div",
        { className: "ba-filter-bar" },
        h("input", {
          ref: filterInputRef,
          type: "text",
          className: "ba-filter-input",
          value: threadFilter,
          placeholder: "Press / to filter threads & conversations\u2026 (j/k move, Enter open, Esc back)",
          onFocus: () => setFilteringThreads(true),
          onBlur: () => setFilteringThreads(false),
          onChange: (e) => setThreadFilter(e.target.value)
        })
      ) : null,
      // Filter bar in reply picker mode
      mode === "picker" ? h(
        "div",
        { className: "ba-filter-bar" },
        h("input", {
          ref: replyFilterInputRef,
          type: "text",
          className: "ba-filter-input",
          value: replyFilter,
          placeholder: "Press / to filter replies\u2026 (j/k move, Enter open, Esc back)",
          onFocus: () => setFilteringReplies(true),
          onBlur: () => setFilteringReplies(false),
          onChange: (e) => setReplyFilter(e.target.value)
        })
      ) : null,
      // Main scrollable area
      h(
        "div",
        { className: "ba-body" },
        mode === "threads" ? threadsLoading ? h("div", { className: "ba-empty" }, "Loading threads in this channel\u2026") : threadsError ? h("div", { className: "ba-empty" }, threadsError) : !filteredThreadChoices.length ? h("div", { className: "ba-empty" }, "No matching threads or conversations.") : filteredThreadChoices.map((choice, idx) => {
          const isCurrent = sameTarget(target, choice);
          const savedCount = notesByTargetKey[switchableKey(choice)] ?? 0;
          const badgeText = choice.kind === "thread" ? `Thread \xB7 ${choice.replyCount} ${choice.replyCount === 1 ? "reply" : "replies"}` : choice.kind === "channel-timeline" ? "Main timeline" : choice.detail;
          return h(
            "div",
            {
              key: `${choice.kind}:${choice.channelId}:${choice.kind === "thread" ? choice.threadId : ""}`,
              className: "ba-picker-row",
              "data-active": idx === threadIndex ? "true" : "false",
              onClick: () => switchToTarget(choice)
            },
            h(
              "div",
              { className: "ba-picker-main" },
              h(
                "div",
                { className: "ba-picker-meta" },
                h("span", { className: "ba-pill" }, badgeText),
                choice.lastActivityAt ? h("span", null, relativeTime(choice.lastActivityAt)) : null,
                isCurrent ? h("span", { className: "ba-pill ba-pill-accent" }, "Current") : null
              ),
              h("div", { className: "ba-picker-preview" }, choice.label),
              choice.kind === "thread" ? h("div", { className: "ba-picker-detail" }, choice.detail) : null
            ),
            savedCount > 0 ? h(
              "span",
              { className: "ba-pill ba-pill-accent" },
              `${savedCount} ${savedCount === 1 ? "note" : "notes"}`
            ) : null
          );
        }) : loading ? h("div", { className: "ba-empty" }, "Loading latest message\u2026") : loadError ? h("div", { className: "ba-empty" }, loadError) : mode === "preview" ? h(
          "pre",
          { className: "ba-preview-pre" },
          payload || "(No annotations yet \u2014 press p or Esc to return.)"
        ) : mode === "picker" ? !filteredReplyEntries.length ? h("div", { className: "ba-empty" }, "No matching replies.") : filteredReplyEntries.map(({ msg, originalIndex }, idx) => {
          const count = (annotationsByMessage[msg.id] ?? []).length;
          return h(
            "div",
            {
              key: msg.id,
              className: "ba-picker-row",
              "data-active": idx === pickerIndex ? "true" : "false",
              onClick: () => selectMessage(originalIndex)
            },
            h(
              "div",
              { className: "ba-picker-main" },
              h(
                "div",
                { className: "ba-picker-meta" },
                h("strong", null, `#${originalIndex + 1} ${msg.authorName}`),
                h("span", null, relativeTime(msg.createdAt)),
                msg.isAgent ? h("span", { className: "ba-pill" }, "Agent") : null
              ),
              h("div", { className: "ba-picker-preview" }, summarizeMessage(msg.content))
            ),
            count > 0 ? h(
              "span",
              { className: "ba-pill ba-pill-accent" },
              `${count} ${count === 1 ? "note" : "notes"}`
            ) : null
          );
        }) : parsedLines.map((line) => {
          const isActive = line.index === cursorLine;
          const isSelected = visualAnchor !== null && line.index >= selFrom && line.index <= selTo;
          const covering = findAnnotationAtLine(
            currentAnnotations,
            line.index
          );
          const verdictTone = covering ? covering.verdict ?? "comment" : void 0;
          const endingNotes = notesEndingAt.get(line.index) ?? [];
          const tableInfo = rawMarkdown ? void 0 : tableLines.get(line.index);
          const fenceInfo = rawMarkdown ? void 0 : codeFences.get(line.index);
          return h(
            "div",
            {
              key: line.index,
              ref: (el) => {
                lineRefs.current[line.index] = el;
              },
              className: "ba-line-wrap",
              "data-active": isActive ? "true" : "false",
              "data-selected": isSelected ? "true" : "false",
              ...tableInfo ? { "data-table-role": tableInfo.role } : {},
              ...verdictTone ? { "data-verdict": verdictTone } : {}
            },
            h(
              "div",
              {
                className: "ba-line-row",
                onClick: () => {
                  setCursorLine(line.index);
                  if (visualAnchor !== null) setVisualAnchor(null);
                },
                onDoubleClick: () => openLineEditor(line.index)
              },
              h("span", { className: "ba-line-num" }, String(line.index + 1)),
              h(
                "span",
                {
                  className: "ba-line-text",
                  "data-kind": line.kind
                },
                rawMarkdown ? line.raw || " " : renderFormattedLine(h, line, {
                  ...tableInfo ? { table: tableInfo } : {},
                  ...fenceInfo ? { fence: fenceInfo } : {}
                })
              ),
              isActive && !editor && line.kind !== "blank" && tableInfo?.role !== "separator" ? h(
                "span",
                { className: "ba-row-actions" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-btn ba-row-btn ba-btn-yes",
                    title: "Mark Yes (Ctrl+Y)",
                    onMouseDown: keepFocus,
                    onClick: (e) => {
                      e.stopPropagation();
                      applyVerdict("yes", [line.index, line.index]);
                    }
                  },
                  "Yes"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-btn ba-row-btn ba-btn-no",
                    title: "Mark No (Ctrl+N)",
                    onMouseDown: keepFocus,
                    onClick: (e) => {
                      e.stopPropagation();
                      applyVerdict("no", [line.index, line.index]);
                    }
                  },
                  "No"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-btn ba-row-btn",
                    title: "Add comment (Enter)",
                    onMouseDown: keepFocus,
                    onClick: (e) => {
                      e.stopPropagation();
                      openLineEditor(line.index);
                    }
                  },
                  "Note"
                )
              ) : null
            ),
            ...endingNotes.map(
              (note) => h(
                "div",
                {
                  key: note.id,
                  className: "ba-line-note",
                  "data-tone": note.verdict ?? "comment",
                  onClick: () => {
                    setCursorLine(note.startLine);
                    setEditor({
                      kind: "line",
                      startLine: note.startLine,
                      endLine: note.endLine,
                      quote: note.quote,
                      existingId: note.id
                    });
                    setEditorText(note.comment);
                  }
                },
                h(
                  "span",
                  null,
                  h(
                    "span",
                    { className: "ba-note-label" },
                    note.startLine === note.endLine ? `L${note.startLine + 1}` : `L${note.startLine + 1}\u2013L${note.endLine + 1}`
                  ),
                  note.comment
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-note-remove",
                    "aria-label": "Remove annotation",
                    title: "Remove annotation (d)",
                    onMouseDown: keepFocus,
                    onClick: (e) => {
                      e.stopPropagation();
                      if (!currentMessage) return;
                      setAnnotationsByMessage((prev) => ({
                        ...prev,
                        [currentMessage.id]: removeAnnotationById(
                          prev[currentMessage.id] ?? [],
                          note.id
                        )
                      }));
                    }
                  },
                  "\xD7"
                )
              )
            )
          );
        })
      ),
      // General comment summary bar (when set and editor closed)
      mode !== "threads" && generalComment && !editor ? h(
        "div",
        {
          className: "ba-general-bar",
          onClick: () => openGeneralEditor(),
          title: "Click or press c to edit general comment"
        },
        h(
          "span",
          { className: "ba-general-text" },
          h("strong", null, "General comment: "),
          generalComment
        ),
        h(
          "button",
          {
            type: "button",
            className: "ba-note-remove",
            "aria-label": "Clear general comment",
            onMouseDown: keepFocus,
            onClick: (e) => {
              e.stopPropagation();
              setGeneralByTarget((prev) => ({ ...prev, [activeKey]: "" }));
            }
          },
          "\xD7"
        )
      ) : null,
      // Inline line-comment or general-comment editor drawer
      editor ? h(
        "div",
        { className: "ba-editor-drawer" },
        editor.kind === "line" ? h("blockquote", { className: "ba-editor-quote" }, editor.quote) : h("strong", null, "General comment (appended to line annotations)"),
        h("textarea", {
          ref: textareaRef,
          className: "ba-textarea",
          value: editorText,
          placeholder: editor.kind === "line" ? "Write feedback for this line\u2026 (Enter to save, Shift+Enter for newline, Ctrl+Y/N for Yes/No)" : "Write overall feedback to append alongside your line annotations\u2026",
          onChange: (e) => setEditorText(e.target.value)
        }),
        h(
          "div",
          { className: "ba-editor-bar" },
          h(
            "span",
            { className: "ba-editor-hint" },
            editor.kind === "line" ? "Enter save \xB7 Shift+Enter newline \xB7 Ctrl+Y Yes \xB7 Ctrl+N No \xB7 Esc cancel" : "Enter save \xB7 Shift+Enter newline \xB7 Empty clears \xB7 Esc cancel"
          ),
          h(
            "div",
            { style: { display: "flex", gap: "6px" } },
            editor.kind === "line" ? h(
              "button",
              {
                type: "button",
                className: "ba-btn ba-btn-yes",
                onMouseDown: keepFocus,
                onClick: () => saveEditor("yes")
              },
              "Yes"
            ) : null,
            editor.kind === "line" ? h(
              "button",
              {
                type: "button",
                className: "ba-btn ba-btn-no",
                onMouseDown: keepFocus,
                onClick: () => saveEditor("no")
              },
              "No"
            ) : null,
            h(
              "button",
              {
                type: "button",
                className: "ba-btn",
                onMouseDown: keepFocus,
                onClick: () => setEditor(null)
              },
              "Cancel"
            ),
            h(
              "button",
              {
                type: "button",
                className: "ba-btn ba-btn-primary",
                onMouseDown: keepFocus,
                onClick: () => saveEditor()
              },
              "Save"
            )
          )
        )
      ) : null,
      // Status / warning banner
      status ? h(
        "div",
        {
          className: "ba-status",
          "data-tone": status.tone,
          role: status.tone === "error" ? "alert" : "status"
        },
        h("span", null, status.text)
      ) : null,
      // Footer key legend
      h(
        "footer",
        { className: "ba-footer" },
        mode === "threads" || mode === "picker" ? [
          h("span", { key: "jk" }, h("span", { className: "ba-kbd" }, "j/k"), " move"),
          h("span", { key: "filter" }, h("span", { className: "ba-kbd" }, "/"), " filter"),
          h(
            "span",
            { key: "open" },
            h("span", { className: "ba-kbd" }, "\u21B5"),
            mode === "threads" ? " open thread" : " open reply"
          ),
          h("span", { key: "back" }, h("span", { className: "ba-kbd" }, "Esc"), " back"),
          h("span", { key: "full" }, h("span", { className: "ba-kbd" }, "f"), fullscreen ? " compact" : " full")
        ] : [
          h("span", { key: "jk" }, h("span", { className: "ba-kbd" }, "j/k"), " move"),
          h("span", { key: "sec" }, h("span", { className: "ba-kbd" }, "[[/]]"), " items"),
          h("span", { key: "v" }, h("span", { className: "ba-kbd" }, "v"), " range"),
          h("span", { key: "yn" }, h("span", { className: "ba-kbd" }, "^Y"), "/", h("span", { className: "ba-kbd" }, "^N"), " Yes/No"),
          h("span", { key: "ent" }, h("span", { className: "ba-kbd" }, "\u21B5"), " comment"),
          h("span", { key: "c" }, h("span", { className: "ba-kbd" }, "c"), " general"),
          h("span", { key: "d" }, h("span", { className: "ba-kbd" }, "d"), " remove"),
          h("span", { key: "nn" }, h("span", { className: "ba-kbd" }, "n/N"), " notes"),
          h("span", { key: "y" }, h("span", { className: "ba-kbd" }, "y"), " copy"),
          h("span", { key: "t" }, h("span", { className: "ba-kbd" }, "t"), " threads"),
          h("span", { key: "r" }, h("span", { className: "ba-kbd" }, "r"), " replies"),
          h("span", { key: "md" }, h("span", { className: "ba-kbd" }, "m"), rawMarkdown ? " formatted" : " raw"),
          h("span", { key: "full" }, h("span", { className: "ba-kbd" }, "f"), fullscreen ? " compact" : " full"),
          h("span", { key: "ins" }, h("span", { className: "ba-kbd" }, "\u21E7\u21B5"), " insert"),
          h("span", { key: "snd" }, h("span", { className: "ba-kbd" }, "\u2318\u21B5"), " send")
        ]
      )
    );
  };
}

// src/index.ts
var QUICK_VIEW_ID = "annotate-message";
var inject = ["react", "relay", "conversation", "shortcuts", "pages"];
function apply(ctx) {
  const React = ctx.react;
  const h = React.createElement;
  const bridge = createComposerBridge();
  let pendingRequest;
  ctx.effect(() => {
    const doc = globalThis.document;
    if (!doc?.head) return;
    const style = doc.createElement("style");
    style.dataset.plugin = "com.iloveitaly.annotate";
    style.textContent = ANNOTATE_STYLES;
    doc.head.append(style);
    return () => style.remove();
  });
  ctx.effect(() => {
    const doc = globalThis.document;
    if (!doc) return;
    const onFocusIn = (event) => bridge.observeFocusIn(event.target);
    doc.addEventListener("focusin", onFocusIn, true);
    return () => doc.removeEventListener("focusin", onFocusIn, true);
  });
  ctx.conversation.registerTool({
    id: "composer-bridge",
    title: "Annotate composer bridge",
    order: 999,
    component: function ComposerBridgeMarker(props) {
      const markerRef = React.useRef(null);
      const propsRef = React.useRef(props);
      propsRef.current = props;
      const handleKey = bridge.keyFor(props.scope, props.channelId, props.threadRootId);
      React.useEffect(() => {
        const unregister = bridge.register({
          key: handleKey,
          scope: propsRef.current.scope,
          channelId: propsRef.current.channelId,
          ...propsRef.current.threadRootId ? { threadRootId: propsRef.current.threadRootId } : {},
          get disabled() {
            return propsRef.current.disabled;
          },
          get recipients() {
            return propsRef.current.recipients;
          },
          get audienceRecipients() {
            return propsRef.current.audience?.recipients ?? [];
          },
          insertText: (text) => propsRef.current.insertText(text),
          focus: () => propsRef.current.focus?.(),
          getElement: () => markerRef.current
        });
        return unregister;
      }, [handleKey]);
      return h("span", {
        ref: markerRef,
        "data-iloveitaly-annotate": "composer-marker",
        style: { display: "none" }
      });
    }
  });
  const openAnnotator = (request) => {
    if (typeof ctx.pages.openQuickView !== "function") return;
    const resolvedTarget = request?.target ?? bridge.resolveActiveTarget(ctx);
    const preferredMessageId = request?.preferredMessageId ?? (request?.initialMode === "threads" ? void 0 : bridge.resolveSelectedMessage()?.messageId);
    pendingRequest = resolvedTarget ? {
      target: resolvedTarget,
      ...request?.initialMode ? { initialMode: request.initialMode } : {},
      ...preferredMessageId ? { preferredMessageId } : {},
      ...request?.fallbackMessage ? { fallbackMessage: request.fallbackMessage } : {}
    } : void 0;
    ctx.pages.openQuickView(QUICK_VIEW_ID);
  };
  if (typeof ctx.pages.registerQuickView === "function") {
    ctx.pages.registerQuickView({
      id: QUICK_VIEW_ID,
      title: "Annotate message",
      component: createAnnotateQuickView(ctx, bridge, () => {
        const current = pendingRequest;
        pendingRequest = void 0;
        return current;
      })
    });
  }
  const isApple = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");
  ctx.shortcuts.register({
    id: "annotate-latest",
    title: "Annotate latest message",
    binding: isApple ? { key: "r", ctrl: true, shift: true } : { key: "d", mod: true, shift: true },
    order: 60,
    allowInEditable: true,
    run: () => openAnnotator()
  });
  ctx.shortcuts.register({
    id: "annotate-pick-thread",
    title: "Annotate another thread",
    binding: isApple ? { key: "t", ctrl: true, shift: true } : { key: "d", mod: true, shift: true, alt: true },
    order: 61,
    allowInEditable: true,
    run: () => openAnnotator({ initialMode: "threads" })
  });
  function AnnotateIcon() {
    return h(
      "svg",
      {
        width: 16,
        height: 16,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true"
      },
      h("path", { d: "M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" }),
      h("path", { d: "M13.5 6.5l4 4" })
    );
  }
  ctx.conversation.registerMessageAction?.({
    id: "annotate-message-action",
    title: "Annotate message",
    icon: AnnotateIcon,
    placement: "toolbar",
    group: "primary",
    order: 55,
    matches: (message) => Boolean((message.sourceContent ?? message.content)?.trim()),
    component: function AnnotateMessageActionTrigger({ message, session, close }) {
      React.useEffect(() => {
        const activeTarget = bridge.resolveActiveTarget(ctx);
        const effectiveThread = message.threadRootId ?? (activeTarget?.channelId === message.channelId ? activeTarget.threadId : void 0);
        const profile = session.profiles?.snapshot()?.get(message.authorId);
        const authorName = profile?.displayName?.trim() || profile?.name?.trim() || `${message.authorId.slice(0, 8)}\u2026`;
        close();
        openAnnotator({
          target: {
            channelId: message.channelId,
            ...effectiveThread ? { threadId: effectiveThread } : {}
          },
          preferredMessageId: message.id,
          fallbackMessage: {
            id: message.id,
            channelId: message.channelId,
            ...effectiveThread ? { threadRootId: effectiveThread } : {},
            authorId: message.authorId,
            authorName,
            isAgent: Boolean(profile?.isAgent),
            createdAt: message.createdAt,
            content: (message.sourceContent ?? message.content).trim()
          }
        });
      }, [message.id]);
      return null;
    }
  });
}
export {
  apply,
  inject
};
