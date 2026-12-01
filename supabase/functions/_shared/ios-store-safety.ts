import type { SupabaseClient } from '@supabase/supabase-js';
import { iosStoreCharacter, iosStoreEditorialTextAllowed, iosStoreModerationVersion, iosStoreTextApproved, type StoreModerationResult } from '../../../packages/together-domain/src/ios-store-content.ts';
import { AppError } from './types.ts';

export const iosStoreTextPolicy = {
  contentRating: 'safe',
  visibilityScope: 'all',
  moderationVersion: iosStoreModerationVersion,
};

export function isIosStoreRequest(request: Request): boolean {
  return request.headers.get('x-kivelli-client-platform') === 'ios';
}

const unavailableIosEndpoints = new Set([
  'together-adult-asset',
  'together-adult-mode',
  'together-call',
  'together-creator',
  'together-debug',
  'together-introduction',
  'together-dialogue-suggestion',
  'together-scene-reaction',
  'together-scenario',
  'together-stories',
  'together-story-dialogue',
  'together-video-prices',
]);

export function enforceIosStoreEndpoint(request: Request): void {
  if (!isIosStoreRequest(request)) return;
  const endpoint = new URL(request.url).pathname.split('/').filter(Boolean).at(-1);
  if (endpoint && unavailableIosEndpoints.has(endpoint)) {
    throw new AppError('FORBIDDEN', 'This feature is unavailable in the iOS app.', 403);
  }
}

export function requireIosStoreText(result: StoreModerationResult): void {
  if (iosStoreTextApproved(result)) return;
  const unavailable = result.categories.includes('moderation/unavailable') || !Object.keys(result.categoryScores).length;
  throw new AppError(
    unavailable ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_CONTENT_BLOCKED',
    unavailable ? 'The safety check is unavailable. Please try again shortly.' : 'That message could not be sent. Try rephrasing it.',
    unavailable ? 503 : 422,
    unavailable,
  );
}

export function requireIosStoreCharacter(template: unknown): void {
  const item = record(template);
  if (item.creator_id || !iosStoreCharacter(item.slug) || !iosStoreEditorialTextAllowed(item.occupation, item.biography, item.description)) {
    throw new AppError('NOT_FOUND', 'This companion is unavailable in the iOS app.', 404);
  }
}

export async function requireIosStoreInstance(db: SupabaseClient, userId: string, instanceId: string): Promise<void> {
  const { data, error } = await db.from('together_character_instances')
    .select('together_character_templates(slug,creator_id,occupation,biography)')
    .eq('user_id', userId).eq('id', instanceId).maybeSingle();
  if (error) throw new AppError('INTERNAL_ERROR', 'The companion could not be checked.', 503, true);
  requireIosStoreCharacter(data?.together_character_templates);
}

export async function requireIosStoreTemplate(db: SupabaseClient, templateId: string): Promise<void> {
  const { data, error } = await db.from('together_character_templates').select('slug,creator_id,occupation,biography')
    .eq('id', templateId).eq('published', true).maybeSingle();
  if (error) throw new AppError('INTERNAL_ERROR', 'The companion could not be checked.', 503, true);
  requireIosStoreCharacter(data);
}

export async function requireIosStoreConversation(db: SupabaseClient, userId: string, conversationId: string): Promise<void> {
  const { data, error } = await db.from('together_conversations').select('character_instance_id,kind')
    .eq('id', conversationId).eq('user_id', userId).maybeSingle();
  if (error) throw new AppError('INTERNAL_ERROR', 'The chat could not be checked.', 503, true);
  if (!data) throw new AppError('NOT_FOUND', 'That chat is unavailable.', 404);
  if (data.kind !== 'group') return requireIosStoreInstance(db, userId, data.character_instance_id);

  const { data: participants, error: rosterError } = await db.from('together_conversation_participants')
    .select('character_instance_id').eq('conversation_id', conversationId).is('left_at', null);
  if (rosterError) throw new AppError('INTERNAL_ERROR', 'The group could not be checked.', 503, true);
  for (const participant of participants ?? []) await requireIosStoreInstance(db, userId, participant.character_instance_id);
}

export async function filterIosStoreConversations<T extends { id: string; character_instance_id?: string | null; kind?: string }>(
  db: SupabaseClient, userId: string, conversations: T[],
): Promise<T[]> {
  const groupIds = conversations.filter(row => row.kind === 'group').map(row => row.id);
  const [instances, participants] = await Promise.all([
    db.from('together_character_instances').select('id,together_character_templates(slug,creator_id)').eq('user_id', userId),
    groupIds.length
      ? db.from('together_conversation_participants').select('conversation_id,character_instance_id')
        .eq('user_id', userId).in('conversation_id', groupIds).is('left_at', null)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (instances.error || participants.error) throw new AppError('INTERNAL_ERROR', 'The chat list could not be checked.', 503, true);
  const approvedIds = new Set((instances.data ?? []).filter(row => {
    const template = record(row.together_character_templates);
    return !template.creator_id && iosStoreCharacter(template.slug);
  }).map(row => row.id));
  return conversations.filter(row => {
    if (row.kind !== 'group') return approvedIds.has(row.character_instance_id);
    const roster = (participants.data ?? []).filter(member => member.conversation_id === row.id);
    return roster.length > 0 && roster.every(member => approvedIds.has(member.character_instance_id));
  });
}

function record(value: unknown): Record<string, unknown> {
  const item = Array.isArray(value) ? value[0] : value;
  return item && typeof item === 'object' ? item as Record<string, unknown> : {};
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function publicTemplate(value: unknown): Record<string, unknown> | null {
  const item = record(value);
  const approved = iosStoreCharacter(item.slug);
  if (!approved || item.creator_id || !iosStoreEditorialTextAllowed(item.occupation, item.biography, item.description)) return null;
  const { id, name, slug, age, occupation, can_be_selected, can_be_romanced, character_role, relationship_goal, public_handle } = item;
  const version = record(item.together_character_versions);
  return {
    id, name, slug, age, occupation, can_be_selected, can_be_romanced, character_role, relationship_goal, public_handle,
    biography: approved.biography,
    discovery_metadata: { residentWorldSlug: approved.world },
    ...(version.id ? { together_character_versions: publicVersion(version) } : {}),
  };
}

function publicVersion(value: unknown) {
  const version = record(value);
  return { id: version.id, version: version.version, portrait_asset_key: '', interests: [], personality_config: {} };
}

export function projectIosStoreSnapshot(snapshot: Record<string, unknown>): Record<string, unknown> {
  const characters = rows(snapshot.characters).flatMap(instance => {
    const template = publicTemplate(instance.together_character_templates);
    if (!template) return [];
    return [{
      ...instance,
      metadata: {},
      current_activity: iosStoreEditorialTextAllowed(instance.current_activity) ? instance.current_activity : 'Taking a break',
      together_character_templates: template,
      together_character_versions: publicVersion(instance.together_character_versions),
    }];
  });
  const discoverable = rows(snapshot.discoverableCharacters).map(publicTemplate).filter(item => item !== null);
  const templateIds = new Set([...discoverable.map(item => item.id), ...characters.map(item => item.together_character_templates.id)]);
  const instanceIds = new Set(characters.map(item => record(item).id));
  const versionIds = new Set(characters.map(item => item.together_character_versions.id));
  const profile = record(snapshot.profile);
  const active = instanceIds.has(profile.active_companion_instance_id) ? profile.active_companion_instance_id : null;
  const homeRows = rows(snapshot.characterHomes).filter(row => versionIds.has(row.character_version_id));
  const homeIds = new Set(homeRows.map(row => row.id));
  const hasCompanion = (row: Record<string, unknown>) => instanceIds.has(row.character_instance_id);
  return {
    ...snapshot,
    ...(snapshot.profile ? { profile: { ...profile, active_companion_instance_id: active, avatar_path: null } } : {}),
    characters,
    discoverableCharacters: discoverable,
    characterWorldPresence: rows(snapshot.characterWorldPresence).filter(item => templateIds.has(item.character_template_id)),
    favoriteCharacterTemplateIds: (Array.isArray(snapshot.favoriteCharacterTemplateIds) ? snapshot.favoriteCharacterTemplateIds : []).filter(id => templateIds.has(id)),
    ...(snapshot.conversations ? { conversations: rows(snapshot.conversations).filter(hasCompanion).map(projectIosStoreConversation) } : {}),
    ...(snapshot.characterHomes ? { characterHomes: homeRows } : {}),
    ...(snapshot.relationships ? { relationships: rows(snapshot.relationships).filter(hasCompanion) } : {}),
    ...(snapshot.sharedPlans ? { sharedPlans: rows(snapshot.sharedPlans).filter(hasCompanion) } : {}),
    ...(snapshot.schedules ? { schedules: rows(snapshot.schedules).filter(row => versionIds.has(row.character_version_id)) } : {}),
    locations: rows(snapshot.locations).filter(row =>
      (!row.owner_user_id || homeIds.has(row.character_home_id)) && iosStoreEditorialTextAllowed(row.name, row.description, row.category)
    ).map(row => ({ ...row, possible_activities: rowsOrValues(row.possible_activities), canonical_lore: undefined })),
    lifeEvents: rows(snapshot.lifeEvents).filter(row => hasCompanion(row) && iosStoreEditorialTextAllowed(row.title, row.narrative_summary)),
    ...(snapshot.generatedMedia ? { generatedMedia: [] } : {}),
    ...(snapshot.moments ? { moments: [] } : {}),
    ...(snapshot.openThreads ? { openThreads: [] } : {}),
    ...(snapshot.memories ? { memories: [] } : {}),
    ...(snapshot.storyArcs ? { storyArcs: [] } : {}),
    ...(snapshot.proactiveMessages ? { proactiveMessages: [] } : {}),
    ...(snapshot.experienceCapabilities ? { experienceCapabilities: { ...record(snapshot.experienceCapabilities), liveVoiceCalls: false, userImageUploads: false, visionUnderstanding: false, contextualVideos: false } } : {}),
  };
}

function rowsOrValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string =>
    typeof item === 'string' && iosStoreEditorialTextAllowed(item)
  ) : [];
}

export function projectIosStoreConversation(row: Record<string, unknown>): Record<string, unknown> {
  const { canonical_context: _canonical, safe_context: _safe, ...visible } = row;
  const metadata = record(row.metadata);
  const chatPreferences = record(metadata.chatPreferences);
  return {
    ...visible,
    title: null, summary: null, last_message_preview: null, last_message_attachment_kind: null,
    metadata: {
      ...(typeof metadata.branchId === 'string' ? { branchId: metadata.branchId } : {}),
      chatPreferences: {
        responseStyle: chatPreferences.responseStyle,
        textSize: chatPreferences.textSize,
        contentMode: 'romance',
      },
    },
  };
}
