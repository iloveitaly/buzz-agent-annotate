// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuzzContext } from "../src/buzz-types";
import { createComposerBridge, resolveSelectedMessage } from "../src/composer-bridge";

const MSG_1 = "a".repeat(64);
const MSG_2 = "b".repeat(64);
const THREAD_ROOT = "c".repeat(64);

let rootEl: HTMLDivElement;

function mockVisible(el: HTMLElement): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      width: 400,
      height: 40,
      top: 0,
      left: 0,
      right: 400,
      bottom: 40,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
  });
}

function makeMinimalCtx(): BuzzContext {
  return {
    react: {} as BuzzContext["react"],
    relay: { snapshot: () => ({ status: "disconnected" }) },
    conversation: { registerTool: vi.fn() },
    shortcuts: { register: vi.fn() },
    pages: {},
    effect: vi.fn(),
    reflect: {
      get: vi.fn(() => undefined) as BuzzContext["reflect"]["get"],
    },
  };
}

beforeEach(() => {
  rootEl = document.createElement("div");
  document.body.append(rootEl);
  window.getSelection()?.removeAllRanges();
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  rootEl.remove();
  vi.restoreAllMocks();
});

describe("resolveSelectedMessage and pane resolution", () => {
  it("detects a keyboard-focused message row and child focus targets", () => {
    const row = document.createElement("div");
    row.setAttribute("data-message-id", MSG_1.toUpperCase());
    const box = document.createElement("div");
    box.tabIndex = -1;
    box.textContent = "Focused message body";
    row.append(box);
    rootEl.append(row);

    box.focus();
    expect(resolveSelectedMessage(document)).toEqual({
      messageId: MSG_1,
      element: row,
    });
  });

  it("detects non-collapsed highlighted text inside a message and ignores collapsed carets", () => {
    const row = document.createElement("div");
    row.setAttribute("data-message-id", MSG_2);
    const p = document.createElement("p");
    p.textContent = "Highlight this line for annotation";
    row.append(p);
    rootEl.append(row);

    const textNode = p.firstChild!;
    const selection = window.getSelection()!;

    // Collapsed caret returns undefined.
    const collapsed = document.createRange();
    collapsed.setStart(textNode, 2);
    collapsed.collapse(true);
    selection.removeAllRanges();
    selection.addRange(collapsed);
    expect(resolveSelectedMessage(document)).toBeUndefined();

    // Non-collapsed selection returns the containing message row.
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 9);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(resolveSelectedMessage(document)).toEqual({
      messageId: MSG_2,
      element: row,
    });
  });

  it("ignores hidden, inert, invalid-id, and annotator-internal nodes", () => {
    const hiddenRow = document.createElement("div");
    hiddenRow.setAttribute("data-message-id", MSG_1);
    hiddenRow.setAttribute("hidden", "");
    const hiddenBox = document.createElement("div");
    hiddenBox.tabIndex = -1;
    hiddenRow.append(hiddenBox);

    const invalidRow = document.createElement("div");
    invalidRow.setAttribute("data-message-id", "not-a-hex-id");
    invalidRow.tabIndex = -1;

    const annotator = document.createElement("div");
    annotator.setAttribute("data-iloveitaly-annotate", "root");
    const insideAnnotator = document.createElement("div");
    insideAnnotator.setAttribute("data-message-id", MSG_2);
    insideAnnotator.tabIndex = -1;
    annotator.append(insideAnnotator);

    rootEl.append(hiddenRow, invalidRow, annotator);

    hiddenBox.focus();
    expect(resolveSelectedMessage(document)).toBeUndefined();

    invalidRow.focus();
    expect(resolveSelectedMessage(document)).toBeUndefined();

    insideAnnotator.focus();
    expect(resolveSelectedMessage(document)).toBeUndefined();
  });

  it("resolves active target to the pane holding the selected message row", () => {
    const bridge = createComposerBridge();

    const mainPane = document.createElement("div");
    mainPane.setAttribute("data-main-workspace", "");
    const mainMsg = document.createElement("div");
    mainMsg.setAttribute("data-message-id", MSG_1);
    mainMsg.tabIndex = -1;
    const mainToolbar = document.createElement("div");
    mockVisible(mainToolbar);
    const mainMarker = document.createElement("span");
    mainToolbar.append(mainMarker);
    mainPane.append(mainMsg, mainToolbar);

    const sidePane = document.createElement("div");
    sidePane.setAttribute("data-panel-workspace", "");
    const sideMsg = document.createElement("div");
    sideMsg.setAttribute("data-message-id", MSG_2);
    sideMsg.tabIndex = -1;
    const sideToolbar = document.createElement("div");
    mockVisible(sideToolbar);
    const sideMarker = document.createElement("span");
    sideToolbar.append(sideMarker);
    sidePane.append(sideMsg, sideToolbar);

    rootEl.append(mainPane, sidePane);

    bridge.register({
      key: bridge.keyFor("origin", "chan-1"),
      scope: "origin",
      channelId: "chan-1",
      disabled: false,
      recipients: [],
      audienceRecipients: [],
      insertText: () => true,
      getElement: () => mainMarker,
    });
    bridge.register({
      key: bridge.keyFor("origin", "chan-1", THREAD_ROOT),
      scope: "origin",
      channelId: "chan-1",
      threadRootId: THREAD_ROOT,
      disabled: false,
      recipients: [],
      audienceRecipients: [],
      insertText: () => true,
      getElement: () => sideMarker,
    });

    const ctx = makeMinimalCtx();

    // Selecting a message in the main pane resolves to the channel timeline (not the mounted thread).
    mainMsg.focus();
    expect(bridge.resolveActiveTarget(ctx)).toEqual({
      scope: "origin",
      channelId: "chan-1",
    });

    // Selecting a message in the side pane resolves to that side-pane thread.
    sideMsg.focus();
    expect(bridge.resolveActiveTarget(ctx)).toEqual({
      scope: "origin",
      channelId: "chan-1",
      threadId: THREAD_ROOT,
    });
  });
});
