// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuzzContext, ReactLike, RelayEvent, RelaySession } from "../src/buzz-types";
import {
  createComposerBridge,
  resolveSelectedMessage,
} from "../src/composer-bridge";
import { createAnnotateQuickView, type OpenRequest } from "../src/ui";

const AGENT = "a".repeat(64);
const HUMAN = "b".repeat(64);
const THREAD_A = "1".repeat(64);
const THREAD_A_REPLY = "2".repeat(64);
const THREAD_A_OLDER = "3".repeat(64);
const THREAD_B = "4".repeat(64);
const THREAD_B_REPLY = "5".repeat(64);

const ALL_EVENTS: readonly RelayEvent[] = [
  {
    id: THREAD_A,
    pubkey: HUMAN,
    kind: 9,
    created_at: 100,
    content: "Audit my Alexa account",
    tags: [["h", "chan-1"]],
  },
  {
    id: THREAD_A_OLDER,
    pubkey: AGENT,
    kind: 9,
    created_at: 200,
    content: "Initial findings summary",
    tags: [
      ["h", "chan-1"],
      ["e", THREAD_A, "", "root"],
    ],
  },
  {
    id: THREAD_A_REPLY,
    pubkey: AGENT,
    kind: 9,
    created_at: 300,
    content: [
      "## Account Audit",
      "",
      "1. Check Morning volume (2:46 AM daily)",
      "2. Fix unresponsive kids' lights",
      "3. Clear 585 stale reminders",
    ].join("\n"),
    tags: [
      ["h", "chan-1"],
      ["e", THREAD_A, "", "root"],
    ],
  },
  {
    id: THREAD_B,
    pubkey: HUMAN,
    kind: 9,
    created_at: 150,
    content: "Deploy checklist thread",
    tags: [["h", "chan-1"]],
  },
  {
    id: THREAD_B_REPLY,
    pubkey: AGENT,
    kind: 9,
    created_at: 250,
    content: "1. Run database migration\n2. Warm caches",
    tags: [
      ["h", "chan-1"],
      ["e", THREAD_B, "", "root"],
    ],
  },
];

function createMockSession() {
  const send = vi.fn(() => "sent-id");
  const reply = vi.fn(() => "reply-id");
  const session: RelaySession = {
    viewer: HUMAN,
    read: vi.fn(async (filters) => {
      const matched = new Map<string, RelayEvent>();
      for (const filter of filters) {
        const ids = filter.ids as string[] | undefined;
        const eTags = filter["#e"] as string[] | undefined;
        for (const ev of ALL_EVENTS) {
          if (ids && !ids.includes(ev.id)) continue;
          if (eTags && !ev.tags.some((t) => t[0] === "e" && eTags.includes(t[1] ?? ""))) {
            continue;
          }
          matched.set(ev.id, ev);
        }
      }
      return [...matched.values()];
    }),
    profiles: {
      snapshot: () =>
        new Map([
          [AGENT, { pubkey: AGENT, displayName: "Personal", isAgent: true }],
          [HUMAN, { pubkey: HUMAN, displayName: "Mike", isAgent: false }],
        ]),
    },
    channels: {
      list: () => ({
        status: "ready",
        channels: [
          { id: "chan-1", name: "general", lastMessageAt: 300 },
          { id: "solo-2", name: "Home automation", solo: true, lastMessageAt: 280 },
        ],
      }),
    },
    messages: { send, reply },
  };
  return { session, send, reply };
}

function pressKey(
  key: string,
  opts: Partial<{
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }> = {},
) {
  const event = new KeyboardEvent("keydown", {
    key,
    code: opts.code ?? "",
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event;
}

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

async function mountAnnotator(request?: OpenRequest) {
  const { session, send, reply } = createMockSession();
  const bridge = createComposerBridge();
  const insertText = vi.fn(() => true);
  const focus = vi.fn();
  const marker = document.createElement("span");
  container.append(marker);

  bridge.register({
    key: bridge.keyFor("origin", "chan-1", THREAD_A),
    scope: "origin",
    channelId: "chan-1",
    threadRootId: THREAD_A,
    disabled: false,
    recipients: [],
    audienceRecipients: [{ pubkey: AGENT, name: "Personal" }],
    insertText,
    focus,
    getElement: () => marker,
  });

  const toast = vi.fn();
  const ctx: BuzzContext = {
    react: React as unknown as ReactLike,
    relay: { snapshot: () => ({ status: "ready", session }) },
    conversation: { registerTool: vi.fn(), registerMessageAction: vi.fn() },
    shortcuts: { register: vi.fn() },
    pages: { registerQuickView: vi.fn(), openQuickView: vi.fn() },
    effect: vi.fn(),
    reflect: {
      get: vi.fn((name: string) =>
        name === "ui" ? { toast } : undefined,
      ) as BuzzContext["reflect"]["get"],
    },
  };

  let pending: OpenRequest | undefined = request ?? {
    target: { scope: "origin", channelId: "chan-1", threadId: THREAD_A },
  };
  const close = vi.fn();
  const View = createAnnotateQuickView(ctx, bridge, () => {
    const next = pending;
    pending = undefined;
    return next;
  });

  await act(async () => {
    root.render(React.createElement(View as React.FC<{ close(): void }>, { close }));
  });
  // Wait for async message load effect to settle.
  await act(async () => {
    await Promise.resolve();
  });

  return { close, send, reply, insertText, focus, bridge, toast };
}

describe("AnnotateQuickView keyboard workflows", () => {
  it("navigates lines, marks Ctrl+Y/Ctrl+N, edits inline & general comments, and inserts into composer", async () => {
    const { close, insertText, toast } = await mountAnnotator();

    // Lands on latest reply of Thread A, first line ("## Account Audit").
    expect(container.textContent).toContain("Check Morning volume");

    // Jump down to item 1 (line index 2) via `]]` and mark Yes with Ctrl+Y.
    await act(async () => {
      pressKey("]");
      pressKey("]");
    });
    await act(async () => {
      pressKey("y", { ctrlKey: true, code: "KeyY" });
    });
    expect(container.querySelector('[data-tone="yes"]')?.textContent).toContain("Yes");

    // Move down to item 2 (line index 3) via `j` and mark No with Ctrl+N.
    await act(async () => {
      pressKey("j");
    });
    await act(async () => {
      pressKey("n", { ctrlKey: true, code: "KeyN" });
    });
    expect(container.querySelector('[data-tone="no"]')?.textContent).toContain("No");

    // Move down to item 3, open inline comment box with Enter, type comment, save with Enter.
    await act(async () => {
      pressKey("j");
    });
    await act(async () => {
      pressKey("Enter");
    });
    const lineArea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(lineArea).toBeTruthy();
    await act(async () => {
      setInputValue(lineArea, "Archive anything before 2024");
    });
    await act(async () => {
      pressKey("Enter");
    });
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).toContain("Archive anything before 2024");

    // Add a general comment via `c`.
    await act(async () => {
      pressKey("c");
    });
    const generalArea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(generalArea).toBeTruthy();
    await act(async () => {
      setInputValue(generalArea, "Go ahead on the Yes items.");
    });
    await act(async () => {
      pressKey("Enter");
    });
    expect(container.textContent).toContain("General comment:");

    // Insert into composer with Shift+Enter.
    await act(async () => {
      pressKey("Enter", { shiftKey: true });
    });

    expect(insertText).toHaveBeenCalledTimes(1);
    const inserted = (insertText.mock.calls[0] as unknown[] | undefined)?.[0] as string;
    expect(inserted).toContain("> 1. Check Morning volume (2:46 AM daily)\n\nFeedback: Yes");
    expect(inserted).toContain("> 2. Fix unresponsive kids' lights\n\nFeedback: No");
    expect(inserted).toContain(
      "> 3. Clear 585 stale reminders\n\nFeedback: Archive anything before 2024",
    );
    expect(inserted.endsWith("\n\nGo ahead on the Yes items.")).toBe(true);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "success",
        message: "Inserted 4 annotations into thread composer.",
      }),
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("guards unsaved notes on Escape and cancels inline editor without closing dialog", async () => {
    const { close } = await mountAnnotator();

    await act(async () => {
      pressKey("j");
      pressKey("j");
    });
    await act(async () => {
      pressKey("Enter");
    });
    expect(container.querySelector("textarea")).toBeTruthy();

    // Escape inside editor closes only the editor.
    await act(async () => {
      pressKey("Escape");
    });
    expect(container.querySelector("textarea")).toBeNull();
    expect(close).not.toHaveBeenCalled();

    // Save a Yes verdict so there is 1 unsaved note.
    await act(async () => {
      pressKey("y", { ctrlKey: true, code: "KeyY" });
    });

    // First Escape warns instead of closing.
    await act(async () => {
      pressKey("Escape");
    });
    expect(close).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Discard 1 unsaved note?");

    // Second Escape confirms discard and closes.
    await act(async () => {
      pressKey("Escape");
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("switches threads with t + / filter, shows note badges, and sends directly to the chosen thread", async () => {
    const { reply, close, toast } = await mountAnnotator();

    // Annotate a line on Thread A first.
    await act(async () => {
      pressKey("y", { ctrlKey: true, code: "KeyY" });
    });

    // Open thread picker with `t`.
    await act(async () => {
      pressKey("t");
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Thread A should display its "1 note" badge in the picker.
    expect(container.textContent).toContain("1 note");
    expect(container.textContent).toContain("Deploy checklist thread");

    // Filter to "deploy" via `/`, then open Thread B with Enter.
    await act(async () => {
      pressKey("/");
    });
    const filterInput = container.querySelector(".ba-filter-input") as HTMLInputElement;
    expect(filterInput).toBeTruthy();
    await act(async () => {
      setInputValue(filterInput, "deploy");
    });
    await act(async () => {
      pressKey("Enter");
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Now viewing Thread B's latest reply; Thread A's note is isolated.
    expect(container.textContent).toContain("Run database migration");

    // Mark Yes on Thread B's first line and send directly with Cmd+Enter.
    await act(async () => {
      pressKey("y", { ctrlKey: true, code: "KeyY" });
    });
    await act(async () => {
      pressKey("Enter", { metaKey: true });
    });

    expect(reply).toHaveBeenCalledWith(
      "chan-1",
      THREAD_B,
      "> 1. Run database migration\n\nFeedback: Yes",
      [AGENT],
    );
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "success",
        message: "Sent 1 annotation to thread.",
      }),
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("filters replies with r + / and switches to an earlier reply", async () => {
    await mountAnnotator();

    await act(async () => {
      pressKey("r");
    });
    expect(container.textContent).toContain("Initial findings summary");

    await act(async () => {
      pressKey("/");
    });
    const filterInput = container.querySelector(".ba-filter-input") as HTMLInputElement;
    await act(async () => {
      setInputValue(filterInput, "initial");
    });
    await act(async () => {
      pressKey("Enter");
    });

    expect(container.textContent).toContain("Initial findings summary");
    expect(container.querySelector(".ba-filter-input")).toBeNull();
  });

  it("toggles fullscreen with f, skips f inside inline editors, and persists preference", async () => {
    await mountAnnotator();

    const getRootEl = () =>
      container.querySelector('[data-iloveitaly-annotate="root"]') as HTMLDivElement;

    expect(getRootEl().getAttribute("data-fullscreen")).toBe("false");

    // Pressing f toggles fullscreen and saves to localStorage.
    await act(async () => {
      pressKey("f");
    });
    expect(getRootEl().getAttribute("data-fullscreen")).toBe("true");
    expect(localStorage.getItem("com.iloveitaly.annotate.fullscreen")).toBe("true");

    // Inside an inline comment editor, typing f must NOT toggle fullscreen.
    await act(async () => {
      pressKey("Enter");
    });
    expect(container.querySelector("textarea")).toBeTruthy();
    await act(async () => {
      pressKey("f");
    });
    expect(getRootEl().getAttribute("data-fullscreen")).toBe("true");
    await act(async () => {
      pressKey("Escape");
    });

    // Unmount and remount: preference is restored from localStorage, and f toggles it back.
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await mountAnnotator();
    expect(getRootEl().getAttribute("data-fullscreen")).toBe("true");

    await act(async () => {
      pressKey("f");
    });
    expect(getRootEl().getAttribute("data-fullscreen")).toBe("false");
    expect(localStorage.getItem("com.iloveitaly.annotate.fullscreen")).toBe("false");
  });

  it("renders formatted Markdown and tables by default, quotes raw Markdown, and toggles raw mode with m", async () => {
    const RICH_MSG = "9".repeat(64);
    await mountAnnotator({
      target: { scope: "origin", channelId: "chan-1", threadId: THREAD_A },
      preferredMessageId: RICH_MSG,
      fallbackMessage: {
        id: RICH_MSG,
        channelId: "chan-1",
        threadRootId: THREAD_A,
        authorId: AGENT,
        authorName: "Personal",
        isAgent: true,
        createdAt: 400,
        content: [
          "## Plan",
          "",
          "| Task | Reference |",
          "| --- | --- |",
          "| **Verify** `op` | [onepassword.md](file:///tmp/onepassword.md) |",
        ].join("\n"),
      },
    });

    const getRootEl = () =>
      container.querySelector('[data-iloveitaly-annotate="root"]') as HTMLDivElement;

    // Formatted Markdown renders cleanly by default.
    expect(getRootEl().getAttribute("data-raw")).toBe("false");
    expect(container.querySelector(".ba-md-heading")?.textContent).toBe("Plan");
    expect(container.querySelectorAll(".ba-md-table-row")).toHaveLength(2);
    expect(container.querySelector(".ba-md-table-sep")).toBeTruthy();
    expect(container.querySelector("strong")?.textContent).toBe("Verify");
    expect(container.querySelector(".ba-md-code")?.textContent).toBe("op");
    expect(container.querySelector(".ba-md-file-ref")?.textContent).toBe("onepassword.md");

    // Moving onto the table separator row omits inline row actions; moving to the data row renders compact actions.
    await act(async () => {
      pressKey("j");
      pressKey("j");
      pressKey("j");
    });
    expect(container.querySelector(".ba-row-actions")).toBeNull();

    await act(async () => {
      pressKey("j");
    });
    expect(container.querySelector(".ba-row-actions")).toBeTruthy();
    expect(container.querySelectorAll(".ba-row-actions .ba-row-btn")).toHaveLength(3);

    await act(async () => {
      pressKey("y", { ctrlKey: true, code: "KeyY" });
    });
    expect(container.textContent).toContain("1 note");

    // Inside inline editor, typing `m` must NOT toggle raw Markdown mode.
    await act(async () => {
      pressKey("Enter");
    });
    expect(container.querySelector("textarea")).toBeTruthy();
    await act(async () => {
      pressKey("m");
    });
    expect(getRootEl().getAttribute("data-raw")).toBe("false");
    await act(async () => {
      pressKey("Escape");
    });

    // Pressing `m` outside editors toggles raw Markdown source and persists preference.
    await act(async () => {
      pressKey("m");
    });
    expect(getRootEl().getAttribute("data-raw")).toBe("true");
    expect(localStorage.getItem("com.iloveitaly.annotate.rawMarkdown")).toBe("true");
    expect(container.querySelector(".ba-md-table-row")).toBeNull();
    expect(container.textContent).toContain("[onepassword.md](file:///tmp/onepassword.md)");
  });

  it("defaults to the currently selected message in the DOM instead of the latest reply", async () => {
    const selectedRow = document.createElement("div");
    selectedRow.setAttribute("data-message-id", THREAD_A_OLDER);
    selectedRow.tabIndex = -1;
    selectedRow.textContent = "Initial findings summary";
    document.body.append(selectedRow);
    selectedRow.focus();

    try {
      const selected = resolveSelectedMessage(document);
      expect(selected?.messageId).toBe(THREAD_A_OLDER);

      await mountAnnotator({
        target: { scope: "origin", channelId: "chan-1", threadId: THREAD_A },
        ...(selected ? { preferredMessageId: selected.messageId } : {}),
      });

      // Should land on THREAD_A_OLDER ("Initial findings summary"), index 2 / 3 (oldest) rather than newest.
      expect(container.textContent).toContain("Initial findings summary");
      expect(container.textContent).not.toContain("Check Morning volume");
    } finally {
      selectedRow.remove();
    }
  });
});
