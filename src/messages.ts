// Reads conversation/thread messages from the Buzz relay and sends consolidated replies.
import type { RelayChannelSummary, RelayEvent, RelaySession } from "./buzz-types";
import type { ComposerHandle, ConversationTarget } from "./composer-bridge";
import { type AnnotatableMessage, summarizeMessage } from "./model";

export type ThreadSummary = Readonly<{
  channelId: string;
  threadId: string;
  rootAuthorName: string;
  rootPreview: string;
  latestAuthorName: string;
  latestPreview: string;
  replyCount: number;
  lastActivityAt: number;
}>;

export type SwitchableTarget =
  | Readonly<{
      kind: "channel-timeline";
      channelId: string;
      label: string;
      detail: string;
      lastActivityAt?: number;
    }>
  | Readonly<{
      kind: "thread";
      channelId: string;
      threadId: string;
      label: string;
      detail: string;
      replyCount: number;
      lastActivityAt: number;
    }>
  | Readonly<{
      kind: "other-channel";
      channelId: string;
      label: string;
      detail: string;
      lastActivityAt?: number;
    }>;

const HEX_64 = /^[0-9a-f]{64}$/;
const SUB_SECOND = /^(0|[1-9]\d{0,2})$/;
const MESSAGE_KINDS = [9, 40002];
const EDIT_KIND = 40003;
const DELETE_KIND = 5;

/** Buzz 1.0.15 sub-second send order: `ms` is a canonical 0-999 offset within created_at. */
export function eventMs(event: Pick<RelayEvent, "created_at" | "tags">): number {
  const value = event.tags.find((tag) => tag[0] === "ms")?.[1];
  const offset = value && SUB_SECOND.test(value) ? Number(value) : 0;
  return event.created_at * 1000 + offset;
}

/** Code-unit order for lowercase hex event IDs, matching Buzz 1.0.15 (#5040). */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareEventsDesc(a: RelayEvent, b: RelayEvent): number {
  return eventMs(b) - eventMs(a) || compareIds(b.id, a.id);
}

function tagValue(event: RelayEvent, name: string): string | undefined {
  return event.tags.find((tag) => tag[0] === name)?.[1];
}

function threadRootOf(event: RelayEvent): string | undefined {
  const eTags = event.tags.filter((tag) => tag[0] === "e" && HEX_64.test(tag[1] ?? ""));
  const explicitRoot = eTags.find((tag) => tag[3] === "root")?.[1];
  if (explicitRoot) return explicitRoot;
  const replyTag = eTags.find((tag) => tag[3] === "reply")?.[1];
  if (replyTag) return replyTag;
  return eTags[0]?.[1];
}

function resolveAuthorName(session: RelaySession, pubkey: string): {
  name: string;
  isAgent: boolean;
} {
  const profile = session.profiles?.snapshot()?.get(pubkey);
  const name =
    profile?.displayName?.trim() ||
    profile?.name?.trim() ||
    `${pubkey.slice(0, 8)}…`;
  return { name, isAgent: Boolean(profile?.isAgent) };
}

/**
 * Buzz 1.0.17 owner-relayed provenance (#3612): if the active revision carries
 * exactly one valid `["relayed-from", "<agent pubkey>"]` tag and the signer owns
 * that agent, attribute the message to the agent instead of the relaying owner.
 */
function relayedFromTag(event: RelayEvent): string | undefined {
  const matches = event.tags.filter((tag) => tag[0] === "relayed-from");
  if (matches.length !== 1) return undefined;
  const candidate = matches[0]?.[1];
  return candidate && HEX_64.test(candidate) ? candidate : undefined;
}

export function resolveEffectiveAuthor(
  event: RelayEvent,
  edit: RelayEvent | undefined,
  session: RelaySession,
): Readonly<{ pubkey: string; name: string; isAgent: boolean }> {
  const active = edit ?? event;
  const claimed = relayedFromTag(active) ?? (edit ? relayedFromTag(event) : undefined);
  if (claimed && claimed !== active.pubkey) {
    const profile = session.profiles?.snapshot()?.get(claimed);
    const ownerMatches = !profile?.owner || profile.owner === active.pubkey;
    if (profile?.isAgent && ownerMatches) {
      return {
        pubkey: claimed,
        ...resolveAuthorName(session, claimed),
        isAgent: true,
      };
    }
  }
  return { pubkey: event.pubkey, ...resolveAuthorName(session, event.pubkey) };
}

/** Applies kind-5 deletions and kind-40003 edits to raw NIP-29 message events. */
export function materializeMessages(
  rawMessages: readonly RelayEvent[],
  editEvents: readonly RelayEvent[],
  deleteEvents: readonly RelayEvent[],
  session: RelaySession,
  target: ConversationTarget,
): readonly AnnotatableMessage[] {
  const deletedIds = new Set<string>();
  for (const del of deleteEvents) {
    if (del.kind !== DELETE_KIND) continue;
    for (const tag of del.tags) {
      if (tag[0] === "e" && tag[1]) deletedIds.add(tag[1]);
    }
  }

  // Latest edit per original message ID (only accepting edits from the same author or verified signer).
  const latestEdit = new Map<string, RelayEvent>();
  for (const edit of editEvents) {
    if (edit.kind !== EDIT_KIND) continue;
    const originalId = tagValue(edit, "e");
    if (!originalId) continue;
    const prev = latestEdit.get(originalId);
    if (!prev || compareEventsDesc(edit, prev) < 0) {
      latestEdit.set(originalId, edit);
    }
  }

  // Deduplicate by id.
  const byId = new Map<string, RelayEvent>();
  for (const event of rawMessages) {
    if (!MESSAGE_KINDS.includes(event.kind)) continue;
    if (deletedIds.has(event.id)) continue;
    if (tagValue(event, "h") !== target.channelId) continue;
    byId.set(event.id, event);
  }

  const filtered: AnnotatableMessage[] = [];
  for (const event of byId.values()) {
    const root = threadRootOf(event);
    if (target.threadId) {
      // Keep the thread root and all replies whose root matches target.threadId.
      const isRoot = event.id === target.threadId;
      const isReplyInThread = root === target.threadId;
      if (!isRoot && !isReplyInThread) continue;
    } else {
      // Main timeline: keep top-level messages (no thread root), plus sent-to-channel copies.
      const isCopy = Boolean(tagValue(event, "buzz:copy-of"));
      if (root && !isCopy) continue;
    }

    const edit = latestEdit.get(event.id);
    const content = (edit ? edit.content : event.content).trim();
    if (!content) continue;

    const author = resolveEffectiveAuthor(event, edit, session);
    filtered.push({
      id: event.id,
      channelId: target.channelId,
      ...(target.threadId ? { threadRootId: target.threadId } : {}),
      authorId: author.pubkey,
      authorName: author.name,
      isAgent: author.isAgent,
      createdAt: event.created_at,
      createdAtMs: eventMs(event),
      content,
    });
  }

  // Newest first (index 0 = last message in the thread or channel), matching Buzz's ms + code-unit order.
  filtered.sort(
    (a, b) =>
      (b.createdAtMs ?? b.createdAt * 1000) - (a.createdAtMs ?? a.createdAt * 1000) ||
      compareIds(b.id, a.id),
  );
  return filtered;
}

export async function loadConversationMessages(
  session: RelaySession,
  target: ConversationTarget,
  options?: Readonly<{ signal?: AbortSignal; limit?: number }>,
): Promise<readonly AnnotatableMessage[]> {
  const limit = options?.limit ?? 60;
  const signal = options?.signal;

  const filters: Record<string, unknown>[] = target.threadId
    ? [
        {
          ids: [target.threadId],
          kinds: MESSAGE_KINDS,
          "#h": [target.channelId],
          limit: 1,
        },
        {
          kinds: MESSAGE_KINDS,
          "#h": [target.channelId],
          "#e": [target.threadId],
          limit,
        },
        {
          kinds: [EDIT_KIND, DELETE_KIND],
          "#h": [target.channelId],
          limit: 100,
        },
      ]
    : [
        {
          kinds: MESSAGE_KINDS,
          "#h": [target.channelId],
          limit,
        },
        {
          kinds: [EDIT_KIND, DELETE_KIND],
          "#h": [target.channelId],
          limit: 100,
        },
      ];

  const events = await session.read(filters, signal ? { signal } : undefined);
  const rawMessages = events.filter((e) => MESSAGE_KINDS.includes(e.kind));
  const edits = events.filter((e) => e.kind === EDIT_KIND);
  const deletes = events.filter((e) => e.kind === DELETE_KIND);

  return materializeMessages(rawMessages, edits, deletes, session, target);
}

/** Groups recent channel events into active threads sorted by latest reply descending. */
export function materializeChannelThreads(
  rawMessages: readonly RelayEvent[],
  editEvents: readonly RelayEvent[],
  deleteEvents: readonly RelayEvent[],
  session: RelaySession,
  channelId: string,
): readonly ThreadSummary[] {
  const deletedIds = new Set<string>();
  for (const del of deleteEvents) {
    if (del.kind !== DELETE_KIND) continue;
    for (const tag of del.tags) {
      if (tag[0] === "e" && tag[1]) deletedIds.add(tag[1]);
    }
  }

  const latestEdit = new Map<string, RelayEvent>();
  for (const edit of editEvents) {
    if (edit.kind !== EDIT_KIND) continue;
    const originalId = tagValue(edit, "e");
    if (!originalId) continue;
    const prev = latestEdit.get(originalId);
    if (!prev || compareEventsDesc(edit, prev) < 0) {
      latestEdit.set(originalId, edit);
    }
  }

  const byId = new Map<string, RelayEvent>();
  for (const event of rawMessages) {
    if (!MESSAGE_KINDS.includes(event.kind)) continue;
    if (deletedIds.has(event.id)) continue;
    if (tagValue(event, "h") !== channelId) continue;
    byId.set(event.id, event);
  }

  const contentOf = (event: RelayEvent) =>
    (latestEdit.get(event.id)?.content ?? event.content).trim();

  const repliesByRoot = new Map<string, RelayEvent[]>();
  for (const event of byId.values()) {
    const root = threadRootOf(event);
    if (!root) continue;
    if (tagValue(event, "buzz:copy-of")) continue;
    if (!contentOf(event)) continue;
    const list = repliesByRoot.get(root) ?? [];
    list.push(event);
    repliesByRoot.set(root, list);
  }

  const summaries: Array<ThreadSummary & { lastActivityMs: number }> = [];
  for (const [rootId, replies] of repliesByRoot.entries()) {
    replies.sort(compareEventsDesc);
    const latest = replies[0];
    if (!latest) continue;
    const rootEvent = byId.get(rootId);
    const rootContent = rootEvent ? contentOf(rootEvent) : "";
    const rootAuthor = rootEvent
      ? resolveEffectiveAuthor(rootEvent, latestEdit.get(rootEvent.id), session).name
      : "Thread";
    const latestAuthor = resolveEffectiveAuthor(
      latest,
      latestEdit.get(latest.id),
      session,
    ).name;
    const latestContent = contentOf(latest);

    summaries.push({
      channelId,
      threadId: rootId,
      rootAuthorName: rootAuthor,
      rootPreview: rootContent
        ? summarizeMessage(rootContent, 88)
        : summarizeMessage(latestContent, 88),
      latestAuthorName: latestAuthor,
      latestPreview: summarizeMessage(latestContent, 88),
      replyCount: replies.length,
      lastActivityAt: latest.created_at,
      lastActivityMs: eventMs(latest),
    });
  }

  summaries.sort(
    (a, b) => b.lastActivityMs - a.lastActivityMs || compareIds(b.threadId, a.threadId),
  );
  return summaries.map(({ lastActivityMs: _ms, ...summary }) => summary);
}

export async function loadChannelThreads(
  session: RelaySession,
  channelId: string,
  options?: Readonly<{ signal?: AbortSignal }>,
): Promise<readonly SwitchableTarget[]> {
  const signal = options?.signal;
  const events = await session.read(
    [
      { kinds: MESSAGE_KINDS, "#h": [channelId], limit: 200 },
      { kinds: [EDIT_KIND, DELETE_KIND], "#h": [channelId], limit: 150 },
    ],
    signal ? { signal } : undefined,
  );

  const rawMessages = events.filter((e) => MESSAGE_KINDS.includes(e.kind));
  const edits = events.filter((e) => e.kind === EDIT_KIND);
  const deletes = events.filter((e) => e.kind === DELETE_KIND);

  // Fetch any thread root messages that fell outside the 200-event window so titles are accurate.
  const presentIds = new Set(rawMessages.map((e) => e.id));
  const missingRootIds = [
    ...new Set(
      rawMessages
        .map((e) => threadRootOf(e))
        .filter((id): id is string => Boolean(id && !presentIds.has(id))),
    ),
  ].slice(0, 30);

  let allMessages = rawMessages;
  if (missingRootIds.length > 0) {
    try {
      const roots = await session.read(
        [{ ids: missingRootIds, kinds: MESSAGE_KINDS, "#h": [channelId], limit: missingRootIds.length }],
        signal ? { signal } : undefined,
      );
      allMessages = [...rawMessages, ...roots.filter((e) => MESSAGE_KINDS.includes(e.kind))];
    } catch {
      // Best-effort root lookup; fallback still shows latest reply preview.
    }
  }

  const threads = materializeChannelThreads(allMessages, edits, deletes, session, channelId);
  const channelList = session.channels?.list?.()?.channels ?? [];
  const currentChannel = channelList.find((c) => c.id === channelId);
  const currentLabel = channelDisplayName(currentChannel, channelId);

  const items: SwitchableTarget[] = [
    {
      kind: "channel-timeline",
      channelId,
      label: `${currentLabel} (main timeline)`,
      detail: "Top-level messages in this conversation",
      ...(currentChannel?.lastMessageAt ? { lastActivityAt: currentChannel.lastMessageAt } : {}),
    },
    ...threads.map(
      (thread): SwitchableTarget => ({
        kind: "thread",
        channelId,
        threadId: thread.threadId,
        label: thread.rootPreview,
        detail: `${thread.latestAuthorName}: ${thread.latestPreview}`,
        replyCount: thread.replyCount,
        lastActivityAt: thread.lastActivityAt,
      }),
    ),
  ];

  // Also offer other recent channels / Solo chats in the community.
  const otherChannels = channelList
    .filter((c) => c.id !== channelId && !c.archived && !c.system)
    .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
    .slice(0, 25);

  for (const ch of otherChannels) {
    items.push({
      kind: "other-channel",
      channelId: ch.id,
      label: channelDisplayName(ch, ch.id),
      detail: ch.solo ? "Solo chat" : ch.kind === "dm" ? "Direct message" : "Channel",
      ...(ch.lastMessageAt ? { lastActivityAt: ch.lastMessageAt } : {}),
    });
  }

  return items;
}

function channelDisplayName(
  channel: RelayChannelSummary | undefined,
  fallbackId: string,
): string {
  const name = channel?.name?.trim();
  if (name) return channel?.solo || channel?.kind === "dm" ? name : `#${name}`;
  return `#${fallbackId.slice(0, 12)}`;
}

/** Computes mention pubkeys when sending directly so agents in the conversation get woken. */
export function resolveReplyMentions(
  targetMessage: AnnotatableMessage | undefined,
  composerHandle: ComposerHandle | undefined,
  viewerPubkey: string | undefined,
): readonly string[] {
  const keys = new Set<string>();
  if (composerHandle) {
    for (const recipient of composerHandle.audienceRecipients) {
      if (HEX_64.test(recipient.pubkey)) keys.add(recipient.pubkey);
    }
    for (const recipient of composerHandle.recipients) {
      if (HEX_64.test(recipient.pubkey)) keys.add(recipient.pubkey);
    }
  }
  if (
    keys.size === 0 &&
    targetMessage?.isAgent &&
    targetMessage.authorId !== viewerPubkey &&
    HEX_64.test(targetMessage.authorId)
  ) {
    keys.add(targetMessage.authorId);
  }
  return [...keys];
}

export async function sendConsolidatedReply(
  session: RelaySession,
  target: ConversationTarget,
  content: string,
  mentions: readonly string[],
): Promise<string> {
  if (target.threadId) {
    return await session.messages.reply(
      target.channelId,
      target.threadId,
      content,
      mentions,
    );
  }
  return await session.messages.send(target.channelId, content, mentions);
}
