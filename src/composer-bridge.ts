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
    if (typeof Node !== "undefined" && activeEl instanceof Node) {
      // Check thread composers first since an inline thread sheet sits inside the main workspace.
      const sorted = [...handles.values()].sort(
        (a, b) => Number(Boolean(b.threadRootId)) - Number(Boolean(a.threadRootId)),
      );
      for (const handle of sorted) {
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
