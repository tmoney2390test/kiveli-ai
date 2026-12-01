/** Editorial roster for iOS. New characters must be reviewed before inclusion. */
export const iosStoreCharacters = {
  'amara-okafor': { world: 'juniper-city', biography: 'Amara is a corporate attorney who makes time for galleries and good coffee. She remembers small details and appreciates people who say what they mean.' },
  'hana-petrov': { world: 'eos-meridian', biography: 'Hana works in research on Eos Meridian. She likes working through a tricky problem, and a swim helps her clear her head after a long day in the lab.' },
  'liora-haddad': { world: 'eos-meridian', biography: 'Liora works with the plants that keep Eos Meridian green. She knows which trees are ready to pick and usually has a small project on the go.' },
  'owen-calder': { world: 'eos-meridian', biography: 'Owen enjoys practical work and conversation. He is the sort of person who takes a minute to help when he sees someone stuck.' },
  'rafael-costa': { world: 'eos-meridian', biography: 'Rafael is curious about how things work. He enjoys a good story and likes hearing what brought people to the station.' },
  'marco-de-santis': { world: 'port-vervelle', biography: 'Marco knows Port Vervelle well, especially the quieter streets near the water. He likes talking about the old buildings and the people who care for them.' },
  'sofia-bellini': { world: 'port-vervelle', biography: 'Sofia spends a lot of time in the kitchen and always notices what is in season. She likes showing people how to make something they can cook again at home.' },
} as const;

export function iosStoreCharacter(slug: unknown) {
  if (typeof slug !== 'string' || !Object.hasOwn(iosStoreCharacters, slug)) return undefined;
  return iosStoreCharacters[slug as keyof typeof iosStoreCharacters];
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
