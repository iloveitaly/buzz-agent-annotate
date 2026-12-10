// Reads conversation/thread messages from the Buzz relay and sends consolidated replies.
import type { RelayEvent, RelaySession } from "./buzz-types";
import type { ComposerHandle, ConversationTarget } from "./composer-bridge";
import type { AnnotatableMessage } from "./model";

const HEX_64 = /^[0-9a-f]{64}$/;
const MESSAGE_KINDS = [9, 40002];
const EDIT_KIND = 40003;
const DELETE_KIND = 5;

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
    if (!prev || edit.created_at >= prev.created_at) {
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

    const { name, isAgent } = resolveAuthorName(session, event.pubkey);
    filtered.push({
      id: event.id,
      channelId: target.channelId,
      ...(target.threadId ? { threadRootId: target.threadId } : {}),
      authorId: event.pubkey,
      authorName: name,
      isAgent,
      createdAt: event.created_at,
      content,
    });
  }

  // Newest first (index 0 = last message in the thread or channel).
  filtered.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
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
