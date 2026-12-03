import type { SupabaseClient } from '@supabase/supabase-js';
import { iosStoreTextPolicy } from './ios-store-safety.ts';
import { AppError } from './types.ts';

export function firstMeetingOpening(meeting: Record<string, unknown>): string | null {
  for (const value of [meeting.opening_line, meeting.openingLine]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

const freshOpening = "I'm here. What's on your mind?";
const fallbackOpening = "It's good to meet you. What brings you here?";

export type ConversationOpeningKind = 'fresh' | 'first_meeting';

function reviewedOpening(kind: ConversationOpeningKind): string {
  return kind === 'fresh' ? freshOpening : fallbackOpening;
}

export function legacyIosOpeningKind(conversation: Record<string, unknown>): ConversationOpeningKind | undefined {
  const metadata = conversation.metadata as Record<string, unknown> | null;
  if (metadata?.branchId || !['direct', 'first_meeting'].includes(String(conversation.kind))) return undefined;
  return metadata?.freshChatRequestId ? 'fresh' : 'first_meeting';
}

/** Earlier opener rows predate iOS approval. Supply only the fixed greeting in their place. */
export function projectLegacyIosOpening(row: Record<string, unknown>, kind: ConversationOpeningKind): Record<string, unknown> {
  if (row.conversation_sequence !== 1 || row.role !== 'assistant' || row.delivery_status !== 'complete'
    || row.moderation_status !== 'approved' || row.content_rating !== 'safe' || row.visibility_scope !== 'all'
    || row.moderation_version !== 'server-policy-v1' || row.reply_to_message_id || row.safe_bridge
    || !row.provider_metadata || typeof row.provider_metadata !== 'object' || Array.isArray(row.provider_metadata)
    || Object.keys(row.provider_metadata).length
    || (Array.isArray(row.together_conversation_attachments) && row.together_conversation_attachments.length)
    || (Array.isArray(row.attachments) && row.attachments.length)) return row;

  return {
    id: row.id, conversation_id: row.conversation_id, conversation_sequence: row.conversation_sequence,
    character_instance_id: row.character_instance_id, role: 'assistant', content: reviewedOpening(kind),
    delivery_status: 'complete', moderation_status: 'approved', content_rating: iosStoreTextPolicy.contentRating,
    visibility_scope: iosStoreTextPolicy.visibilityScope, moderation_version: iosStoreTextPolicy.moderationVersion,
    provider_metadata: { systemEvent: 'conversation_opening' },
    created_at: row.created_at, updated_at: row.updated_at,
    together_message_reactions: [],
  };
}

export async function ensureConversationOpener(input: {
  db: SupabaseClient;
  userId: string;
  conversation: Record<string, unknown>;
  characterInstanceId: string;
  meeting?: Record<string, unknown>;
  iosStore?: boolean;
}): Promise<boolean> {
  const { db, userId, conversation, characterInstanceId } = input;
  const metadata = conversation.metadata as Record<string, unknown> | null;
  if (metadata?.branchId) return false;
  const conversationId = String(conversation.id);
  const existing = await db.from('together_messages').select('id').eq('conversation_id', conversationId).eq('user_id', userId).limit(1);
  if (existing.error) throw new AppError('INTERNAL_ERROR', 'This conversation could not be opened. Please try again.', 500, true);
  if (existing.data?.length) return false;

  const isFresh = Boolean(metadata?.freshChatRequestId);
  let meeting = input.meeting;
  if (!input.iosStore && !isFresh && !meeting) {
    const instance = await db.from('together_character_instances')
      .select('character_template_id').eq('id', characterInstanceId).eq('user_id', userId).maybeSingle();
    if (instance.error || !instance.data) throw new AppError('INTERNAL_ERROR', 'This companion could not be loaded. Please try again.', 500, true);
    const template = await db.from('together_character_templates')
      .select('first_meeting').eq('id', instance.data.character_template_id).maybeSingle();
    if (template.error || !template.data) throw new AppError('INTERNAL_ERROR', 'This companion could not be loaded. Please try again.', 500, true);
    meeting = (template.data.first_meeting ?? {}) as Record<string, unknown>;
  }
  const content = input.iosStore || isFresh
    ? reviewedOpening(isFresh ? 'fresh' : 'first_meeting')
    : firstMeetingOpening(meeting ?? {}) ?? fallbackOpening;
  const inserted = await db.from('together_messages').insert({
    conversation_id: conversationId, user_id: userId, character_instance_id: characterInstanceId,
    role: 'assistant', content, delivery_status: 'complete',
    // The database derives the stored policy fields from this metadata.
    ...(input.iosStore ? {
      moderation_status: 'approved',
      provider_metadata: { ...iosStoreTextPolicy, systemEvent: 'conversation_opening' },
    } : {}),
  });
  if (inserted.error) throw new AppError('INTERNAL_ERROR', 'The companion’s opening message could not be sent. Please try again.', 500, true);
  return true;
}
