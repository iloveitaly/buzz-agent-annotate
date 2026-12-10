import { describe, expect, it } from "vitest";
import {
  type AnnotatableMessage,
  countAllAnnotations,
  formatDraftPayload,
  jumpSectionLine,
  nextAnnotatedLine,
  parseMessageLines,
  sliceLineRange,
  toggleQuickVerdict,
  upsertLineAnnotation,
} from "../src/model";

const sampleAudit = [
  "Audited your Alexa account:",
  "",
  "## Account Audit & Suggested Adjustments",
  "",
  "1. Check Morning volume (2:46 AM daily)",
  "2. Fix or trim unresponsive kids' lights",
  "3. Clear 585 stale Reminders & Tasks",
  "",
  "```ts",
  "const keep = true;",
  "```",
].join("\n");

const msg1: AnnotatableMessage = {
  id: "a".repeat(64),
  channelId: "chan-1",
  authorId: "b".repeat(64),
  authorName: "Personal",
  isAgent: true,
  createdAt: 1700000200,
  content: sampleAudit,
};

const msg2: AnnotatableMessage = {
  id: "c".repeat(64),
  channelId: "chan-1",
  authorId: "b".repeat(64),
  authorName: "Personal",
  isAgent: true,
  createdAt: 1700000100,
  content: "Earlier summary line\nSecond line",
};

describe("line parsing and keyboard section jumps", () => {
  it("classifies headings, list items, and fenced code and jumps between stops", () => {
    const lines = parseMessageLines(sampleAudit);
    expect(lines[2]?.kind).toBe("heading");
    expect(lines[4]?.kind).toBe("list");
    expect(lines[8]?.kind).toBe("code-fence");
    expect(lines[9]?.kind).toBe("code");
    expect(lines[10]?.kind).toBe("code-fence");

    expect(jumpSectionLine(lines, 0, 1)).toBe(2);
    expect(jumpSectionLine(lines, 2, 1)).toBe(4);
    expect(jumpSectionLine(lines, 4, 1)).toBe(5);
    expect(jumpSectionLine(lines, 5, -1)).toBe(4);
    expect(jumpSectionLine(lines, 4, -1)).toBe(2);
  });
});

describe("quick Yes/No verdicts and custom annotations", () => {
  it("toggles Yes/No verdicts and replaces opposite verdict on the same line", () => {
    const lines = parseMessageLines(sampleAudit);
    const quote = sliceLineRange(lines, 4, 4);

    let notes = toggleQuickVerdict([], 4, 4, quote, "yes");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.comment).toBe("Yes");
    expect(notes[0]?.verdict).toBe("yes");

    // Pressing No switches Yes -> No in place.
    notes = toggleQuickVerdict(notes, 4, 4, quote, "no");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.comment).toBe("No");
    expect(notes[0]?.verdict).toBe("no");

    // Pressing No again removes it.
    notes = toggleQuickVerdict(notes, 4, 4, quote, "no");
    expect(notes).toHaveLength(0);
  });

  it("keeps annotations sorted in document order and navigates with nextAnnotatedLine", () => {
    const lines = parseMessageLines(sampleAudit);
    let notes = upsertLineAnnotation([], {
      startLine: 6,
      endLine: 6,
      quote: sliceLineRange(lines, 6, 6),
      comment: "Archive everything older than 2024",
    });
    notes = toggleQuickVerdict(notes, 4, 4, sliceLineRange(lines, 4, 4), "yes");

    expect(notes.map((n) => n.startLine)).toEqual([4, 6]);
    expect(nextAnnotatedLine(notes, 0, 1)).toBe(4);
    expect(nextAnnotatedLine(notes, 4, 1)).toBe(6);
    expect(nextAnnotatedLine(notes, 6, 1)).toBe(4);
    expect(nextAnnotatedLine(notes, 4, -1)).toBe(6);
  });
});

describe("Markdown payload formatting", () => {
  it("formats line verdicts, custom comments, multiline fences, and general comments cleanly", () => {
    const lines = parseMessageLines(sampleAudit);
    let notes = toggleQuickVerdict([], 4, 4, sliceLineRange(lines, 4, 4), "yes");
    notes = toggleQuickVerdict(notes, 5, 5, sliceLineRange(lines, 5, 5), "no");
    notes = upsertLineAnnotation(notes, {
      startLine: 6,
      endLine: 6,
      quote: "Check [notes.md](file:///tmp/notes.md) for stale reminders",
      comment: "Keep 2025+ items\n~~~\nExample",
    });

    const payload = formatDraftPayload(
      [msg1],
      { [msg1.id]: notes },
      "Also check if any routines use the old hallway echo.",
    );

    expect(payload).toBe(
      [
        "> 1. Check Morning volume (2:46 AM daily)",
        "",
        "Feedback: Yes",
        "",
        "> 2. Fix or trim unresponsive kids' lights",
        "",
        "Feedback: No",
        "",
        "> Check notes.md for stale reminders",
        "",
        "Feedback:",
        "",
        "~~~~",
        "Keep 2025+ items",
        "~~~",
        "Example",
        "~~~~",
        "",
        "Also check if any routines use the old hallway echo.",
      ].join("\n"),
    );
    expect(countAllAnnotations({ [msg1.id]: notes }, "Also check")).toBe(4);
  });

  it("formats general comment alone without line annotations", () => {
    const payload = formatDraftPayload([msg1], {}, "Looks good overall.");
    expect(payload).toBe("Looks good overall.");
  });

  it("groups multi-reply annotations under Reply 1 / Reply 2 headings", () => {
    const n1 = toggleQuickVerdict([], 4, 4, "1. Check Morning volume", "yes");
    const n2 = upsertLineAnnotation([], {
      startLine: 0,
      endLine: 0,
      quote: "Earlier summary line",
      comment: "Revisit this too",
    });

    const payload = formatDraftPayload(
      [msg1, msg2],
      { [msg1.id]: n1, [msg2.id]: n2 },
      "Thanks!",
    );

    expect(payload).toContain("Feedback on your previous replies:");
    expect(payload).toContain("## Reply 1\n\n> 1. Check Morning volume\n\nFeedback: Yes");
    expect(payload).toContain("## Reply 2\n\n> Earlier summary line\n\nFeedback: Revisit this too");
    expect(payload.endsWith("\n\nThanks!")).toBe(true);
  });
});
