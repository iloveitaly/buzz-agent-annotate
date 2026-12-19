// Keyboard-first React UI for annotating Buzz channel/Solo/thread messages.
import type { BuzzContext, QuickViewProps } from "./buzz-types";
import type { ComposerBridge, ConversationTarget } from "./composer-bridge";
import { writeClipboard } from "./composer-bridge";
import {
  analyzeCodeFences,
  analyzeTableLines,
  renderFormattedLine,
} from "./markdown";
import {
  type SwitchableTarget,
  loadChannelThreads,
  loadConversationMessages,
  resolveReplyMentions,
  sendConsolidatedReply,
} from "./messages";
import {
  type AnnotatableMessage,
  type LineAnnotation,
  type Verdict,
  countAllAnnotations,
  findAnnotationAtLine,
  firstContentLine,
  formatDraftPayload,
  jumpSectionLine,
  nextAnnotatedLine,
  normalizeRange,
  parseMessageLines,
  removeAnnotationById,
  sliceLineRange,
  summarizeMessage,
  toggleQuickVerdict,
  upsertLineAnnotation,
} from "./model";

export type OpenRequest = Readonly<{
  target: ConversationTarget;
  /** Initial view mode; "threads" opens directly into the thread/conversation picker. */
  initialMode?: "annotate" | "threads";
  /** When opened from a specific message's menu, jump straight to that message. */
  preferredMessageId?: string;
  /** Optional fallback message if the relay read lags or omits it. */
  fallbackMessage?: AnnotatableMessage;
}>;

type ViewMode = "annotate" | "picker" | "threads" | "preview";

type InlineEditorState =
  | Readonly<{
      kind: "line";
      startLine: number;
      endLine: number;
      quote: string;
      existingId?: string;
    }>
  | Readonly<{ kind: "general" }>;

type StatusBanner = Readonly<{
  tone: "info" | "warn" | "error";
  text: string;
}>;

function relativeTime(unixSeconds: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function targetKey(target: ConversationTarget | undefined): string {
  if (!target) return "";
  return `${target.channelId}::${target.threadId ?? ""}`;
}

function switchableKey(choice: SwitchableTarget): string {
  return `${choice.channelId}::${choice.kind === "thread" ? choice.threadId : ""}`;
}

function sameTarget(
  a: ConversationTarget | undefined,
  b: SwitchableTarget,
): boolean {
  if (!a || a.channelId !== b.channelId) return false;
  if (b.kind === "thread") return a.threadId === b.threadId;
  return !a.threadId;
}

/** Prevents toolbar/inline button clicks from stealing keyboard focus away from the annotator root. */
function keepFocus(event: { preventDefault(): void }): void {
  event.preventDefault();
}

const FULLSCREEN_STORAGE_KEY = "com.iloveitaly.annotate.fullscreen";
const RAW_MARKDOWN_STORAGE_KEY = "com.iloveitaly.annotate.rawMarkdown";

function readBoolPreference(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) === "true";
  } catch {
    return false;
  }
}

function writeBoolPreference(key: string, next: boolean): void {
  try {
    globalThis.localStorage?.setItem(key, next ? "true" : "false");
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function createAnnotateQuickView(
  ctx: BuzzContext,
  bridge: ComposerBridge,
  consumeRequest: () => OpenRequest | undefined,
) {
  const React = ctx.react;
  const h = React.createElement;

  return function AnnotateQuickView({ close }: QuickViewProps) {
    const initialRequest = React.useMemo(() => consumeRequest(), []);
    const [target, setTarget] = React.useState<ConversationTarget | undefined>(
      () => initialRequest?.target ?? bridge.resolveActiveTarget(ctx),
    );
    const [loading, setLoading] = React.useState(true);
    const [loadError, setLoadError] = React.useState<string | null>(null);
    const [messages, setMessages] = React.useState<readonly AnnotatableMessage[]>([]);
    const [messageIndex, setMessageIndex] = React.useState(0);
    const [mode, setMode] = React.useState<ViewMode>(
      initialRequest?.initialMode ?? "annotate",
    );

    // Reply picker state (with `/` filter)
    const [pickerIndex, setPickerIndex] = React.useState(0);
    const [replyFilter, setReplyFilter] = React.useState("");
    const [filteringReplies, setFilteringReplies] = React.useState(false);

    // Thread / conversation switcher state (with `/` filter)
    const [threadsLoading, setThreadsLoading] = React.useState(false);
    const [threadsError, setThreadsError] = React.useState<string | null>(null);
    const [threadChoices, setThreadChoices] = React.useState<readonly SwitchableTarget[]>([]);
    const [threadIndex, setThreadIndex] = React.useState(0);
    const [threadFilter, setThreadFilter] = React.useState("");
    const [filteringThreads, setFilteringThreads] = React.useState(false);

    const [cursorLine, setCursorLine] = React.useState(0);
    const [visualAnchor, setVisualAnchor] = React.useState<number | null>(null);
    const [annotationsByMessage, setAnnotationsByMessage] = React.useState<
      Readonly<Record<string, readonly LineAnnotation[]>>
    >({});
    // Maps messageId -> targetKey so the Thread picker can display [N notes] badges across threads.
    const [messageTargetMap, setMessageTargetMap] = React.useState<
      Readonly<Record<string, string>>
    >({});
    const [generalByTarget, setGeneralByTarget] = React.useState<
      Readonly<Record<string, string>>
    >({});

    const [editor, setEditor] = React.useState<InlineEditorState | null>(null);
    const [editorText, setEditorText] = React.useState("");
    const [status, setStatus] = React.useState<StatusBanner | null>(null);
    const [confirmDiscard, setConfirmDiscard] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [fullscreen, setFullscreen] = React.useState<boolean>(() =>
      readBoolPreference(FULLSCREEN_STORAGE_KEY),
    );
    const [rawMarkdown, setRawMarkdown] = React.useState<boolean>(() =>
      readBoolPreference(RAW_MARKDOWN_STORAGE_KEY),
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

    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
    const filterInputRef = React.useRef<HTMLInputElement | null>(null);
    const replyFilterInputRef = React.useRef<HTMLInputElement | null>(null);
    const lineRefs = React.useRef<Record<number, HTMLDivElement | null>>({});
    const pendingChordRef = React.useRef<{ key: string; at: number } | null>(null);
    const initialLoadRef = React.useRef(true);

    const activeKey = targetKey(target);
    const generalComment = generalByTarget[activeKey] ?? "";
    const currentMessage = messages[messageIndex];
    const parsedLines = React.useMemo(
      () => parseMessageLines(currentMessage?.content ?? ""),
      [currentMessage?.content],
    );
    const tableLines = React.useMemo(
      () => analyzeTableLines(parsedLines),
      [parsedLines],
    );
    const codeFences = React.useMemo(
      () => analyzeCodeFences(parsedLines),
      [parsedLines],
    );
    const currentAnnotations = currentMessage
      ? (annotationsByMessage[currentMessage.id] ?? [])
      : [];

    const activeTargetNotes = React.useMemo(() => {
      let count = generalComment.trim() ? 1 : 0;
      for (const msg of messages) {
        count += (annotationsByMessage[msg.id] ?? []).length;
      }
      return count;
    }, [messages, annotationsByMessage, generalComment]);

    const notesByTargetKey = React.useMemo(() => {
      const counts: Record<string, number> = {};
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
      [messages, annotationsByMessage, generalComment],
    );

    const filteredThreadChoices = React.useMemo(() => {
      const q = threadFilter.trim().toLowerCase();
      if (!q) return threadChoices;
      return threadChoices.filter(
        (item) =>
          item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q),
      );
    }, [threadChoices, threadFilter]);

    const filteredReplyEntries = React.useMemo(() => {
      const q = replyFilter.trim().toLowerCase();
      return messages
        .map((msg, originalIndex) => ({ msg, originalIndex }))
        .filter(
          ({ msg }) =>
            !q ||
            msg.content.toLowerCase().includes(q) ||
            msg.authorName.toLowerCase().includes(q),
        );
    }, [messages, replyFilter]);

    // Load messages whenever the active target changes.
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
          let loaded = await loadConversationMessages(connection.session!, target, {
            signal: abort.signal,
          });
          if (
            isInitial &&
            initialRequest?.fallbackMessage &&
            !loaded.some((m) => m.id === initialRequest.fallbackMessage!.id)
          ) {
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
              target.threadId
                ? "No messages found in this thread."
                : "No messages found in this conversation.",
            );
          } else {
            const preferredIdx =
              isInitial && initialRequest?.preferredMessageId
                ? loaded.findIndex((m) => m.id === initialRequest.preferredMessageId)
                : -1;
            const startIdx = preferredIdx >= 0 ? preferredIdx : 0;
            setMessageIndex(startIdx);
            setPickerIndex(startIdx);
            setVisualAnchor(null);
            setCursorLine(firstContentLine(parseMessageLines(loaded[startIdx]!.content)));
          }
        } catch (err) {
          if (abort.signal.aborted) return;
          setLoadError(
            err instanceof Error ? err.message : "Could not load messages.",
          );
        } finally {
          if (!abort.signal.aborted) setLoading(false);
        }
      })();

      return () => abort.abort();
    }, [activeKey]);

    // Load threads in the active channel whenever entering "threads" mode.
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
            connection.session!,
            target.channelId,
            { signal: abort.signal },
          );
          if (abort.signal.aborted) return;
          setThreadChoices(items);
          const currentIdx = items.findIndex((item) => sameTarget(target, item));
          setThreadIndex(currentIdx >= 0 ? currentIdx : 0);
        } catch (err) {
          if (abort.signal.aborted) return;
          setThreadsError(
            err instanceof Error ? err.message : "Could not load threads.",
          );
        } finally {
          if (!abort.signal.aborted) setThreadsLoading(false);
        }
      })();
      return () => abort.abort();
    }, [mode, target?.channelId]);

    // Keep list indices in bounds when filtering.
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

    // Keep the active line visible while navigating with keyboard.
    React.useEffect(() => {
      if (mode !== "annotate") return;
      const el = lineRefs.current[cursorLine];
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest" });
      }
    }, [cursorLine, mode, messageIndex]);

    // Manage keyboard focus cleanly across editor, filter inputs, and root.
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

    const activeRange = (): readonly [number, number] =>
      visualAnchor !== null
        ? normalizeRange(visualAnchor, cursorLine)
        : [cursorLine, cursorLine];

    const selectMessage = (index: number) => {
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

    const switchToTarget = (choice: SwitchableTarget) => {
      const nextTarget: ConversationTarget = {
        ...(target?.scope ? { scope: target.scope } : {}),
        channelId: choice.channelId,
        ...(choice.kind === "thread" ? { threadId: choice.threadId } : {}),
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

    const applyVerdict = (verdict: Verdict, rangeOverride?: readonly [number, number]) => {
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
          verdict,
        ),
      }));
      setVisualAnchor(null);
      setEditor(null);
      setConfirmDiscard(false);
      setStatus(null);
    };

    const openLineEditor = (lineOverride?: number) => {
      if (!currentMessage) return;
      const [from, to] =
        lineOverride !== undefined ? [lineOverride, lineOverride] : activeRange();
      const quote = sliceLineRange(parsedLines, from, to);
      if (!quote) {
        setStatus({ tone: "warn", text: "Move to a non-empty line to annotate." });
        return;
      }
      const existing =
        from === to
          ? findAnnotationAtLine(currentAnnotations, from)
          : currentAnnotations.find((a) => a.startLine === from && a.endLine === to);
      setEditor({
        kind: "line",
        startLine: existing ? existing.startLine : from,
        endLine: existing ? existing.endLine : to,
        quote: existing ? existing.quote : quote,
        ...(existing ? { existingId: existing.id } : {}),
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

    const saveEditor = (overrideVerdict?: Verdict) => {
      if (!editor) return;
      if (editor.kind === "general") {
        const nextText = editorText.trim();
        setGeneralByTarget((prev) => ({ ...prev, [activeKey]: nextText }));
        setEditor(null);
        setStatus(null);
        return;
      }
      if (!currentMessage) return;
      const nextComment = overrideVerdict
        ? overrideVerdict === "yes"
          ? "Yes"
          : "No"
        : editorText.trim();
      if (!nextComment) {
        if (editor.existingId) {
          setAnnotationsByMessage((prev) => ({
            ...prev,
            [currentMessage.id]: removeAnnotationById(
              prev[currentMessage.id] ?? [],
              editor.existingId!,
            ),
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
          ...(overrideVerdict ? { verdict: overrideVerdict } : {}),
          ...(editor.existingId ? { existingId: editor.existingId } : {}),
        }),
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
          existing.id,
        ),
      }));
      setStatus(null);
    };

    const noteLabel = (count: number) =>
      `${count} ${count === 1 ? "annotation" : "annotations"}`;

    const showToast = (options: Readonly<{
      message: string;
      tone?: "info" | "success" | "error";
    }>) => {
      try {
        ctx.reflect.get("ui")?.toast?.(options);
      } catch {
        // Ignore toast errors on older or custom hosts.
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
          ctx.reflect.get("host"),
        );
        if (result.ok && result.mode === "composer") {
          showToast({
            message: `Inserted ${noteLabel(activeTargetNotes)} into ${result.destination === "thread" ? "thread" : "channel"} composer.`,
            tone: "success",
          });
          close();
          return;
        }
        if (result.ok && result.mode === "clipboard") {
          const message =
            "That thread's composer isn't open — copied annotations to clipboard (or press ⌘↵ to send directly to it).";
          setStatus({ tone: "info", text: message });
          showToast({
            message: `Copied ${noteLabel(activeTargetNotes)} to clipboard (thread composer not open).`,
            tone: "info",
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
      setStatus({ tone: "info", text: "Sending annotated reply…" });
      try {
        const handle = bridge.findHandle(target);
        const mentions = resolveReplyMentions(
          currentMessage,
          handle,
          connection.session.viewer,
        );
        await sendConsolidatedReply(connection.session, target, payload, mentions);
        showToast({
          message: `Sent ${noteLabel(activeTargetNotes)} to ${target.threadId ? "thread" : "channel"}.`,
          tone: "success",
        });
        close();
      } catch (err) {
        setStatus({
          tone: "error",
          text: err instanceof Error ? err.message : "Failed to send reply.",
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
          text: `Discard ${totalUnsavedNotes} unsaved ${totalUnsavedNotes === 1 ? "note" : "notes"}? Press Esc/q again to discard, ⇧↵ to insert, or ⌘↵ to send.`,
        });
        return;
      }
      close();
    };

    // Capture-phase keyboard handler so internal Escape/navigation never leaks to Buzz's outer Dialog.
    const latestKeysRef = React.useRef<(event: KeyboardEvent) => void>(() => {});
    latestKeysRef.current = (event: KeyboardEvent) => {
      if (busy) return;
      const key = event.key;
      const mod = event.metaKey || event.ctrlKey;

      // 1. Inside inline line-comment or general-comment editor.
      if (editor) {
        if (key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setEditor(null);
          return;
        }
        if (event.ctrlKey && !event.metaKey && !event.altKey) {
          if (
            (key.toLowerCase() === "y" || event.code === "KeyY") &&
            editor.kind === "line"
          ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            saveEditor("yes");
            return;
          }
          if (
            (key.toLowerCase() === "n" || event.code === "KeyN") &&
            editor.kind === "line"
          ) {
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

      // 2a. Inside thread filter input.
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
          setThreadIndex((i) =>
            Math.min(Math.max(0, filteredThreadChoices.length - 1), i + 1),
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

      // 2b. Inside reply filter input.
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
          setPickerIndex((i) =>
            Math.min(Math.max(0, filteredReplyEntries.length - 1), i + 1),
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

      // 3. Global delivery chords (work in annotate, preview, and picker modes).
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

      // 4. Thread / conversation picker mode keys.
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
          setThreadIndex((i) =>
            Math.min(Math.max(0, filteredThreadChoices.length - 1), i + 1),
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

      // 5. Preview mode keys.
      if (mode === "preview") {
        if (key === "Escape" || key === "p" || key === "q") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setMode("annotate");
          return;
        }
        if (
          (key === "y" && !mod && !event.shiftKey) ||
          (key === "C" && event.shiftKey && !mod)
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          void handleCopy();
        }
        return;
      }

      // 6. Reply picker mode keys.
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
          setPickerIndex((i) =>
            Math.min(Math.max(0, filteredReplyEntries.length - 1), i + 1),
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

      // 7. Annotate mode keys.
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

      // Two-key chords: gg, ]], [[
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
        setVisualAnchor((anchor) => (anchor === null ? cursorLine : null));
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
          key === "N" ? -1 : 1,
        );
        if (next !== undefined) setCursorLine(next);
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
          event.shiftKey ? -1 : 1,
        );
        if (next !== undefined) setCursorLine(next);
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
      const listener = (event: KeyboardEvent) => latestKeysRef.current(event);
      window.addEventListener("keydown", listener, { capture: true });
      return () => window.removeEventListener("keydown", listener, { capture: true });
    }, []);

    const [selFrom, selTo] =
      visualAnchor !== null ? normalizeRange(visualAnchor, cursorLine) : [-1, -1];

    const notesEndingAt = React.useMemo(() => {
      const map = new Map<number, LineAnnotation[]>();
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
        "data-raw": rawMarkdown ? "true" : "false",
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
            mode === "threads"
              ? "Switch thread or conversation"
              : mode === "picker"
                ? "Pick a reply to annotate"
                : currentMessage
                  ? `${currentMessage.authorName} · ${relativeTime(currentMessage.createdAt)}`
                  : "Annotate message",
          ),
          mode !== "threads" ? h("span", { className: "ba-pill" }, scopeLabel) : null,
          mode !== "threads" && messages.length > 1
            ? h("span", { className: "ba-pill" }, `${messageIndex + 1} / ${messages.length}`)
            : null,
          activeTargetNotes > 0
            ? h(
                "span",
                { className: "ba-pill ba-pill-accent" },
                `${activeTargetNotes} ${activeTargetNotes === 1 ? "note" : "notes"}`,
              )
            : null,
          visualAnchor !== null && mode === "annotate"
            ? h(
                "span",
                { className: "ba-pill ba-pill-visual" },
                `SELECT L${selFrom + 1}–L${selTo + 1}`,
              )
            : null,
        ),
        h(
          "div",
          { className: "ba-header-actions" },
          mode === "annotate"
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn",
                  title: rawMarkdown
                    ? "Show formatted Markdown (m)"
                    : "Show raw Markdown source (m)",
                  "aria-pressed": rawMarkdown ? "true" : "false",
                  onMouseDown: keepFocus,
                  onClick: toggleRawMarkdown,
                },
                rawMarkdown ? "Formatted " : "Raw ",
                h("span", { className: "ba-kbd" }, "m"),
              )
            : null,
          h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              title: fullscreen ? "Exit fullscreen (f)" : "Expand to fullscreen (f)",
              "aria-pressed": fullscreen ? "true" : "false",
              onMouseDown: keepFocus,
              onClick: toggleFullscreen,
            },
            fullscreen ? "Compact " : "Full ",
            h("span", { className: "ba-kbd" }, "f"),
          ),
          h(
            "button",
            {
              type: "button",
              className: "ba-btn",
              onMouseDown: keepFocus,
              onClick: () =>
                mode === "threads" ? setMode("annotate") : openThreadPicker(),
            },
            mode === "threads" ? "Back " : "Threads ",
            h("span", { className: "ba-kbd" }, "t"),
          ),
          mode !== "threads" && messages.length > 1
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn",
                  onMouseDown: keepFocus,
                  onClick: () =>
                    mode === "picker" ? setMode("annotate") : openReplyPicker(),
                },
                mode === "picker" ? "Back " : "Replies ",
                h("span", { className: "ba-kbd" }, "r"),
              )
            : null,
          mode !== "threads"
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn",
                  onMouseDown: keepFocus,
                  onClick: () => openGeneralEditor(),
                },
                generalComment ? "Edit general " : "General ",
                h("span", { className: "ba-kbd" }, "c"),
              )
            : null,
          mode !== "threads"
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn",
                  disabled: !payload,
                  onMouseDown: keepFocus,
                  onClick: () =>
                    setMode((m) => (m === "preview" ? "annotate" : "preview")),
                },
                mode === "preview" ? "Back " : "Preview ",
                h("span", { className: "ba-kbd" }, "p"),
              )
            : null,
          mode !== "threads"
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn",
                  disabled: !payload || busy,
                  onMouseDown: keepFocus,
                  onClick: () => void handleInsert(),
                },
                "Insert ",
                h("span", { className: "ba-kbd" }, "⇧↵"),
              )
            : null,
          mode !== "threads"
            ? h(
                "button",
                {
                  type: "button",
                  className: "ba-btn ba-btn-primary",
                  disabled: !payload || busy,
                  onMouseDown: keepFocus,
                  onClick: () => void handleSend(),
                },
                "Send ",
                h("span", { className: "ba-kbd" }, "⌘↵"),
              )
            : null,
        ),
      ),

      // Filter bar in thread picker mode
      mode === "threads"
        ? h(
            "div",
            { className: "ba-filter-bar" },
            h("input", {
              ref: filterInputRef,
              type: "text",
              className: "ba-filter-input",
              value: threadFilter,
              placeholder: "Press / to filter threads & conversations… (j/k move, Enter open, Esc back)",
              onFocus: () => setFilteringThreads(true),
              onBlur: () => setFilteringThreads(false),
              onChange: (e: { target: { value: string } }) =>
                setThreadFilter(e.target.value),
            }),
          )
        : null,

      // Filter bar in reply picker mode
      mode === "picker"
        ? h(
            "div",
            { className: "ba-filter-bar" },
            h("input", {
              ref: replyFilterInputRef,
              type: "text",
              className: "ba-filter-input",
              value: replyFilter,
              placeholder: "Press / to filter replies… (j/k move, Enter open, Esc back)",
              onFocus: () => setFilteringReplies(true),
              onBlur: () => setFilteringReplies(false),
              onChange: (e: { target: { value: string } }) =>
                setReplyFilter(e.target.value),
            }),
          )
        : null,

      // Main scrollable area
      h(
        "div",
        { className: "ba-body" },
        mode === "threads"
          ? threadsLoading
            ? h("div", { className: "ba-empty" }, "Loading threads in this channel…")
            : threadsError
              ? h("div", { className: "ba-empty" }, threadsError)
              : !filteredThreadChoices.length
                ? h("div", { className: "ba-empty" }, "No matching threads or conversations.")
                : filteredThreadChoices.map((choice, idx) => {
                    const isCurrent = sameTarget(target, choice);
                    const savedCount = notesByTargetKey[switchableKey(choice)] ?? 0;
                    const badgeText =
                      choice.kind === "thread"
                        ? `Thread · ${choice.replyCount} ${choice.replyCount === 1 ? "reply" : "replies"}`
                        : choice.kind === "channel-timeline"
                          ? "Main timeline"
                          : choice.detail;
                    return h(
                      "div",
                      {
                        key: `${choice.kind}:${choice.channelId}:${choice.kind === "thread" ? choice.threadId : ""}`,
                        className: "ba-picker-row",
                        "data-active": idx === threadIndex ? "true" : "false",
                        onClick: () => switchToTarget(choice),
                      },
                      h(
                        "div",
                        { className: "ba-picker-main" },
                        h(
                          "div",
                          { className: "ba-picker-meta" },
                          h("span", { className: "ba-pill" }, badgeText),
                          choice.lastActivityAt
                            ? h("span", null, relativeTime(choice.lastActivityAt))
                            : null,
                          isCurrent
                            ? h("span", { className: "ba-pill ba-pill-accent" }, "Current")
                            : null,
                        ),
                        h("div", { className: "ba-picker-preview" }, choice.label),
                        choice.kind === "thread"
                          ? h("div", { className: "ba-picker-detail" }, choice.detail)
                          : null,
                      ),
                      savedCount > 0
                        ? h(
                            "span",
                            { className: "ba-pill ba-pill-accent" },
                            `${savedCount} ${savedCount === 1 ? "note" : "notes"}`,
                          )
                        : null,
                    );
                  })
          : loading
            ? h("div", { className: "ba-empty" }, "Loading latest message…")
            : loadError
              ? h("div", { className: "ba-empty" }, loadError)
              : mode === "preview"
                ? h(
                    "pre",
                    { className: "ba-preview-pre" },
                    payload || "(No annotations yet — press p or Esc to return.)",
                  )
                : mode === "picker"
                  ? !filteredReplyEntries.length
                    ? h("div", { className: "ba-empty" }, "No matching replies.")
                    : filteredReplyEntries.map(({ msg, originalIndex }, idx) => {
                        const count = (annotationsByMessage[msg.id] ?? []).length;
                        return h(
                          "div",
                          {
                            key: msg.id,
                            className: "ba-picker-row",
                            "data-active": idx === pickerIndex ? "true" : "false",
                            onClick: () => selectMessage(originalIndex),
                          },
                          h(
                            "div",
                            { className: "ba-picker-main" },
                            h(
                              "div",
                              { className: "ba-picker-meta" },
                              h("strong", null, `#${originalIndex + 1} ${msg.authorName}`),
                              h("span", null, relativeTime(msg.createdAt)),
                              msg.isAgent ? h("span", { className: "ba-pill" }, "Agent") : null,
                            ),
                            h("div", { className: "ba-picker-preview" }, summarizeMessage(msg.content)),
                          ),
                          count > 0
                            ? h(
                                "span",
                                { className: "ba-pill ba-pill-accent" },
                                `${count} ${count === 1 ? "note" : "notes"}`,
                              )
                            : null,
                        );
                      })
                  : parsedLines.map((line) => {
                      const isActive = line.index === cursorLine;
                      const isSelected =
                        visualAnchor !== null &&
                        line.index >= selFrom &&
                        line.index <= selTo;
                      const covering = findAnnotationAtLine(
                        currentAnnotations,
                        line.index,
                      );
                      const verdictTone = covering
                        ? (covering.verdict ?? "comment")
                        : undefined;
                      const endingNotes = notesEndingAt.get(line.index) ?? [];
                      const tableInfo = rawMarkdown ? undefined : tableLines.get(line.index);
                      const fenceInfo = rawMarkdown ? undefined : codeFences.get(line.index);

                      return h(
                        "div",
                        {
                          key: line.index,
                          ref: (el: HTMLDivElement | null) => {
                            lineRefs.current[line.index] = el;
                          },
                          className: "ba-line-wrap",
                          "data-active": isActive ? "true" : "false",
                          "data-selected": isSelected ? "true" : "false",
                          ...(tableInfo ? { "data-table-role": tableInfo.role } : {}),
                          ...(verdictTone ? { "data-verdict": verdictTone } : {}),
                        },
                        h(
                          "div",
                          {
                            className: "ba-line-row",
                            onClick: () => {
                              setCursorLine(line.index);
                              if (visualAnchor !== null) setVisualAnchor(null);
                            },
                            onDoubleClick: () => openLineEditor(line.index),
                          },
                          h("span", { className: "ba-line-num" }, String(line.index + 1)),
                          h(
                            "span",
                            {
                              className: "ba-line-text",
                              "data-kind": line.kind,
                            },
                            rawMarkdown
                              ? line.raw || " "
                              : renderFormattedLine(h, line, {
                                  ...(tableInfo ? { table: tableInfo } : {}),
                                  ...(fenceInfo ? { fence: fenceInfo } : {}),
                                }),
                          ),
                          isActive && !editor && line.kind !== "blank"
                            ? h(
                                "span",
                                {
                                  style: {
                                    display: "inline-flex",
                                    gap: "4px",
                                    flexShrink: 0,
                                  },
                                },
                                h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "ba-btn ba-btn-yes",
                                    title: "Mark Yes (Ctrl+Y)",
                                    onMouseDown: keepFocus,
                                    onClick: (e: MouseEvent) => {
                                      e.stopPropagation();
                                      applyVerdict("yes", [line.index, line.index]);
                                    },
                                  },
                                  "Yes",
                                ),
                                h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "ba-btn ba-btn-no",
                                    title: "Mark No (Ctrl+N)",
                                    onMouseDown: keepFocus,
                                    onClick: (e: MouseEvent) => {
                                      e.stopPropagation();
                                      applyVerdict("no", [line.index, line.index]);
                                    },
                                  },
                                  "No",
                                ),
                                h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "ba-btn",
                                    title: "Add comment (Enter)",
                                    onMouseDown: keepFocus,
                                    onClick: (e: MouseEvent) => {
                                      e.stopPropagation();
                                      openLineEditor(line.index);
                                    },
                                  },
                                  "Note",
                                ),
                              )
                            : null,
                        ),
                        ...endingNotes.map((note) =>
                          h(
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
                                  existingId: note.id,
                                });
                                setEditorText(note.comment);
                              },
                            },
                            h(
                              "span",
                              null,
                              h(
                                "span",
                                { className: "ba-note-label" },
                                note.startLine === note.endLine
                                  ? `L${note.startLine + 1}`
                                  : `L${note.startLine + 1}–L${note.endLine + 1}`,
                              ),
                              note.comment,
                            ),
                            h(
                              "button",
                              {
                                type: "button",
                                className: "ba-note-remove",
                                "aria-label": "Remove annotation",
                                title: "Remove annotation (d)",
                                onMouseDown: keepFocus,
                                onClick: (e: MouseEvent) => {
                                  e.stopPropagation();
                                  if (!currentMessage) return;
                                  setAnnotationsByMessage((prev) => ({
                                    ...prev,
                                    [currentMessage.id]: removeAnnotationById(
                                      prev[currentMessage.id] ?? [],
                                      note.id,
                                    ),
                                  }));
                                },
                              },
                              "×",
                            ),
                          ),
                        ),
                      );
                    }),
      ),

      // General comment summary bar (when set and editor closed)
      mode !== "threads" && generalComment && !editor
        ? h(
            "div",
            {
              className: "ba-general-bar",
              onClick: () => openGeneralEditor(),
              title: "Click or press c to edit general comment",
            },
            h(
              "span",
              { className: "ba-general-text" },
              h("strong", null, "General comment: "),
              generalComment,
            ),
            h(
              "button",
              {
                type: "button",
                className: "ba-note-remove",
                "aria-label": "Clear general comment",
                onMouseDown: keepFocus,
                onClick: (e: MouseEvent) => {
                  e.stopPropagation();
                  setGeneralByTarget((prev) => ({ ...prev, [activeKey]: "" }));
                },
              },
              "×",
            ),
          )
        : null,

      // Inline line-comment or general-comment editor drawer
      editor
        ? h(
            "div",
            { className: "ba-editor-drawer" },
            editor.kind === "line"
              ? h("blockquote", { className: "ba-editor-quote" }, editor.quote)
              : h("strong", null, "General comment (appended to line annotations)"),
            h("textarea", {
              ref: textareaRef,
              className: "ba-textarea",
              value: editorText,
              placeholder:
                editor.kind === "line"
                  ? "Write feedback for this line… (Enter to save, Shift+Enter for newline, Ctrl+Y/N for Yes/No)"
                  : "Write overall feedback to append alongside your line annotations…",
              onChange: (e: { target: { value: string } }) =>
                setEditorText(e.target.value),
            }),
            h(
              "div",
              { className: "ba-editor-bar" },
              h(
                "span",
                { className: "ba-editor-hint" },
                editor.kind === "line"
                  ? "Enter save · Shift+Enter newline · Ctrl+Y Yes · Ctrl+N No · Esc cancel"
                  : "Enter save · Shift+Enter newline · Empty clears · Esc cancel",
              ),
              h(
                "div",
                { style: { display: "flex", gap: "6px" } },
                editor.kind === "line"
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "ba-btn ba-btn-yes",
                        onMouseDown: keepFocus,
                        onClick: () => saveEditor("yes"),
                      },
                      "Yes",
                    )
                  : null,
                editor.kind === "line"
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "ba-btn ba-btn-no",
                        onMouseDown: keepFocus,
                        onClick: () => saveEditor("no"),
                      },
                      "No",
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-btn",
                    onMouseDown: keepFocus,
                    onClick: () => setEditor(null),
                  },
                  "Cancel",
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "ba-btn ba-btn-primary",
                    onMouseDown: keepFocus,
                    onClick: () => saveEditor(),
                  },
                  "Save",
                ),
              ),
            ),
          )
        : null,

      // Status / warning banner
      status
        ? h(
            "div",
            {
              className: "ba-status",
              "data-tone": status.tone,
              role: status.tone === "error" ? "alert" : "status",
            },
            h("span", null, status.text),
          )
        : null,

      // Footer key legend
      h(
        "footer",
        { className: "ba-footer" },
        mode === "threads" || mode === "picker"
          ? [
              h("span", { key: "jk" }, h("span", { className: "ba-kbd" }, "j/k"), " move"),
              h("span", { key: "filter" }, h("span", { className: "ba-kbd" }, "/"), " filter"),
              h(
                "span",
                { key: "open" },
                h("span", { className: "ba-kbd" }, "↵"),
                mode === "threads" ? " open thread" : " open reply",
              ),
              h("span", { key: "back" }, h("span", { className: "ba-kbd" }, "Esc"), " back"),
              h("span", { key: "full" }, h("span", { className: "ba-kbd" }, "f"), fullscreen ? " compact" : " full"),
            ]
          : [
              h("span", { key: "jk" }, h("span", { className: "ba-kbd" }, "j/k"), " move"),
              h("span", { key: "sec" }, h("span", { className: "ba-kbd" }, "[[/]]"), " items"),
              h("span", { key: "v" }, h("span", { className: "ba-kbd" }, "v"), " range"),
              h("span", { key: "yn" }, h("span", { className: "ba-kbd" }, "^Y"), "/", h("span", { className: "ba-kbd" }, "^N"), " Yes/No"),
              h("span", { key: "ent" }, h("span", { className: "ba-kbd" }, "↵"), " comment"),
              h("span", { key: "c" }, h("span", { className: "ba-kbd" }, "c"), " general"),
              h("span", { key: "d" }, h("span", { className: "ba-kbd" }, "d"), " remove"),
              h("span", { key: "nn" }, h("span", { className: "ba-kbd" }, "n/N"), " notes"),
              h("span", { key: "y" }, h("span", { className: "ba-kbd" }, "y"), " copy"),
              h("span", { key: "t" }, h("span", { className: "ba-kbd" }, "t"), " threads"),
              h("span", { key: "r" }, h("span", { className: "ba-kbd" }, "r"), " replies"),
              h("span", { key: "md" }, h("span", { className: "ba-kbd" }, "m"), rawMarkdown ? " formatted" : " raw"),
              h("span", { key: "full" }, h("span", { className: "ba-kbd" }, "f"), fullscreen ? " compact" : " full"),
              h("span", { key: "ins" }, h("span", { className: "ba-kbd" }, "⇧↵"), " insert"),
              h("span", { key: "snd" }, h("span", { className: "ba-kbd" }, "⌘↵"), " send"),
            ],
      ),
    );
  };
}
