// Zero-dependency line-by-line Markdown and GFM table renderer for the annotator.
import type { ReactLike } from "./buzz-types";
import type { ParsedLine } from "./model";

export type TableAlignment = "left" | "center" | "right";

export type TableLineInfo = Readonly<{
  role: "header" | "separator" | "row";
  cells: readonly string[];
  alignments: readonly TableAlignment[];
  colTemplate: string;
}>;

export type CodeFenceInfo = Readonly<{
  role: "open" | "close";
  lang: string;
}>;

export type InlineToken =
  | Readonly<{ type: "text"; text: string }>
  | Readonly<{ type: "code"; text: string }>
  | Readonly<{ type: "strong"; children: readonly InlineToken[] }>
  | Readonly<{ type: "em"; children: readonly InlineToken[] }>
  | Readonly<{ type: "del"; children: readonly InlineToken[] }>
  | Readonly<{
      type: "link";
      label: string;
      href: string;
      kind: "external" | "file";
    }>;

const SEPARATOR_CELL_RE = /^:?-{1,}:?$/;
const STRICT_SINGLE_SEP_RE = /^:?-{3,}:?$/;
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const LIST_DETAIL_RE = /^(\s*)(?:([-*+])|(\d+[.)]))\s+(?:\[([ xX])\]\s+)?(.*)$/;
const ESCAPABLE_RE = /^[\\`*_{}[\]()#+\-.!|~]/;
const BARE_URL_RE = /^https?:\/\/[^\s<>()]+/i;
const MAX_INLINE_DEPTH = 4;

function countPrecedingBackslashes(value: string, index: number): number {
  let count = 0;
  for (let i = index - 1; i >= 0 && value[i] === "\\"; i--) {
    count++;
  }
  return count;
}

function findClosingBackticks(text: string, from: number, tickCount: number): number {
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

/** Splits a GFM table row into trimmed cell strings while honoring backticks and `\|` escapes. */
export function splitTableRow(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes("|")) return null;

  let start = 0;
  let end = trimmed.length;
  if (trimmed[0] === "|") start = 1;
  if (
    end > start &&
    trimmed[end - 1] === "|" &&
    countPrecedingBackslashes(trimmed, end - 1) % 2 === 0
  ) {
    end -= 1;
  }

  const slice = trimmed.slice(start, end);
  const cells: string[] = [];
  let current = "";
  let inCodeTicks = 0;
  let sawUnescapedPipe = trimmed.startsWith("|") || trimmed.endsWith("|");

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i]!;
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
      const next = slice[i + 1]!;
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

function parseSeparatorRow(raw: string): TableAlignment[] | null {
  const cells = splitTableRow(raw);
  if (!cells || cells.length === 0) return null;
  const trimmed = raw.trim();
  if (cells.length === 1) {
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
    if (!STRICT_SINGLE_SEP_RE.test(cells[0]!)) return null;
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

function estimateCellDisplayWidth(cell: string): number {
  const plain = cell
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
  return plain.length;
}

function normalizeRowCells(cells: readonly string[], columnCount: number): readonly string[] {
  if (cells.length === columnCount) return cells;
  if (cells.length < columnCount) {
    return [...cells, ...Array<string>(columnCount - cells.length).fill("")];
  }
  const head = cells.slice(0, columnCount - 1);
  const tail = cells.slice(columnCount - 1).join(" | ");
  return [...head, tail];
}

function isTableEligibleLine(line: ParsedLine | undefined): line is ParsedLine {
  return Boolean(
    line &&
      line.kind !== "blank" &&
      line.kind !== "code" &&
      line.kind !== "code-fence",
  );
}

/** Identifies contiguous GFM tables across `ParsedLine[]` and computes shared column templates. */
export function analyzeTableLines(
  lines: readonly ParsedLine[],
): ReadonlyMap<number, TableLineInfo> {
  const result = new Map<number, TableLineInfo>();

  for (let i = 0; i < lines.length - 1; i++) {
    const headerLine = lines[i];
    const sepLine = lines[i + 1];
    if (!isTableEligibleLine(headerLine) || !isTableEligibleLine(sepLine)) continue;

    const headerTrimmed = headerLine.raw.trim();
    const headerCells = splitTableRow(headerLine.raw);
    if (!headerCells) continue;
    if (
      headerCells.length < 2 &&
      !(headerTrimmed.startsWith("|") && headerTrimmed.endsWith("|"))
    ) {
      continue;
    }

    const alignments = parseSeparatorRow(sepLine.raw);
    if (!alignments || alignments.length !== headerCells.length) continue;

    const columnCount = headerCells.length;
    const bodyRows: Array<{ index: number; cells: readonly string[] }> = [];
    let j = i + 2;
    while (j < lines.length) {
      const candidate = lines[j];
      if (!isTableEligibleLine(candidate)) break;
      const rowCells = splitTableRow(candidate.raw);
      if (!rowCells) break;
      bodyRows.push({
        index: candidate.index,
        cells: normalizeRowCells(rowCells, columnCount),
      });
      j++;
    }

    const allRows = [headerCells, ...bodyRows.map((row) => row.cells)];
    const tracks: string[] = [];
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
      colTemplate,
    });
    result.set(sepLine.index, {
      role: "separator",
      cells: [],
      alignments,
      colTemplate,
    });
    for (const row of bodyRows) {
      result.set(row.index, {
        role: "row",
        cells: row.cells,
        alignments,
        colTemplate,
      });
    }

    i = j - 1;
  }

  return result;
}

/** Pairs opening and closing fenced code markers and extracts language hints. */
export function analyzeCodeFences(
  lines: readonly ParsedLine[],
): ReadonlyMap<number, CodeFenceInfo> {
  const result = new Map<number, CodeFenceInfo>();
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

function pushText(tokens: InlineToken[], text: string): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last?.type === "text") {
    tokens[tokens.length - 1] = { type: "text", text: last.text + text };
  } else {
    tokens.push({ type: "text", text });
  }
}

function findMatchingBracket(text: string, openIdx: number): number {
  let i = openIdx + 1;
  while (i < text.length) {
    const ch = text[i]!;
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

function findClosingParen(text: string, openIdx: number): number {
  let depth = 1;
  let i = openIdx + 1;
  while (i < text.length) {
    const ch = text[i]!;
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

function findDelimitedSpan(
  text: string,
  from: number,
  marker: string,
  options?: Readonly<{ wordBoundary?: boolean; forbidSameCharNeighbor?: boolean }>,
): number {
  const len = marker.length;
  const firstAfterOpen = text[from + len];
  if (!firstAfterOpen || /\s/.test(firstAfterOpen)) return -1;
  if (options?.forbidSameCharNeighbor && firstAfterOpen === marker[0]) return -1;
  if (options?.wordBoundary && from > 0 && /\w/.test(text[from - 1]!)) return -1;

  let i = from + len;
  while (i + len <= text.length) {
    const ch = text[i]!;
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
      const validNeighbor =
        !options?.forbidSameCharNeighbor || afterClose !== marker[0];
      const validBoundary =
        !options?.wordBoundary || !afterClose || !/\w/.test(afterClose);
      if (validBefore && validNeighbor && validBoundary && i > from + len) {
        return i;
      }
    }
    i++;
  }
  return -1;
}

/** Tokenizes inline Markdown (`code`, **bold**, *italic*, ~~del~~, links, and bare URLs). */
export function parseInlineMarkdown(
  text: string,
  depth = 0,
): readonly InlineToken[] {
  if (!text) return [];
  if (depth >= MAX_INLINE_DEPTH) return [{ type: "text", text }];

  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    // 1. Backslash escapes
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE_RE.test(text[i + 1]!)) {
      pushText(tokens, text[i + 1]!);
      i += 2;
      continue;
    }

    // 2. Inline code spans
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      const close = findClosingBackticks(text, i + run, run);
      if (close !== -1) {
        let code = text.slice(i + run, close);
        if (
          code.length >= 2 &&
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        ) {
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

    // 3. Markdown links [label](url)
    if (ch === "[") {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = findClosingParen(text, closeBracket + 1);
        if (closeParen !== -1) {
          const rawLabel = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          const kind = /^https?:\/\//i.test(rawHref)
            ? "external"
            : /^file:\/\//i.test(rawHref)
              ? "file"
              : null;
          if (kind && rawLabel) {
            const label = rawLabel.replace(/^`([^`]+)`$/, "$1");
            tokens.push({ type: "link", label, href: rawHref, kind });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // 4. Bare http(s) URLs
    if (
      (ch === "h" || ch === "H") &&
      (i === 0 || !/\w/.test(text[i - 1]!))
    ) {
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

    // 5. Bold + italic ***...***
    if (text.startsWith("***", i)) {
      const close = findDelimitedSpan(text, i, "***", {
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        const inner = text.slice(i + 3, close);
        tokens.push({
          type: "strong",
          children: [{ type: "em", children: parseInlineMarkdown(inner, depth + 1) }],
        });
        i = close + 3;
        continue;
      }
    }

    // 6. Strong **...** and __...__
    if (text.startsWith("**", i)) {
      const close = findDelimitedSpan(text, i, "**", {
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        tokens.push({
          type: "strong",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1),
        });
        i = close + 2;
        continue;
      }
    }

    if (text.startsWith("__", i)) {
      const close = findDelimitedSpan(text, i, "__", {
        wordBoundary: true,
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        tokens.push({
          type: "strong",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1),
        });
        i = close + 2;
        continue;
      }
    }

    // 7. Strikethrough ~~...~~
    if (text.startsWith("~~", i)) {
      const close = findDelimitedSpan(text, i, "~~", {
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        tokens.push({
          type: "del",
          children: parseInlineMarkdown(text.slice(i + 2, close), depth + 1),
        });
        i = close + 2;
        continue;
      }
    }

    // 8. Emphasis *...* and _..._
    if (ch === "*") {
      const close = findDelimitedSpan(text, i, "*", {
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        tokens.push({
          type: "em",
          children: parseInlineMarkdown(text.slice(i + 1, close), depth + 1),
        });
        i = close + 1;
        continue;
      }
    }

    if (ch === "_") {
      const close = findDelimitedSpan(text, i, "_", {
        wordBoundary: true,
        forbidSameCharNeighbor: true,
      });
      if (close !== -1) {
        tokens.push({
          type: "em",
          children: parseInlineMarkdown(text.slice(i + 1, close), depth + 1),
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

function renderInlineTokens(
  h: ReactLike["createElement"],
  tokens: readonly InlineToken[],
  keyPrefix: string,
): unknown[] {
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
          ...renderInlineTokens(h, token.children, key),
        );
      case "em":
        return h("em", { key }, ...renderInlineTokens(h, token.children, key));
      case "del":
        return h(
          "del",
          { key, className: "ba-md-del" },
          ...renderInlineTokens(h, token.children, key),
        );
      case "link":
        if (token.kind === "file") {
          return h(
            "span",
            { key, className: "ba-md-file-ref", title: token.href },
            token.label,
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
            onClick: (event: MouseEvent) => event.stopPropagation(),
          },
          token.label,
        );
    }
  });
}

/** Renders a single `ParsedLine` with formatted Markdown while keeping 1:1 line correspondence. */
export function renderFormattedLine(
  h: ReactLike["createElement"],
  line: ParsedLine,
  options?: Readonly<{
    table?: TableLineInfo;
    fence?: CodeFenceInfo;
  }>,
): unknown {
  if (line.kind === "blank") return " ";

  if (line.kind === "code-fence") {
    const role = options?.fence?.role ?? "open";
    if (role === "close") {
      return h("span", {
        className: "ba-md-fence",
        "data-role": "close",
        "aria-hidden": "true",
      });
    }
    return h(
      "span",
      { className: "ba-md-fence", "data-role": "open" },
      h("span", { className: "ba-md-fence-lang" }, options?.fence?.lang || "code"),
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
        "aria-hidden": "true",
      });
    }
    return h(
      "span",
      {
        className: "ba-md-table-row",
        "data-role": table.role,
        style: { gridTemplateColumns: table.colTemplate },
      },
      ...table.cells.map((cell, idx) => {
        const children = cell
          ? renderInlineTokens(h, parseInlineMarkdown(cell), `c${idx}`)
          : [" "];
        return h(
          "span",
          {
            key: idx,
            className: "ba-md-table-cell",
            style: { textAlign: table.alignments[idx] ?? "left" },
          },
          ...children,
        );
      }),
    );
  }

  if (line.kind === "heading") {
    const text = line.raw.replace(/^#{1,6}\s+/, "");
    return h(
      "span",
      {
        className: "ba-md-heading",
        "data-level": String(line.headingLevel ?? 2),
      },
      ...renderInlineTokens(h, parseInlineMarkdown(text), "h"),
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
        Math.floor(indent.replace(/\t/g, "  ").length / 2),
      );

      const markerEl = checked
        ? h(
            "span",
            {
              className: "ba-md-check",
              "data-checked": checked.toLowerCase() === "x" ? "true" : "false",
            },
            checked.toLowerCase() === "x" ? "☑" : "☐",
          )
        : h("span", { className: "ba-md-list-marker" }, ordered ?? (bullet ? "•" : "•"));

      return h(
        "span",
        {
          className: "ba-md-list",
          ...(indentLevel > 0 ? { style: { paddingLeft: `${indentLevel * 16}px` } } : {}),
        },
        markerEl,
        h(
          "span",
          { className: "ba-md-list-body" },
          ...renderInlineTokens(h, parseInlineMarkdown(body), "li"),
        ),
      );
    }
  }

  if (line.kind === "quote") {
    const text = line.raw.replace(/^\s*(?:>\s*)+/, "");
    const children = text
      ? renderInlineTokens(h, parseInlineMarkdown(text), "q")
      : [" "];
    return h("span", { className: "ba-md-quote" }, ...children);
  }

  const rendered = renderInlineTokens(h, parseInlineMarkdown(line.raw), "t");
  return rendered.length ? rendered : " ";
}
