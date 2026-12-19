import { describe, expect, it } from "vitest";
import {
  analyzeCodeFences,
  analyzeTableLines,
  parseInlineMarkdown,
  splitTableRow,
} from "../src/markdown";
import { parseMessageLines } from "../src/model";

describe("parseInlineMarkdown", () => {
  it("parses inline code without evaluating formatting inside backticks", () => {
    const tokens = parseInlineMarkdown("Run `foo **bar** | baz` before **submit**");
    expect(tokens).toEqual([
      { type: "text", text: "Run " },
      { type: "code", text: "foo **bar** | baz" },
      { type: "text", text: " before " },
      { type: "strong", children: [{ type: "text", text: "submit" }] },
    ]);
  });

  it("parses bold, italic, bold+italic, strikethrough, and keeps snake_case literal", () => {
    const tokens = parseInlineMarkdown(
      "Use **bold**, *em*, ***both***, ~~old~~, and my_var_name_here.",
    );
    expect(tokens).toEqual([
      { type: "text", text: "Use " },
      { type: "strong", children: [{ type: "text", text: "bold" }] },
      { type: "text", text: ", " },
      { type: "em", children: [{ type: "text", text: "em" }] },
      { type: "text", text: ", " },
      {
        type: "strong",
        children: [{ type: "em", children: [{ type: "text", text: "both" }] }],
      },
      { type: "text", text: ", " },
      { type: "del", children: [{ type: "text", text: "old" }] },
      { type: "text", text: ", and my_var_name_here." },
    ]);
  });

  it("parses external links, file:// links, bare URLs, escapes, and rejects unsafe schemes", () => {
    const tokens = parseInlineMarkdown(
      "See [Docs](https://example.com/a_(b)), [notes.md](file:///tmp/notes.md), https://buzz.dev/hi., \\*escaped\\*, and [bad](javascript:alert(1)).",
    );
    expect(tokens).toEqual([
      { type: "text", text: "See " },
      {
        type: "link",
        label: "Docs",
        href: "https://example.com/a_(b)",
        kind: "external",
      },
      { type: "text", text: ", " },
      {
        type: "link",
        label: "notes.md",
        href: "file:///tmp/notes.md",
        kind: "file",
      },
      { type: "text", text: ", " },
      {
        type: "link",
        label: "https://buzz.dev/hi",
        href: "https://buzz.dev/hi",
        kind: "external",
      },
      { type: "text", text: "., *escaped*, and [bad](javascript:alert(1))." },
    ]);
  });
});

describe("analyzeTableLines", () => {
  it("detects GFM tables, preserves pipes in inline code, and computes aligned columns", () => {
    const md = [
      "Intro paragraph",
      "| Step | Command | Count |",
      "| :--- | :---: | ---: |",
      "| First | `rg -n \"a | b\"` | 42 |",
      "| Second | **Done** | 7 |",
      "",
      "Not | a | table (no separator)",
    ].join("\n");

    const lines = parseMessageLines(md);
    const tables = analyzeTableLines(lines);

    expect(tables.get(0)).toBeUndefined();
    expect(tables.get(1)).toMatchObject({
      role: "header",
      cells: ["Step", "Command", "Count"],
      alignments: ["left", "center", "right"],
    });
    expect(tables.get(2)?.role).toBe("separator");
    expect(tables.get(3)).toMatchObject({
      role: "row",
      cells: ["First", '`rg -n "a | b"`', "42"],
      alignments: ["left", "center", "right"],
    });
    expect(tables.get(4)).toMatchObject({
      role: "row",
      cells: ["Second", "**Done**", "7"],
    });
    expect(tables.get(1)?.colTemplate).toBe(tables.get(3)?.colTemplate);
    expect(tables.get(6)).toBeUndefined();
  });

  it("handles escaped pipes inside table cells", () => {
    expect(splitTableRow("| a \\| b | c |")).toEqual(["a | b", "c"]);
  });
});

describe("analyzeCodeFences", () => {
  it("pairs opening and closing fences with optional language labels", () => {
    const lines = parseMessageLines(["```ts", "const x = 1;", "```"].join("\n"));
    const fences = analyzeCodeFences(lines);
    expect(fences.get(0)).toEqual({ role: "open", lang: "ts" });
    expect(fences.get(1)).toBeUndefined();
    expect(fences.get(2)).toEqual({ role: "close", lang: "" });
  });
});
