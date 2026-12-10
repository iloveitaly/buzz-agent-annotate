import { describe, expect, it, vi } from "vitest";
import type { RelayEvent, RelaySession } from "../src/buzz-types";
import {
  materializeChannelThreads,
  materializeMessages,
  resolveReplyMentions,
  sendConsolidatedReply,
} from "../src/messages";

const AGENT = "a".repeat(64);
const HUMAN = "b".repeat(64);
const ROOT = "1".repeat(64);
const REPLY_1 = "2".repeat(64);
const REPLY_2 = "3".repeat(64);
const OTHER_THREAD_ROOT = "4".repeat(64);
const OTHER_THREAD_REPLY = "5".repeat(64);
const DELETED_REPLY = "6".repeat(64);

function makeSession(): RelaySession {
  return {
    viewer: HUMAN,
    read: vi.fn(async () => []),
    profiles: {
      snapshot: () =>
        new Map([
          [AGENT, { pubkey: AGENT, displayName: "Personal", isAgent: true }],
          [HUMAN, { pubkey: HUMAN, displayName: "Mike", isAgent: false }],
        ]),
    },
    messages: {
      send: vi.fn(() => "sent-id"),
      reply: vi.fn(() => "reply-id"),
    },
  };
}

describe("materializeMessages", () => {
  const events: RelayEvent[] = [
    {
      id: ROOT,
      pubkey: HUMAN,
      kind: 9,
      created_at: 100,
      content: "Audit my Alexa account",
      tags: [["h", "chan-1"]],
    },
    {
      id: REPLY_1,
      pubkey: AGENT,
      kind: 40002,
      created_at: 200,
      content: "Initial draft",
      tags: [
        ["h", "chan-1"],
        ["e", ROOT, "", "root"],
      ],
    },
    {
      id: REPLY_2,
      pubkey: AGENT,
      kind: 9,
      created_at: 300,
      content: "Latest reply in thread",
      tags: [
        ["h", "chan-1"],
        ["e", ROOT, "", "root"],
      ],
    },
    {
      id: DELETED_REPLY,
      pubkey: AGENT,
      kind: 9,
      created_at: 350,
      content: "Should be removed",
      tags: [
        ["h", "chan-1"],
        ["e", ROOT, "", "root"],
      ],
    },
    {
      id: OTHER_THREAD_REPLY,
      pubkey: AGENT,
      kind: 9,
      created_at: 400,
      content: "Belongs to a different thread",
      tags: [
        ["h", "chan-1"],
        ["e", OTHER_THREAD_ROOT, "", "root"],
      ],
    },
  ];

  const edits: RelayEvent[] = [
    {
      id: "e".repeat(64),
      pubkey: AGENT,
      kind: 40003,
      created_at: 250,
      content: "Edited draft reply",
      tags: [
        ["h", "chan-1"],
        ["e", REPLY_1],
      ],
    },
  ];

  const deletes: RelayEvent[] = [
    {
      id: "d".repeat(64),
      pubkey: AGENT,
      kind: 5,
      created_at: 360,
      content: "",
      tags: [
        ["h", "chan-1"],
        ["e", DELETED_REPLY],
      ],
    },
  ];

  it("returns thread root and replies newest-first, applying edits and deletions", () => {
    const session = makeSession();
    const list = materializeMessages(events, edits, deletes, session, {
      channelId: "chan-1",
      threadId: ROOT,
    });

    expect(list.map((m) => m.id)).toEqual([REPLY_2, REPLY_1, ROOT]);
    expect(list[0]?.content).toBe("Latest reply in thread");
    expect(list[0]?.authorName).toBe("Personal");
    expect(list[0]?.isAgent).toBe(true);
    expect(list[1]?.content).toBe("Edited draft reply");
  });

  it("returns only top-level messages for a channel timeline", () => {
    const session = makeSession();
    const list = materializeMessages(events, edits, deletes, session, {
      channelId: "chan-1",
    });

    expect(list.map((m) => m.id)).toEqual([ROOT]);
  });

  it("groups channel threads sorted by most recent reply activity", () => {
    const session = makeSession();
    const threads = materializeChannelThreads(events, edits, deletes, session, "chan-1");

    expect(threads.map((t) => t.threadId)).toEqual([OTHER_THREAD_ROOT, ROOT]);
    expect(threads[0]?.replyCount).toBe(1);
    expect(threads[0]?.latestPreview).toBe("Belongs to a different thread");
    expect(threads[1]?.replyCount).toBe(2);
    expect(threads[1]?.rootPreview).toBe("Audit my Alexa account");
    expect(threads[1]?.latestPreview).toBe("Latest reply in thread");
  });
});

describe("sendConsolidatedReply and mention resolution", () => {
  it("routes thread replies through session.messages.reply and channels through send", async () => {
    const session = makeSession();

    await sendConsolidatedReply(
      session,
      { channelId: "chan-1", threadId: ROOT },
      "> item 1\n\nFeedback: Yes",
      [AGENT],
    );
    expect(session.messages.reply).toHaveBeenCalledWith(
      "chan-1",
      ROOT,
      "> item 1\n\nFeedback: Yes",
      [AGENT],
    );

    await sendConsolidatedReply(
      session,
      { channelId: "chan-1" },
      "> item 1\n\nFeedback: No",
      [AGENT],
    );
    expect(session.messages.send).toHaveBeenCalledWith(
      "chan-1",
      "> item 1\n\nFeedback: No",
      [AGENT],
    );
  });

  it("auto-mentions the agent author when no composer recipients are active", () => {
    const mentions = resolveReplyMentions(
      {
        id: REPLY_2,
        channelId: "chan-1",
        threadRootId: ROOT,
        authorId: AGENT,
        authorName: "Personal",
        isAgent: true,
        createdAt: 300,
        content: "hi",
      },
      undefined,
      HUMAN,
    );
    expect(mentions).toEqual([AGENT]);
  });
});
