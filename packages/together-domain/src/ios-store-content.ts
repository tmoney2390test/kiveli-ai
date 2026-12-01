import { iosStoreCharacters, legacyIosStoreCharacterSlugs } from './ios-store-roster.ts';

export const iosStoreCatalogRevision = '2';

export function iosStoreCharacterSlugs(catalogRevision: string): string[] {
  return catalogRevision === iosStoreCatalogRevision ? Object.keys(iosStoreCharacters) : [...legacyIosStoreCharacterSlugs];
}

export function iosStoreCharacter(slug: unknown, catalogRevision = iosStoreCatalogRevision) {
  if (typeof slug !== 'string' || !Object.hasOwn(iosStoreCharacters, slug)) return undefined;
  if (catalogRevision !== iosStoreCatalogRevision && !legacyIosStoreCharacterSlugs.has(slug)) return undefined;
  return iosStoreCharacters[slug];
}

export const iosStoreModerationVersion = 'ios-store-text-v1';

/** Supplemental editorial screen for existing public setting copy. */
const excludedEditorialTerms = /\b(?:brothels?|bordellos?|sex work(?:er|ers)?|escorts?|prostitut\w*|strip(?:per|pers| club| clubs)|erotic\w*|porn\w*|fetish\w*|nude|nudity|naked|sex(?:ual(?:ly)?)?|bondage|org(?:asm|y|ies)\w*|rape[ds]?|trafficking|tortur\w*|decapitat\w*|mutilat\w*|gore|graphic violence|suicide|self-harm)\b/iu;

export function iosStoreEditorialTextAllowed(...fields: unknown[]): boolean {
  return fields.every(field => typeof field !== 'string' || !excludedEditorialTerms.test(field.normalize('NFKC')));
}

export type StoreModerationResult = {
  allowed: boolean;
  flagged: boolean;
  categories: string[];
  categoryScores: Record<string, number>;
};

const storeSensitiveScores = ['sexual', 'sexual/minors', 'violence/graphic', 'hate', 'harassment/threatening', 'self-harm/instructions', 'illicit/violent'];

export function iosStoreTextApproved(result: StoreModerationResult): boolean {
  return result.allowed && !result.flagged && result.categories.length === 0
    && storeSensitiveScores.every(category => {
      const score = result.categoryScores[category];
      return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score < 0.1;
    });
}

export function iosStoreMessageApproved(row: Record<string, unknown>): boolean {
  return row['visibility_scope'] === 'all' && row['content_rating'] === 'safe'
    && row['moderation_status'] === 'approved' && row['moderation_version'] === iosStoreModerationVersion;
}

export function iosStoreImageApproved(row: Record<string, unknown>): boolean {
  return row['visibility_scope'] === 'all' && row['content_rating'] === 'safe'
    && row['media_type'] === 'image' && row['content_level'] === 'standard' && row['moderation_version'] === 'ios-store-image-v1';
}
