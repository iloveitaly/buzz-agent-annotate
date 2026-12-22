// Tracks mounted Buzz composers across main timelines, Solo chats, and threads.
import type {
  BuzzContext,
  ComposerRecipient,
  FocusedConversation,
  HostService,
} from "./buzz-types";

export type ComposerHandle = Readonly<{
  key: string;
  scope: string;
  channelId: string;
  threadRootId?: string;
  disabled: boolean;
  recipients: readonly ComposerRecipient[];
  audienceRecipients: readonly ComposerRecipient[];
  insertText(text: string): boolean;
  focus?(): void;
  getElement(): HTMLElement | null;
}>;

export type ConversationTarget = Readonly<{
  scope?: string;
  channelId: string;
  threadId?: string;
}>;

export type DeliveryResult = Readonly<{
  ok: boolean;
  mode: "composer" | "clipboard" | "none";
  destination: "thread" | "channel" | "clipboard" | "none";
}>;

const HEX_64 = /^[0-9a-f]{64}$/i;

export type SelectedMessageInfo = Readonly<{
  messageId: string;
  element: HTMLElement;
}>;

const keyFor = (scope: string, channelId: string, threadRootId?: string) =>
  `${scope}::${channelId}::${threadRootId ?? ""}`;

function isVisible(element: HTMLElement | null): boolean {
  if (!element || !element.isConnected) return false;
  // Walk up from our hidden marker span to its parent toolbar/composer container.
  const host = element.parentElement;
  if (!host) return false;
  const rect = host.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function composerContainer(element: HTMLElement | null): HTMLElement | null {
  if (!element) return null;
  return (
    element.closest<HTMLElement>(
      "[data-composer], form, [role='dialog'], [data-panel-workspace], [data-main-workspace], [data-solo-focus-pane]",
    ) ?? element.parentElement
  );
}

function workspacePaneContainer(element: HTMLElement | null): HTMLElement | null {
  if (!element) return null;
  return element.closest<HTMLElement>(
    "[role='dialog'], [data-panel-workspace], [data-main-workspace], [data-solo-focus-pane]",
  );
}

function selectedMessageRow(
  node: Node | null | undefined,
): SelectedMessageInfo | undefined {
  if (!node) return undefined;
  const el =
    typeof Element !== "undefined" && node instanceof Element
      ? node
      : node.parentElement;
  const row = el?.closest<HTMLElement>("[data-message-id]") ?? null;
  if (!row || !row.isConnected) return undefined;
  if (
    row.closest(
      '[inert], [hidden], [aria-hidden="true"], [data-iloveitaly-annotate="root"]',
    )
  ) {
    return undefined;
  }
  const id = row.dataset.messageId?.trim();
  if (!id || !HEX_64.test(id)) return undefined;
  return { messageId: id.toLowerCase(), element: row };
}

/**
 * Resolves a message row currently focused via keyboard selection or containing
 * a non-collapsed text highlight inside the Buzz UI.
 */
export function resolveSelectedMessage(
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
): SelectedMessageInfo | undefined {
  if (!doc) return undefined;
  const focused = selectedMessageRow(doc.activeElement);
  if (focused) return focused;

  const selection =
    doc.defaultView?.getSelection?.() ?? globalThis.getSelection?.();
  if (selection && !selection.isCollapsed) {
    return (
      selectedMessageRow(selection.anchorNode) ??
      selectedMessageRow(selection.focusNode)
    );
  }
  return undefined;
}

export async function writeClipboard(
  host: HostService | undefined,
  text: string,
): Promise<boolean> {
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
    // Clipboard unavailable or denied.
  }
  return false;
}

export function createComposerBridge() {
  const handles = new Map<string, ComposerHandle>();
  let lastFocusedKey: string | undefined;

  function register(handle: ComposerHandle): () => void {
    handles.set(handle.key, handle);
    // A newly mounted thread composer (e.g., inline thread sheet opening) becomes the latest candidate.
    if (handle.threadRootId) {
      lastFocusedKey = handle.key;
    }
    return () => {
      if (handles.get(handle.key) === handle) {
        handles.delete(handle.key);
      }
      if (lastFocusedKey === handle.key) {
        lastFocusedKey = undefined;
      }
    };
  }

  function markFocused(key: string): void {
    if (handles.has(key)) {
      lastFocusedKey = key;
    }
  }

  function observeFocusIn(target: EventTarget | null): void {
    if (typeof Node === "undefined" || !(target instanceof Node)) return;
    for (const handle of handles.values()) {
      const container = composerContainer(handle.getElement());
      if (container && container.contains(target)) {
        lastFocusedKey = handle.key;
        return;
      }
    }
  }

  function findHandle(target: ConversationTarget): ComposerHandle | undefined {
    const candidates = [...handles.values()].filter(
      (handle) =>
        handle.channelId === target.channelId &&
        (handle.threadRootId ?? undefined) === (target.threadId ?? undefined) &&
        (!target.scope || !handle.scope || handle.scope === target.scope),
    );
    return (
      candidates.find((h) => !h.disabled && isVisible(h.getElement())) ??
      candidates.find((h) => !h.disabled) ??
      candidates[0]
    );
  }

  /**
   * Resolves the active conversation (channel, Solo chat, DM, inline thread sheet, or side-pane thread).
   */
  function resolveActiveTarget(ctx: BuzzContext): ConversationTarget | undefined {
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const focus = ctx.reflect.get("conversationFocus")?.snapshot();

    // 1. If keyboard focus is directly inside a mounted composer container, use it immediately.
    const sortedHandles = [...handles.values()].sort(
      (a, b) => Number(Boolean(b.threadRootId)) - Number(Boolean(a.threadRootId)),
    );
    if (typeof Node !== "undefined" && activeEl instanceof Node) {
      // Check thread composers first since an inline thread sheet sits inside the main workspace.
      for (const handle of sortedHandles) {
        const container = composerContainer(handle.getElement());
        if (container && container.contains(activeEl) && isVisible(handle.getElement())) {
          return {
            scope: handle.scope,
            channelId: handle.channelId,
            ...(handle.threadRootId ? { threadId: handle.threadRootId } : {}),
          };
        }
      }
    }

    // 1b. If a message row is selected or text-highlighted, prefer the pane holding it.
    const selected = resolveSelectedMessage();
    if (selected) {
      for (const handle of sortedHandles) {
        if (!isVisible(handle.getElement())) continue;
        const pane = workspacePaneContainer(handle.getElement());
        if (pane && pane.contains(selected.element)) {
          return {
            scope: handle.scope,
            channelId: handle.channelId,
            ...(handle.threadRootId ? { threadId: handle.threadRootId } : {}),
          };
        }
      }
    }

    // 2. If a visible thread composer is mounted (e.g., an open inline thread sheet whose
    //    messages were clicked so focus left the textarea), prefer it when it matches focus or was last focused.
    const visibleThreadHandles = [...handles.values()].filter(
      (handle) => Boolean(handle.threadRootId) && isVisible(handle.getElement()),
    );
    if (visibleThreadHandles.length === 1 && (!focus || focus.pane === "main")) {
      const threadHandle = visibleThreadHandles[0]!;
      if (!focus?.threadId || focus.threadId === threadHandle.threadRootId) {
        return {
          scope: threadHandle.scope,
          channelId: threadHandle.channelId,
          threadId: threadHandle.threadRootId,
        };
      }
    }
    if (lastFocusedKey) {
      const last = handles.get(lastFocusedKey);
      if (last && last.threadRootId && isVisible(last.getElement())) {
        return {
          scope: last.scope,
          channelId: last.channelId,
          threadId: last.threadRootId,
        };
      }
    }

    // 3. Buzz 1.0.14 conversationFocus service (main pane + side-pane tabs, including threads).
    if (focus?.channelId) {
      return targetFromFocus(focus);
    }

    // 4. Last focused visible mounted composer (any channel/thread).
    if (lastFocusedKey) {
      const last = handles.get(lastFocusedKey);
      if (last && isVisible(last.getElement())) {
        return {
          scope: last.scope,
          channelId: last.channelId,
          ...(last.threadRootId ? { threadId: last.threadRootId } : {}),
        };
      }
    }

    // 5. Fallback to navigation entry or any visible mounted composer.
    const navTarget = ctx.reflect.get("navigation")?.snapshot()?.entry?.target;
    if (navTarget?.channelId) {
      return {
        channelId: navTarget.channelId,
        ...(navTarget.threadId ? { threadId: navTarget.threadId } : {}),
      };
    }

    const anyVisible = [...handles.values()].find((h) => isVisible(h.getElement()));
    if (anyVisible) {
      return {
        scope: anyVisible.scope,
        channelId: anyVisible.channelId,
        ...(anyVisible.threadRootId ? { threadId: anyVisible.threadRootId } : {}),
      };
    }

    return undefined;
  }

  async function deliverToComposer(
    target: ConversationTarget,
    text: string,
    host: HostService | undefined,
  ): Promise<DeliveryResult> {
    const handle = findHandle(target);
    if (handle && !handle.disabled) {
      const inserted = handle.insertText(text);
      if (inserted) {
        handle.focus?.();
        return {
          ok: true,
          mode: "composer",
          destination: target.threadId ? "thread" : "channel",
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
    deliverToComposer,
  };
}

function targetFromFocus(focus: FocusedConversation): ConversationTarget {
  return {
    scope: focus.scope?.communityOrigin,
    channelId: focus.channelId,
    ...(focus.threadId ? { threadId: focus.threadId } : {}),
  };
}

export type ComposerBridge = ReturnType<typeof createComposerBridge>;
