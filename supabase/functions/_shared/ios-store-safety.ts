import type { SupabaseClient } from '@supabase/supabase-js';
import { iosStoreCharacter, iosStoreEditorialTextAllowed, iosStoreModerationVersion, iosStoreTextApproved, type StoreModerationResult } from '../../../packages/together-domain/src/ios-store-content.ts';
import { iosStorePlaceAllowed, iosStorePlaceBlocked, iosStorePlaceTextAllowed } from '../../../packages/together-domain/src/ios-store-places.ts';
import { AppError } from './types.ts';
import type { PlaceContext } from './together-place.ts';

export const iosStoreTextPolicy = {
  contentRating: 'safe',
  visibilityScope: 'all',
  moderationVersion: iosStoreModerationVersion,
};

export function isIosStoreRequest(request: Request): boolean {
  return request.headers.get('x-kivelli-client-platform') === 'ios';
}

export function iosStoreRequestCatalog(request: Request): string {
  return request.headers.get('x-kivelli-ios-catalog') ?? '';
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

/** Existing iOS clients still check for active stories when opening a chat. */
export function useEmptyIosStoreScenarioList(request: Request, action: string): boolean {
  if (!isIosStoreRequest(request)) return false;
  if (request.method === 'POST' && action === 'list') return true;
  throw new AppError('FORBIDDEN', 'This feature is unavailable in the iOS app.', 403);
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
  if (item.creator_id || !iosStoreCharacter(item.slug) || !iosStorePlaceTextAllowed(item.occupation, item.biography, item.description)) {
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

export const iosStorePlaceColumns = 'id,slug,name,description,category,possible_activities,owner_user_id,character_home_id';

export function iosStoreLocationRowAllowed(row: Record<string, unknown>, homeOwnerId?: string): boolean {
  const owner = row.owner_user_id;
  return (!owner || (owner === homeOwnerId && Boolean(row.character_home_id))) && iosStorePlaceAllowed(row);
}

export async function requireIosStorePlace(db: SupabaseClient, locationId: string, homeOwnerId?: string): Promise<void> {
  const { data, error } = await db.from('together_locations').select(iosStorePlaceColumns)
    .eq('id', locationId).is('archived_at', null).maybeSingle();
  if (error) throw new AppError('INTERNAL_ERROR', 'That place could not be checked.', 503, true);
  if (!data || !iosStoreLocationRowAllowed(data, homeOwnerId)) {
    throw new AppError('NOT_FOUND', 'That place is unavailable.', 404);
  }
}

export function projectIosStoreHome<T extends { personal_details?: unknown; district_anchor_location_id?: unknown }>(home: T) {
  return {
    ...home,
    district_anchor_location_id: iosStorePlaceBlocked(home.district_anchor_location_id) ? null : home.district_anchor_location_id,
    personal_details: rows(home.personal_details).filter(item =>
      typeof item.description === 'string' && iosStorePlaceTextAllowed(item.description)
    ).map(item => ({ id: item.id, description: item.description })),
  };
}

export function projectIosStorePlaceContext(place: PlaceContext): PlaceContext {
  const { aiLore: _aiLore, lore, ...location } = place.location;
  const ancestry = place.ancestry.filter(iosStorePlaceAllowed)
    .map(({ lore: _lore, ...item }) => ({ ...item, visualContext: {} }));
  const publicDistrict = <T extends NonNullable<PlaceContext['district']>>(item: T) =>
    ({ ...item, visualContext: {}, lore: {} });
  const district = place.district && iosStorePlaceAllowed(place.district) ? publicDistrict(place.district) : undefined;
  return {
    ...place,
    location: {
      ...location,
      visualContext: {},
      lore: Object.fromEntries(Object.entries(lore).filter(([, value]) =>
        typeof value === 'string' && iosStorePlaceTextAllowed(value)
      )),
    },
    ancestry,
    district,
    adjacentDistricts: place.adjacentDistricts?.filter(iosStorePlaceAllowed).map(publicDistrict),
    nearby: place.nearby.filter(iosStorePlaceAllowed),
    path: [place.world.name, ...ancestry.map(item => item.name), location.name].join(' → '),
  };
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
  db: SupabaseClient, userId: string, conversations: T[], catalogRevision: string,
): Promise<T[]> {
  const groupIds = conversations.filter(row => row.kind === 'group').map(row => row.id);
  const [instances, participants] = await Promise.all([
    db.from('together_character_instances').select('id,together_character_templates(slug,creator_id,occupation,biography)').eq('user_id', userId),
    groupIds.length
      ? db.from('together_conversation_participants').select('conversation_id,character_instance_id')
        .eq('user_id', userId).in('conversation_id', groupIds).is('left_at', null)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (instances.error || participants.error) throw new AppError('INTERNAL_ERROR', 'The chat list could not be checked.', 503, true);
  const approvedIds = new Set((instances.data ?? []).filter(row => {
    const template = record(row.together_character_templates);
    return !template.creator_id && iosStoreCharacter(template.slug, catalogRevision)
      && iosStorePlaceTextAllowed(template.occupation, template.biography);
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

function publicTemplate(value: unknown, catalogRevision?: string): Record<string, unknown> | null {
  const item = record(value);
  const approved = iosStoreCharacter(item.slug, catalogRevision);
  if (!approved || item.creator_id || !iosStorePlaceTextAllowed(item.occupation, item.biography, item.description)) return null;
  const { id, name, slug, age, can_be_selected, can_be_romanced, character_role, relationship_goal, public_handle } = item;
  const version = record(item.together_character_versions);
  const meeting = record(item.first_meeting);
  const locationId = meeting.location_id ?? meeting.locationId;
  const discovery = record(item.discovery_metadata);
  return {
    id, name, slug, age, can_be_selected, can_be_romanced, character_role, public_handle,
    relationship_goal: iosStorePlaceTextAllowed(relationship_goal) ? relationship_goal : null,
    occupation: approved.occupation,
    biography: approved.biography,
    discovery_metadata: {
      residentWorldSlug: approved.world,
      featured: discovery.featured === true,
      gender: ['female', 'male', 'nonbinary'].includes(String(discovery.gender)) ? discovery.gender : undefined,
    },
    ...(typeof locationId === 'string' && !iosStorePlaceBlocked(locationId) ? { first_meeting: { location_id: locationId, world_id: meeting.world_id } } : {}),
    ...(version.id ? { together_character_versions: publicVersion(version) } : {}),
  };
}

function publicVersion(value: unknown) {
  const version = record(value);
  const pronouns = typeof version.pronouns === 'string' && /^(?:she\s*\/\s*her|he\s*\/\s*him|they\s*\/\s*them)$/i.test(version.pronouns)
    ? version.pronouns : undefined;
  return { id: version.id, version: version.version, portrait_asset_key: '', interests: [], personality_config: {}, pronouns };
}

export function iosStoreScheduleAllowed(row: Record<string, unknown>): boolean {
  const metadata = record(row.metadata);
  return !iosStorePlaceBlocked(row.location_id) &&
    iosStorePlaceTextAllowed(row.activity, row.title, metadata.activityLabel, metadata.displayLocation);
}

export function projectIosStorePresence(data: Record<string, unknown>, catalogRevision?: string): Record<string, unknown> {
  const character = record(data.character);
  const blockedLocation = iosStorePlaceBlocked(character.current_location_id);
  return {
    ...data,
    character: {
      ...character,
      current_location_id: blockedLocation ? null : character.current_location_id,
      current_activity: !blockedLocation && iosStorePlaceTextAllowed(character.current_activity) ? character.current_activity : 'Taking a break',
      metadata: {},
      together_character_templates: publicTemplate(character.together_character_templates, catalogRevision),
      together_character_versions: publicVersion(character.together_character_versions),
    },
    scheduleEvents: rows(data.scheduleEvents).filter(iosStoreScheduleAllowed),
    sceneSessions: rows(data.sceneSessions).filter(row => !iosStorePlaceBlocked(row.location_id)),
  };
}

export function projectIosStoreSnapshot(snapshot: Record<string, unknown>, catalogRevision?: string): Record<string, unknown> {
  const characters = rows(snapshot.characters).flatMap(instance => {
    const template = publicTemplate(instance.together_character_templates, catalogRevision);
    if (!template) return [];
    return [{
      ...instance,
      metadata: {},
      current_activity: iosStoreEditorialTextAllowed(instance.current_activity) ? instance.current_activity : 'Taking a break',
      together_character_templates: template,
      together_character_versions: publicVersion(instance.together_character_versions),
    }];
  });
  const discoverable = rows(snapshot.discoverableCharacters).map(item => publicTemplate(item, catalogRevision)).filter(item => item !== null);
  const templateIds = new Set([...discoverable.map(item => item.id), ...characters.map(item => item.together_character_templates.id)]);
  const instanceIds = new Set(characters.map(item => record(item).id));
  const versionIds = new Set(characters.map(item => item.together_character_versions.id));
  const profile = record(snapshot.profile);
  const active = instanceIds.has(profile.active_companion_instance_id) ? profile.active_companion_instance_id : null;
  const homeRows = rows(snapshot.characterHomes).filter(row =>
    versionIds.has(row.character_version_id) && iosStorePlaceAllowed(row)
  );
  const homeIds = new Set(homeRows.map(row => row.id));
  const hasCompanion = (row: Record<string, unknown>) => instanceIds.has(row.character_instance_id);
  const locations = rows(snapshot.locations).filter(row =>
    (!row.owner_user_id || homeIds.has(row.character_home_id)) && iosStorePlaceAllowed(row)
  );
  const locationIds = new Set(locations.map(row => row.id));
  const visibleLocation = (row: Record<string, unknown>) => !row.location_id || locationIds.has(row.location_id);
  const currentPlace = snapshot.currentPlaceContext as PlaceContext | null | undefined;
  return {
    ...snapshot,
    ...(snapshot.profile ? { profile: { ...profile, active_companion_instance_id: active, avatar_path: null } } : {}),
    characters: characters.map(row => {
      const location = record(row).current_location_id;
      return location && !locationIds.has(location)
        ? { ...row, current_location_id: null, current_activity: 'Taking a break' }
        : row;
    }),
    discoverableCharacters: discoverable,
    characterWorldPresence: rows(snapshot.characterWorldPresence).filter(item => templateIds.has(item.character_template_id)),
    favoriteCharacterTemplateIds: (Array.isArray(snapshot.favoriteCharacterTemplateIds) ? snapshot.favoriteCharacterTemplateIds : []).filter(id => templateIds.has(id)),
    ...(snapshot.conversations ? { conversations: rows(snapshot.conversations).filter(hasCompanion).map(projectIosStoreConversation) } : {}),
    ...(snapshot.characterHomes ? { characterHomes: homeRows.map(row => projectIosStoreHome({
      ...row, personal_details: row.personal_details, district_anchor_location_id: row.district_anchor_location_id,
    })) } : {}),
    ...(snapshot.relationships ? { relationships: rows(snapshot.relationships).filter(hasCompanion) } : {}),
    ...(snapshot.sharedPlans ? { sharedPlans: rows(snapshot.sharedPlans).filter(row => hasCompanion(row) && visibleLocation(row)
      && iosStorePlaceTextAllowed(row.title, row.activity_key, row.note)) } : {}),
    ...(snapshot.schedules ? { schedules: rows(snapshot.schedules).filter(row => versionIds.has(row.character_version_id)
      && visibleLocation(row) && iosStoreScheduleAllowed(row)) } : {}),
    ...(snapshot.scheduleEvents ? { scheduleEvents: rows(snapshot.scheduleEvents).filter(row => hasCompanion(row)
      && visibleLocation(row) && iosStoreScheduleAllowed(row)) } : {}),
    ...(snapshot.currentPlaceContext !== undefined ? { currentPlaceContext: currentPlace?.location && active
      && (currentPlace.location.virtualType === 'character_home' || locationIds.has(currentPlace.location.id)) && iosStorePlaceAllowed(currentPlace.location)
      ? projectIosStorePlaceContext(currentPlace) : null } : {}),
    ...(snapshot.relationshipPlaces ? { relationshipPlaces: rows(snapshot.relationshipPlaces).filter(row => hasCompanion(row) && visibleLocation(row)) } : {}),
    ...(snapshot.characterPlaceProfiles ? { characterPlaceProfiles: rows(snapshot.characterPlaceProfiles).filter(row =>
      versionIds.has(row.character_version_id) && visibleLocation(row) && iosStorePlaceTextAllowed(row.summary)
    ) } : {}),
    ...(snapshot.sceneSessions ? { sceneSessions: rows(snapshot.sceneSessions).filter(row => hasCompanion(row) && visibleLocation(row)) } : {}),
    ...(snapshot.dates ? { dates: rows(snapshot.dates).filter(row => hasCompanion(row) && visibleLocation(record(row.together_date_templates))) } : {}),
    ...(snapshot.conversationEvents ? { conversationEvents: rows(snapshot.conversationEvents).filter(row => {
      const item = record(row.metadata);
      return (!item.locationId || locationIds.has(item.locationId)) && iosStorePlaceTextAllowed(item.location, item.title, item.activityKey);
    }) } : {}),
    ...(snapshot.conversationActions ? { conversationActions: rows(snapshot.conversationActions).filter(row => {
      const item = record(row.payload);
      const location = item.proposedLocationId ?? item.locationId;
      return (!location || locationIds.has(location)) && iosStorePlaceTextAllowed(item.title, item.activityKey, item.proposedActivityKey);
    }) } : {}),
    locations: locations.map(row => ({
      ...row,
      parent_location_id: locationIds.has(row.parent_location_id) ? row.parent_location_id : null,
      metadata: { ...record(row.metadata), tags: rowsOrValues(record(row.metadata).tags) },
      canonical_lore: undefined,
      canonical_visual_context: undefined,
    })),
    lifeEvents: rows(snapshot.lifeEvents).filter(row =>
      hasCompanion(row) && visibleLocation(row) && iosStoreEditorialTextAllowed(row.title, row.narrative_summary)
    ),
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
    typeof item === 'string' && iosStorePlaceTextAllowed(item)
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
