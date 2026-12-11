// Pure in-memory annotation model, line parser, and Markdown formatter.

export type Verdict = "yes" | "no";

export type LineAnnotation = Readonly<{
  id: string;
  /** Inclusive 0-based start line index in the message. */
  startLine: number;
  /** Inclusive 0-based end line index in the message. */
  endLine: number;
  quote: string;
  comment: string;
  verdict?: Verdict;
}>;

export type ParsedLine = Readonly<{
  index: number;
  raw: string;
  kind: "heading" | "list" | "code-fence" | "code" | "quote" | "blank" | "text";
  headingLevel?: number;
  /** True when `]]` / `[[` should stop on this line. */
  jumpStop: boolean;
}>;

export type AnnotatableMessage = Readonly<{
  id: string;
  channelId: string;
  threadRootId?: string;
  authorId: string;
  authorName: string;
  isAgent: boolean;
  createdAt: number;
  /** Effective send timestamp in ms (createdAt * 1000 + valid `ms` tag offset). */
  createdAtMs?: number;
  content: string;
}>;

export type MessageDraft = Readonly<{
  messageId: string;
  annotations: readonly LineAnnotation[];
}>;

export type FormatOptions = Readonly<{
  /** Strip `[label](file://...)` links in quotes (default: true). */
  stripFileUrls?: boolean;
  /** Optional top heading when formatting notes; null/"" omits it. */
  heading?: string | null;
}>;

const HEADING_RE = /^(#{1,6})\s+\S/;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
const FENCE_RE = /^\s*(?:`{3,}|~{3,})/;
const QUOTE_RE = /^\s*>/;
const LOCAL_FILE_LINK_RE = /\[([^\[\]]+)\]\(file:\/\/[^\s()]+\)/g;

export function parseMessageLines(content: string): readonly ParsedLine[] {
  const normalized = content.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const parsed: ParsedLine[] = [];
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
        jumpStop: true,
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

/** First non-blank line index, or 0 for an empty message. */
export function firstContentLine(lines: readonly ParsedLine[]): number {
  const found = lines.find((line) => line.kind !== "blank");
  return found ? found.index : 0;
}

/** Next/previous heading or list item index for `]]` / `[[` navigation. */
export function jumpSectionLine(
  lines: readonly ParsedLine[],
  current: number,
  direction: 1 | -1,
): number {
  if (!lines.length) return 0;
  for (let i = current + direction; i >= 0 && i < lines.length; i += direction) {
    if (lines[i]?.jumpStop) return i;
  }
  return direction === 1 ? lines.length - 1 : 0;
}

/** Extracts the raw Markdown text for an inclusive line range. */
export function sliceLineRange(
  lines: readonly ParsedLine[],
  startLine: number,
  endLine: number,
): string {
  const from = Math.max(0, Math.min(startLine, endLine));
  const to = Math.min(lines.length - 1, Math.max(startLine, endLine));
  return lines
    .slice(from, to + 1)
    .map((line) => line.raw)
    .join("\n")
    .trim();
}

export function normalizeRange(a: number, b: number): readonly [number, number] {
  return a <= b ? [a, b] : [b, a];
}

export function findAnnotationAtLine(
  annotations: readonly LineAnnotation[],
  line: number,
): LineAnnotation | undefined {
  // Prefer an exact single-line match first, otherwise any spanning range.
  return (
    annotations.find((item) => item.startLine === line && item.endLine === line) ??
    annotations.find((item) => line >= item.startLine && line <= item.endLine)
  );
}

/** Upserts a line/range annotation. Matches existing annotation on the exact same range. */
export function upsertLineAnnotation(
  annotations: readonly LineAnnotation[],
  input: Readonly<{
    startLine: number;
    endLine: number;
    quote: string;
    comment: string;
    verdict?: Verdict;
    existingId?: string;
  }>,
): readonly LineAnnotation[] {
  const comment = input.comment.trim();
  const quote = input.quote.trim();
  if (!comment || !quote) return annotations;

  const [startLine, endLine] = normalizeRange(input.startLine, input.endLine);
  const existingIndex = input.existingId
    ? annotations.findIndex((item) => item.id === input.existingId)
    : annotations.findIndex(
        (item) => item.startLine === startLine && item.endLine === endLine,
      );

  const nextItem: LineAnnotation = {
    id:
      existingIndex >= 0
        ? annotations[existingIndex]!.id
        : `ann-${startLine}-${endLine}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startLine,
    endLine,
    quote,
    comment,
    ...(input.verdict ? { verdict: input.verdict } : {}),
  };

  const next =
    existingIndex >= 0
      ? annotations.map((item, idx) => (idx === existingIndex ? nextItem : item))
      : [...annotations, nextItem];

  return sortAnnotations(next);
}

/** Toggles a Yes/No quick verdict on a line or range. Pressing the same verdict removes it. */
export function toggleQuickVerdict(
  annotations: readonly LineAnnotation[],
  startLine: number,
  endLine: number,
  quote: string,
  verdict: Verdict,
): readonly LineAnnotation[] {
  const [from, to] = normalizeRange(startLine, endLine);
  const existing = annotations.find(
    (item) => item.startLine === from && item.endLine === to,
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
    existingId: existing?.id,
  });
}

export function removeAnnotationById(
  annotations: readonly LineAnnotation[],
  id: string,
): readonly LineAnnotation[] {
  return annotations.filter((item) => item.id !== id);
}

export function sortAnnotations(
  annotations: readonly LineAnnotation[],
): readonly LineAnnotation[] {
  return [...annotations].sort(
    (a, b) => a.startLine - b.startLine || a.endLine - b.endLine,
  );
}

export function nextAnnotatedLine(
  annotations: readonly LineAnnotation[],
  currentLine: number,
  direction: 1 | -1,
): number | undefined {
  const sorted = sortAnnotations(annotations);
  if (!sorted.length) return undefined;
  if (direction === 1) {
    const after = sorted.find((item) => item.startLine > currentLine);
    return (after ?? sorted[0])?.startLine;
  }
  const before = [...sorted].reverse().find((item) => item.startLine < currentLine);
  return (before ?? sorted[sorted.length - 1])?.startLine;
}

function stripLocalFileLinks(value: string): string {
  return value.replace(LOCAL_FILE_LINK_RE, "$1");
}

function formatSingleNote(note: LineAnnotation, stripFileUrls: boolean): string {
  const rawQuote = stripFileUrls ? stripLocalFileLinks(note.quote) : note.quote;
  const quoted = rawQuote
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (line === "" ? ">" : `> ${line}`))
    .join("\n");

  const comment = note.comment.replace(/\r\n?/g, "\n").trim();
  if (!comment.includes("\n")) {
    return `${quoted}\n\nFeedback: ${comment}`;
  }

  // Preserve multiline feedback safely with a tilde fence longer than any run inside it.
  let fenceLen = 3;
  for (const match of comment.matchAll(/~+/g)) {
    fenceLen = Math.max(fenceLen, match[0].length + 1);
  }
  const fence = "~".repeat(fenceLen);
  return `${quoted}\n\nFeedback:\n\n${fence}\n${comment}\n${fence}`;
}

export function formatDraftPayload(
  messages: readonly AnnotatableMessage[],
  annotationsByMessage: Readonly<Record<string, readonly LineAnnotation[]>>,
  generalComment: string,
  options: FormatOptions = {},
): string {
  const stripFileUrls = options.stripFileUrls !== false;
  const sections: Array<{ replyIndex: number; body: string }> = [];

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

  const parts: string[] = [];
  if (sections.length === 1) {
    if (options.heading) parts.push(options.heading);
    parts.push(sections[0]!.body);
  } else if (sections.length > 1) {
    const multiHeading =
      options.heading === undefined
        ? "Feedback on your previous replies:"
        : options.heading;
    if (multiHeading) parts.push(multiHeading);
    for (const section of sections) {
      parts.push(`## Reply ${section.replyIndex}\n\n${section.body}`);
    }
  }

  if (trimmedGeneral) {
    parts.push(trimmedGeneral);
  }

  return parts.join("\n\n");
}

export function countAllAnnotations(
  annotationsByMessage: Readonly<Record<string, readonly LineAnnotation[]>>,
  generalComment: string,
): number {
  let total = 0;
  for (const list of Object.values(annotationsByMessage)) {
    total += list.length;
  }
  if (generalComment.trim()) total += 1;
  return total;
}

export function summarizeMessage(content: string, maxLength = 96): string {
  const firstLine = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0) ?? "(empty message)";
  const cleaned = firstLine.replace(/^#{1,6}\s+/, "").replace(/\s+/g, " ");
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
