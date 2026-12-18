import { describe, expect, it, vi } from "vitest";
import type { RelayEvent, RelaySession } from "../src/buzz-types";
import {
  loadConversationMessages,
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

  it("orders same-second messages by ms tag then code-unit event ID (matching Buzz 1.0.15)", () => {
    const session = makeSession();
    const idEarly = `aa${"0".repeat(62)}`;
    const idMid = `ab${"0".repeat(62)}`;
    const idLateMs = `00${"0".repeat(62)}`;
    const sameSecond: RelayEvent[] = [
      {
        id: idEarly,
        pubkey: AGENT,
        kind: 9,
        created_at: 500,
        content: "First in second (aa, ms=0)",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
        ],
      },
      {
        id: idMid,
        pubkey: AGENT,
        kind: 9,
        created_at: 500,
        content: "Second in second (ab > aa, ms=0)",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
        ],
      },
      {
        id: idLateMs,
        pubkey: AGENT,
        kind: 9,
        created_at: 500,
        content: "Third in second (ms=250)",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
          ["ms", "250"],
        ],
      },
    ];

    const list = materializeMessages(sameSecond, [], [], session, {
      channelId: "chan-1",
      threadId: ROOT,
    });
    expect(list.map((m) => m.id)).toEqual([idLateMs, idMid, idEarly]);
  });

  it("attributes owner-relayed messages to the owned agent via relayed-from (#3612)", () => {
    const OTHER_HUMAN = "c".repeat(64);
    const RELAYED_ID = "7".repeat(64);
    const SPOOFED_ID = "8".repeat(64);
    const DUP_ID = "9".repeat(64);
    const session: RelaySession = {
      viewer: HUMAN,
      read: vi.fn(async () => []),
      profiles: {
        snapshot: () =>
          new Map([
            [AGENT, { pubkey: AGENT, displayName: "Personal", isAgent: true, owner: HUMAN }],
            [HUMAN, { pubkey: HUMAN, displayName: "Mike", isAgent: false }],
            [OTHER_HUMAN, { pubkey: OTHER_HUMAN, displayName: "Alex", isAgent: false }],
          ]),
      },
      messages: { send: vi.fn(() => "s"), reply: vi.fn(() => "r") },
    };

    const relayedEvents: RelayEvent[] = [
      {
        id: RELAYED_ID,
        pubkey: HUMAN,
        kind: 9,
        created_at: 600,
        content: "Agent audit relayed by owner",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
          ["relayed-from", AGENT],
        ],
      },
      {
        id: SPOOFED_ID,
        pubkey: OTHER_HUMAN,
        kind: 9,
        created_at: 590,
        content: "Non-owner claiming relayed-from",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
          ["relayed-from", AGENT],
        ],
      },
      {
        id: DUP_ID,
        pubkey: HUMAN,
        kind: 9,
        created_at: 580,
        content: "Duplicate relayed-from ignored",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "root"],
          ["relayed-from", AGENT],
          ["relayed-from", AGENT],
        ],
      },
    ];

    const list = materializeMessages(relayedEvents, [], [], session, {
      channelId: "chan-1",
      threadId: ROOT,
    });

    expect(list[0]?.id).toBe(RELAYED_ID);
    expect(list[0]?.authorId).toBe(AGENT);
    expect(list[0]?.authorName).toBe("Personal");
    expect(list[0]?.isAgent).toBe(true);

    // Non-owner spoof and duplicate tags stay attributed to their signers.
    expect(list[1]?.id).toBe(SPOOFED_ID);
    expect(list[1]?.authorId).toBe(OTHER_HUMAN);
    expect(list[1]?.isAgent).toBe(false);

    expect(list[2]?.id).toBe(DUP_ID);
    expect(list[2]?.authorId).toBe(HUMAN);
    expect(list[2]?.isAgent).toBe(false);
  });

  it("includes broadcast thread replies in main timeline, thread view, and thread summaries (#5350, #5862)", () => {
    const session = makeSession();
    const BROADCAST_REPLY = "b".repeat(64);
    const REGULAR_REPLY = "c".repeat(64);
    const broadcastEvents: RelayEvent[] = [
      {
        id: ROOT,
        pubkey: HUMAN,
        kind: 9,
        created_at: 100,
        content: "Release checklist",
        tags: [["h", "chan-1"]],
      },
      {
        id: REGULAR_REPLY,
        pubkey: AGENT,
        kind: 9,
        created_at: 200,
        content: "Internal thread note",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "reply"],
        ],
      },
      {
        id: BROADCAST_REPLY,
        pubkey: AGENT,
        kind: 9,
        created_at: 300,
        content: "Summary shared to channel",
        tags: [
          ["h", "chan-1"],
          ["e", ROOT, "", "reply"],
          ["broadcast", "1"],
        ],
      },
    ];

    const timeline = materializeMessages(broadcastEvents, [], [], session, {
      channelId: "chan-1",
    });
    expect(timeline.map((m) => m.id)).toEqual([BROADCAST_REPLY, ROOT]);

    const thread = materializeMessages(broadcastEvents, [], [], session, {
      channelId: "chan-1",
      threadId: ROOT,
    });
    expect(thread.map((m) => m.id)).toEqual([BROADCAST_REPLY, REGULAR_REPLY, ROOT]);

    const threads = materializeChannelThreads(broadcastEvents, [], [], session, "chan-1");
    expect(threads).toHaveLength(1);
    expect(threads[0]?.replyCount).toBe(2);
    expect(threads[0]?.latestPreview).toBe("Summary shared to channel");
  });

  it("applies kind 9005 deletions and queries [40003, 5, 9005] in loadConversationMessages", async () => {
    const session = makeSession();
    const REMOVED_ID = "7".repeat(64);
    const KEPT_ID = "8".repeat(64);
    const raw: RelayEvent[] = [
      {
        id: REMOVED_ID,
        pubkey: AGENT,
        kind: 9,
        created_at: 100,
        content: "Moderated message",
        tags: [["h", "chan-1"]],
      },
      {
        id: KEPT_ID,
        pubkey: HUMAN,
        kind: 9,
        created_at: 200,
        content: "Visible message",
        tags: [["h", "chan-1"]],
      },
    ];
    const modDeletes: RelayEvent[] = [
      {
        id: "9".repeat(64),
        pubkey: AGENT,
        kind: 9005,
        created_at: 210,
        content: "",
        tags: [
          ["h", "chan-1"],
          ["e", REMOVED_ID],
        ],
      },
    ];

    const list = materializeMessages(raw, [], modDeletes, session, {
      channelId: "chan-1",
    });
    expect(list.map((m) => m.id)).toEqual([KEPT_ID]);

    await loadConversationMessages(session, { channelId: "chan-1" });
    expect(session.read).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          kinds: [40003, 5, 9005],
          "#h": ["chan-1"],
        }),
      ]),
      undefined,
    );
  });

  it("accepts verified agent-owner edits and ignores spoofed edits/deletions or deleted edits", () => {
    const ATTACKER = "f".repeat(64);
    const AGENT_MSG = "7".repeat(64);
    const OWNER_EDIT = "8".repeat(64);
    const SPOOF_EDIT = "9".repeat(64);
    const SPOOF_DELETE = "0".repeat(64);
    const DELETED_EDIT = "d".repeat(64);
    const DELETE_OF_EDIT = "e".repeat(64);

    const session: RelaySession = {
      viewer: HUMAN,
      read: vi.fn(async () => []),
      profiles: {
        snapshot: () =>
          new Map([
            [AGENT, { pubkey: AGENT, displayName: "Personal", isAgent: true, owner: HUMAN }],
            [HUMAN, { pubkey: HUMAN, displayName: "Mike", isAgent: false }],
            [ATTACKER, { pubkey: ATTACKER, displayName: "Eve", isAgent: false }],
          ]),
      },
      messages: { send: vi.fn(() => "s"), reply: vi.fn(() => "r") },
    };

    const raw: RelayEvent[] = [
      {
        id: AGENT_MSG,
        pubkey: AGENT,
        kind: 9,
        created_at: 100,
        content: "Original agent text",
        tags: [["h", "chan-1"]],
      },
    ];

    const editEvents: RelayEvent[] = [
      {
        id: OWNER_EDIT,
        pubkey: HUMAN,
        kind: 40003,
        created_at: 150,
        content: "Owner-approved edit",
        tags: [
          ["h", "chan-1"],
          ["e", AGENT_MSG],
        ],
      },
      {
        id: SPOOF_EDIT,
        pubkey: ATTACKER,
        kind: 40003,
        created_at: 200,
        content: "Spoofed edit from third party",
        tags: [
          ["h", "chan-1"],
          ["e", AGENT_MSG],
        ],
      },
      {
        id: DELETED_EDIT,
        pubkey: AGENT,
        kind: 40003,
        created_at: 250,
        content: "Withdrawn newer edit",
        tags: [
          ["h", "chan-1"],
          ["e", AGENT_MSG],
        ],
      },
    ];

    const deleteEvents: RelayEvent[] = [
      {
        id: SPOOF_DELETE,
        pubkey: ATTACKER,
        kind: 5,
        created_at: 300,
        content: "",
        tags: [
          ["h", "chan-1"],
          ["e", AGENT_MSG],
        ],
      },
      {
        id: DELETE_OF_EDIT,
        pubkey: AGENT,
        kind: 5,
        created_at: 260,
        content: "",
        tags: [
          ["h", "chan-1"],
          ["e", DELETED_EDIT],
        ],
      },
    ];

    const list = materializeMessages(raw, editEvents, deleteEvents, session, {
      channelId: "chan-1",
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.content).toBe("Owner-approved edit");
    expect(list[0]?.authorId).toBe(AGENT);
    expect(list[0]?.isAgent).toBe(true);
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
