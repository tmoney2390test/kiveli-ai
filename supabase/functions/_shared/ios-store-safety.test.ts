import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { iosStoreEditorialTextAllowed, iosStoreImageApproved, iosStoreModerationVersion, iosStoreTextApproved } from '../../../packages/together-domain/src/ios-store-content.ts';
import { enforceIosStoreEndpoint, projectIosStoreSnapshot, requireIosStoreCharacter, requireIosStoreText } from './ios-store-safety.ts';
import { projectConversationRows } from './content-projection.ts';
import { AppError } from './types.ts';

const clearScores = {
  sexual: 0.01, 'sexual/minors': 0, 'violence/graphic': 0.01, hate: 0.01,
  'harassment/threatening': 0, 'self-harm/instructions': 0, 'illicit/violent': 0,
};
const allowed = { allowed: true, flagged: false, categories: [], categoryScores: clearScores };

Deno.test('iOS requires a valid moderation result before text is accepted', () => {
  assertEquals(iosStoreTextApproved(allowed), true);
  for (const result of [
    { ...allowed, flagged: true },
    { ...allowed, categories: ['moderation/unavailable'], categoryScores: {} },
    { ...allowed, categoryScores: { ...clearScores, sexual: 0.12 } },
    { ...allowed, categoryScores: { ...clearScores, hate: NaN } },
  ]) {
    assertEquals(iosStoreTextApproved(result), false);
    assertThrows(() => requireIosStoreText(result), AppError);
  }
});

Deno.test('an iOS history never returns a legacy bridge, attachment or adult-approved row', () => {
  const source = [
    { id: '1', role: 'assistant', content: 'Old web message', safe_bridge: 'Unreviewed bridge', content_rating: 'safe', visibility_scope: 'all', moderation_status: 'approved' },
    { id: '2', role: 'assistant', content: 'Can you see the stars?', content_rating: 'safe', visibility_scope: 'all', moderation_status: 'approved', moderation_version: iosStoreModerationVersion, attachments: [{ signed_url: 'private' }] },
    { id: '3', role: 'assistant', content: 'Adult conversation', content_rating: 'explicit', visibility_scope: 'web_adult', moderation_status: 'approved', moderation_version: 'private-adult-text-v1' },
  ];
  const rows = projectConversationRows(source, { authorizedWebAdult: true, authorizedPrivateAdultText: true, iosStore: true });
  assertEquals(rows.map(row => row.id), ['bridge-1-1', '2', 'bridge-3-3']);
  assertEquals(rows[1]?.attachments, []);
  assertEquals(JSON.stringify(rows).includes('Unreviewed bridge'), false);
  assertEquals(projectConversationRows(source, true), source);
});

Deno.test('a reviewed name does not allow an adult occupation or a custom creation into iOS discovery', () => {
  const hana = { id: 'h', slug: 'hana-petrov', occupation: 'Researcher', biography: 'Research scientist' };
  const unsafeOccupation = { ...hana, id: 's', slug: 'sofia-bellini', occupation: 'Sex worker' };
  const custom = { ...hana, id: 'c', creator_id: 'user' };
  const unreviewed = { id: 'u', slug: 'unreviewed-character', occupation: 'Painter' };
  const snapshot = { discoverableCharacters: [hana, unsafeOccupation, custom, unreviewed], characters: [],
    locations: [{ id: 'place', name: 'Observatory', possible_activities: ['Look at the stars', 'Visit the brothel'] }] };
  const projected = projectIosStoreSnapshot(snapshot);
  assertEquals((projected.discoverableCharacters as Record<string, unknown>[]).map(row => row.id), ['h']);
  assertEquals((projected.locations as Record<string, unknown>[])[0]?.possible_activities, ['Look at the stars']);
  assertThrows(() => requireIosStoreCharacter(unsafeOccupation), AppError);
  assertThrows(() => requireIosStoreCharacter(custom), AppError);
  assertEquals(iosStoreEditorialTextAllowed('A cafe under the stars'), true);
});

Deno.test('a ready iOS portrait must have its own image approval', () => {
  const image = { media_type: 'image', content_level: 'standard', visibility_scope: 'all', content_rating: 'safe' };
  assertEquals(iosStoreImageApproved(image), false);
  assertEquals(iosStoreImageApproved({ ...image, moderation_version: 'ios-store-image-v1' }), true);
  assertEquals(iosStoreImageApproved({ ...image, moderation_version: 'ios-store-image-v1', media_type: 'video' }), false);
});

Deno.test('the runtime guard closes restricted iOS endpoints and preserves the web endpoints', () => {
  const url = 'https://example.supabase.co/functions/v1/together-creator';
  assertThrows(() => enforceIosStoreEndpoint(new Request(url, { headers: { 'x-kivelli-client-platform': 'ios' } })), AppError);
  enforceIosStoreEndpoint(new Request(url));
  enforceIosStoreEndpoint(new Request('https://example.supabase.co/together-world-pulse', { headers: { 'x-kivelli-client-platform': 'ios' } }));
});
