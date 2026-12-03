import type { Message } from "../types";
import { messageRewriteVersion } from '@together/domain/src/message-rewrite';

/**
 * Reconciles optimistic, realtime, replayed, and canonical message copies.
 * Server IDs win, while request/response keys prevent the same logical message
 * from surviving under two different local identities.
 */
export function reconcileMessages(
  current: Message[],
  incoming: Message[],
  removeIds: string[] = [],
): Message[] {
  const removed = new Set(removeIds);
  // A freshly loaded greeting supersedes the old notice for that exact row.
  // A notice covering more than one message still applies to the others.
  const openingNotices = new Set(incoming
    .filter((message) => message.role === 'assistant' && message.provider_metadata?.systemEvent === 'conversation_opening')
    .map((message) => `${message.conversation_id}:bridge-${message.id}-${message.id}`));
  const result = current.filter((message) => !removed.has(message.id)
    && !(message.role === 'system' && message.provider_metadata?.systemEvent === 'restricted_bridge'
      && openingNotices.has(`${message.conversation_id}:${message.id}`)));
  for (const message of incoming) {
    const index = result.findIndex((candidate) => sameLogicalMessage(candidate, message));
    if (index >= 0) {
      const existing = result[index]!;
      // Cached pages may arrive after a rewrite/restore. Never restore an older
      // revision, even when the newly revised reply is shorter.
      if(existing.id===message.id&&messageRewriteVersion(existing)>messageRewriteVersion(message))continue;
      // A late component update or restored optimistic cache must never
      // downgrade an already-persisted row back to pending/failed. This race is
      // common when switching chats while the stream's canonical user row is
      // arriving. Server identity and state always win.
      result[index] = message.id.startsWith("local-") && !existing.id.startsWith("local-")
        ? existing
        : existing.id === message.id
          ? { ...existing, ...message }
          : message;
    }
    else result.push(message);
  }
  result.sort(compareMessages);
  // Repeated focus/realtime reads should not remount unchanged rows or relayout the list.
  for (let index = 0; index < result.length; index++) {
    const previous = current[index], next = result[index];
    if (previous && next && previous !== next && previous.id === next.id && JSON.stringify(previous) === JSON.stringify(next)) result[index] = previous;
  }
  return result.length === current.length && result.every((message, index) => message === current[index]) ? current : result;
}

export function sameLogicalMessage(left: Message, right: Message): boolean {
  if (left.id === right.id) return true;
  if (left.conversation_id !== right.conversation_id || left.role !== right.role) return false;
  if (left.client_request_id && right.client_request_id) {
    return left.client_request_id === right.client_request_id;
  }
  if (left.response_key && right.response_key) {
    return left.response_key === right.response_key;
  }
  return false;
}

/** Keep an outgoing bubble mounted when its temporary ID becomes a server ID. */
export function messageRenderKey(message: Pick<Message, 'id' | 'conversation_id' | 'role' | 'client_request_id'>): string {
  return message.role === 'user' && message.client_request_id
    ? `${message.conversation_id}:user-request:${message.client_request_id}`
    : `${message.conversation_id}:message:${message.id}`;
}

function compareMessages(left: Message, right: Message): number {
  const leftSequence = left.conversation_sequence;
  const rightSequence = right.conversation_sequence;
  if (leftSequence != null && rightSequence != null && leftSequence !== rightSequence) {
    return leftSequence - rightSequence;
  }
  const time = new Date(left.created_at).getTime() - new Date(right.created_at).getTime();
  return time || left.id.localeCompare(right.id);
}
