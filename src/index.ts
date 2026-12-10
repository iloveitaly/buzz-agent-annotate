// Buzz plugin entry point: keyboard-first line-by-line annotation for channels, Solo chats, and threads.
import type { BuzzContext, ComposerToolProps } from "./buzz-types";
import { createChordController } from "./chord";
import { createComposerBridge } from "./composer-bridge";
import { ANNOTATE_STYLES } from "./styles";
import { createAnnotateQuickView, type OpenRequest } from "./ui";

const QUICK_VIEW_ID = "annotate-message";

export const inject = ["react", "relay", "conversation", "shortcuts", "pages"] as const;

export function apply(ctx: BuzzContext): void {
  const React = ctx.react;
  const h = React.createElement;
  const bridge = createComposerBridge();
  let pendingRequest: OpenRequest | undefined;

  // Inject scoped stylesheet and clean it up when plugin disables or reloads.
  ctx.effect(() => {
    const doc = globalThis.document;
    if (!doc?.head) return;
    const style = doc.createElement("style");
    style.dataset.plugin = "com.iloveitaly.annotate";
    style.textContent = ANNOTATE_STYLES;
    doc.head.append(style);
    return () => style.remove();
  });

  // Track which composer container last took focus so inline thread sheets and side tabs resolve accurately.
  ctx.effect(() => {
    const doc = globalThis.document;
    if (!doc) return;
    const onFocusIn = (event: FocusEvent) => bridge.observeFocusIn(event.target);
    doc.addEventListener("focusin", onFocusIn, true);
    return () => doc.removeEventListener("focusin", onFocusIn, true);
  });

  // Silent composer tool bridge: registers every live channel/Solo/thread composer handle.
  ctx.conversation.registerTool({
    id: "composer-bridge",
    title: "Annotate composer bridge",
    order: 999,
    component: function ComposerBridgeMarker(props: ComposerToolProps) {
      const markerRef = React.useRef<HTMLSpanElement | null>(null);
      const propsRef = React.useRef(props);
      propsRef.current = props;

      const handleKey = bridge.keyFor(props.scope, props.channelId, props.threadRootId);

      React.useEffect(() => {
        const unregister = bridge.register({
          key: handleKey,
          scope: propsRef.current.scope,
          channelId: propsRef.current.channelId,
          ...(propsRef.current.threadRootId
            ? { threadRootId: propsRef.current.threadRootId }
            : {}),
          get disabled() {
            return propsRef.current.disabled;
          },
          get recipients() {
            return propsRef.current.recipients;
          },
          get audienceRecipients() {
            return propsRef.current.audience?.recipients ?? [];
          },
          insertText: (text: string) => propsRef.current.insertText(text),
          focus: () => propsRef.current.focus?.(),
          getElement: () => markerRef.current,
        });
        return unregister;
      }, [handleKey]);

      return h("span", {
        ref: markerRef,
        "data-iloveitaly-annotate": "composer-marker",
        style: { display: "none" },
      });
    },
  });

  const openAnnotator = (request?: Partial<OpenRequest>) => {
    if (typeof ctx.pages.openQuickView !== "function") return;
    const resolvedTarget = request?.target ?? bridge.resolveActiveTarget(ctx);
    pendingRequest = resolvedTarget
      ? {
          target: resolvedTarget,
          ...(request?.initialMode ? { initialMode: request.initialMode } : {}),
          ...(request?.preferredMessageId
            ? { preferredMessageId: request.preferredMessageId }
            : {}),
          ...(request?.fallbackMessage
            ? { fallbackMessage: request.fallbackMessage }
            : {}),
        }
      : undefined;
    ctx.pages.openQuickView(QUICK_VIEW_ID);
  };

  // Register Buzz 1.0.14 QuickView dialog for the keyboard-first annotator.
  if (typeof ctx.pages.registerQuickView === "function") {
    ctx.pages.registerQuickView({
      id: QUICK_VIEW_ID,
      title: "Annotate message",
      component: createAnnotateQuickView(ctx, bridge, () => {
        const current = pendingRequest;
        pendingRequest = undefined;
        return current;
      }),
    });
  }

  // On macOS, Control+R is completely unbound in Buzz (Reload Buzz is Cmd+R).
  // Elsewhere Control is Mod (Ctrl+R reloads Buzz), so fall back to Ctrl+Shift+D / Ctrl+Shift+T.
  const isApple = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");

  // Register global keyboard shortcuts (rebindable anytime in Settings -> Shortcuts).
  ctx.shortcuts.register({
    id: "annotate-latest",
    title: "Annotate latest message",
    binding: isApple
      ? { key: "r", ctrl: true }
      : { key: "d", mod: true, shift: true },
    order: 60,
    allowInEditable: true,
    run: () => openAnnotator(),
  });

  ctx.shortcuts.register({
    id: "annotate-pick-thread",
    title: "Annotate another thread",
    binding: isApple
      ? { key: "r", ctrl: true, shift: true }
      : { key: "d", mod: true, shift: true, alt: true },
    order: 61,
    allowInEditable: true,
    run: () => openAnnotator({ initialMode: "threads" }),
  });

  // Multi-chord sequence: Ctrl+H -> r (latest message) or Ctrl+H -> t / Shift+R (pick thread).
  ctx.effect(() => {
    const win = globalThis.window;
    const doc = globalThis.document;
    if (!win || !doc?.body) return;

    let pill: HTMLDivElement | null = null;
    const updatePill = (armed: boolean) => {
      if (armed) {
        if (!pill) {
          pill = doc.createElement("div");
          pill.className = "ba-chord-pill";
          pill.textContent = "^H → r annotate · t threads · Esc cancel";
          doc.body.append(pill);
        }
      } else if (pill) {
        pill.remove();
        pill = null;
      }
    };

    const controller = createChordController({
      isSuppressed: () => Boolean(doc.querySelector('[data-iloveitaly-annotate="root"]')),
      onArmChange: updatePill,
      onTrigger: (action) =>
        openAnnotator(action === "threads" ? { initialMode: "threads" } : undefined),
    });

    const onKeyDown = (event: KeyboardEvent) => {
      controller.handleKeyDown(event);
    };
    win.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      win.removeEventListener("keydown", onKeyDown, { capture: true });
      controller.dispose();
      updatePill(false);
    };
  });

  // Also add "Annotate message" to every message's ⋯ menu (works in channels, Solo chats, and threads).
  ctx.conversation.registerMessageAction?.({
    id: "annotate-message-action",
    title: "Annotate message",
    group: "primary",
    order: 55,
    matches: (message) => Boolean((message.sourceContent ?? message.content)?.trim()),
    component: function AnnotateMessageActionTrigger({ message, session, close }) {
      React.useEffect(() => {
        const activeTarget = bridge.resolveActiveTarget(ctx);
        const effectiveThread =
          message.threadRootId ??
          (activeTarget?.channelId === message.channelId ? activeTarget.threadId : undefined);
        const profile = session.profiles?.snapshot()?.get(message.authorId);
        const authorName =
          profile?.displayName?.trim() ||
          profile?.name?.trim() ||
          `${message.authorId.slice(0, 8)}…`;
        close();
        openAnnotator({
          target: {
            channelId: message.channelId,
            ...(effectiveThread ? { threadId: effectiveThread } : {}),
          },
          preferredMessageId: message.id,
          fallbackMessage: {
            id: message.id,
            channelId: message.channelId,
            ...(effectiveThread ? { threadRootId: effectiveThread } : {}),
            authorId: message.authorId,
            authorName,
            isAgent: Boolean(profile?.isAgent),
            createdAt: message.createdAt,
            content: (message.sourceContent ?? message.content).trim(),
          },
        });
      }, [message.id]);
      return null;
    },
  });
}
