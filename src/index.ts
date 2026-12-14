// Buzz plugin entry point: keyboard-first line-by-line annotation for channels, Solo chats, and threads.
import type { BuzzContext, ComposerToolProps } from "./buzz-types";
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

  // On macOS, Control+Shift+R / Control+Shift+T are completely unbound in Buzz
  // (Reload+restart is Cmd+Shift+R and Activity Threads is Cmd+Shift+T).
  // Elsewhere Control is Mod, so fall back to Ctrl+Shift+D / Ctrl+Shift+Alt+D.
  const isApple = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");

  // Register native Buzz shortcuts (fully visible and rebindable in Settings -> Shortcuts).
  ctx.shortcuts.register({
    id: "annotate-latest",
    title: "Annotate latest message",
    binding: isApple
      ? { key: "r", ctrl: true, shift: true }
      : { key: "d", mod: true, shift: true },
    order: 60,
    allowInEditable: true,
    run: () => openAnnotator(),
  });

  ctx.shortcuts.register({
    id: "annotate-pick-thread",
    title: "Annotate another thread",
    binding: isApple
      ? { key: "t", ctrl: true, shift: true }
      : { key: "d", mod: true, shift: true, alt: true },
    order: 61,
    allowInEditable: true,
    run: () => openAnnotator({ initialMode: "threads" }),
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
        "aria-hidden": "true",
      },
      h("path", { d: "M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" }),
      h("path", { d: "M13.5 6.5l4 4" }),
    );
  }

  // Add one-click hover-toolbar button (and right-click context menu entry) on every message.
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

  // Buzz 1.0.17+: show a compact "Annotate" capsule chip inline beside thread reply summaries.
  if (
    ctx.conversation.summaryAccessories === true &&
    typeof ctx.conversation.registerAccessory === "function"
  ) {
    ctx.conversation.registerAccessory({
      id: "annotate-thread-summary",
      title: "Annotate thread",
      placement: "summary",
      order: 60,
      component: function AnnotateSummaryChip({ scope, channelId, message }) {
        if (!message || message.threadRootId) return null;
        const onClick = (event: MouseEvent) => {
          event.stopPropagation();
          openAnnotator({
            target: {
              ...(scope ? { scope } : {}),
              channelId: message.channelId || channelId,
              threadId: message.id,
            },
          });
        };
        const uiButton = ctx.reflect.get("ui")?.Button;
        if (uiButton) {
          return h(
            uiButton,
            {
              size: "xs",
              variant: "outline-subtle",
              shape: "capsule",
              title: "Annotate latest reply in this thread",
              onClick,
            },
            "Annotate",
          );
        }
        return h(
          "button",
          {
            type: "button",
            className: "ba-btn",
            title: "Annotate latest reply in this thread",
            onClick,
          },
          "Annotate",
        );
      },
    });
  }
}
