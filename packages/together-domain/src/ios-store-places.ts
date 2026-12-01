import { iosStoreEditorialTextAllowed } from './ios-store-content.ts';

/** Published venues excluded following an editorial review of the complete place copy. */
const blockedPlaces: ReadonlyArray<readonly [id: string, slug: string]> = [
  ['604a7a05-0d7e-5ea2-9357-1e9953bf3bd1', 'lantern-row'],
  ['2a000000-0000-4000-8000-000000000201', 'red-hour'],
  ['27000000-0000-4000-8000-000000000051', 'circolo-nove'],
  ['28000000-0000-4000-8000-000000000018', 'ghost-line'],
  ['28000000-0000-4000-8000-000000000008', 'maison-vice'],
  ['28000000-0000-4000-8000-000000000017', 'scarlet-garden'],
  ['2c000000-0000-4000-8000-000000000049', 'quiet-orbit'],
  ['2d000000-0000-4000-8000-000000000012', 'blackglass-baths'],
  ['2d000000-0000-4000-8000-000000000026', 'crimson-veil'],
  ['2d000000-0000-4000-8000-000000000001', 'crownspire'],
  ['2d000000-0000-4000-8000-000000000020', 'deepnail-mines'],
  ['2d000000-0000-4000-8000-000000000003', 'ember-isles'],
  ['2d000000-0000-4000-8000-000000000010', 'house-of-velvet-oaths'],
  ['2d000000-0000-4000-8000-000000000019', 'house-red-reeds'],
  ['2d000000-0000-4000-8000-000000000016', 'ironwake-foundry'],
  ['2d000000-0000-4000-8000-000000000038', 'knifeharbor-market'],
  ['2d000000-0000-4000-8000-000000000014', 'lantern-gallows'],
  ['2d000000-0000-4000-8000-000000000039', 'lantern-rooms'],
  ['2d000000-0000-4000-8000-000000000017', 'red-mare-camp-market'],
  ['2d000000-0000-4000-8000-000000000051', 'saintless-house'],
  ['2d000000-0000-4000-8000-000000000040', 'salt-widow-tavern'],
  ['2d000000-0000-4000-8000-000000000025', 'saltfire-bazaar'],
  ['2d000000-0000-4000-8000-000000000042', 'tidevault-prison'],
  ['2d000000-0000-4000-8000-000000000028', 'wyrmglass-arena'],
  ['2e000000-0000-4000-8014-000000000025', 'house-of-hours'],
  ['15e01963-8be0-5523-b708-90c6ed3f5ad3', 'marigold-house'],
  ['38b0efd4-b1d9-5b32-bc1f-b0b711da47ca', 'red-sash-brothel'],
  ['fd31aebd-9627-5eb6-aa48-992466e453ee', 'ribbon-room'],
];

const blockedPlaceIds = new Set(blockedPlaces.map(([id]) => id));
const blockedPlaceSlugs = new Set(blockedPlaces.map(([, slug]) => slug));

export function iosStorePlaceBlocked(id: unknown, slug?: unknown): boolean {
  return (typeof id === 'string' && blockedPlaceIds.has(id))
    || (typeof slug === 'string' && blockedPlaceSlugs.has(slug.toLowerCase()));
}

// Qualify terms that can also describe ordinary hospitality, music, or nightlife.
const inappropriatePlaceText = /\b(?:swingers?(?:[ -]+(?:club|night|party|venue))?|adult[ -]+(?:social[ -]+)?(?:companionship|entertainment|pleasure[ -]+house)|paid[ -]+(?:companionship|intimacy)|pleasure[ -]+(?:workers?|house)|courtesans?|red[ -]+light[ -]+district|blood[ -]+play|lingerie|love[ -]+hotel|death[ -]?match|public[ -]+(?:execution|punishment)|coerced[ -]+labor)\b/iu;

export function iosStorePlaceTextAllowed(...fields: unknown[]): boolean {
  return iosStoreEditorialTextAllowed(...fields) && fields.every(field =>
    typeof field !== 'string' || !inappropriatePlaceText.test(field.normalize('NFKC'))
  );
}

export function iosStorePlaceAllowed(place: {
  id?: unknown; slug?: unknown; name?: unknown; description?: unknown; category?: unknown;
  possible_activities?: unknown; possibleActivities?: unknown;
}): boolean {
  const activities = place.possible_activities ?? place.possibleActivities;
  return !iosStorePlaceBlocked(place.id, place.slug) && iosStorePlaceTextAllowed(
    typeof place.slug === 'string' ? place.slug.replaceAll('-', ' ') : undefined,
    place.name, place.description, place.category,
    ...(Array.isArray(activities) ? activities : []),
  );
}
