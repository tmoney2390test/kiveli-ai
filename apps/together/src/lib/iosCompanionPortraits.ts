const portraits: Record<string, number> = {
  'amara-okafor': require('../../assets/ios-companions/amara-okafor.webp'),
  'hana-petrov': require('../../assets/ios-companions/hana-petrov.webp'),
  'liora-haddad': require('../../assets/ios-companions/liora-haddad.webp'),
  'owen-calder': require('../../assets/ios-companions/owen-calder.webp'),
  'rafael-costa': require('../../assets/ios-companions/rafael-costa.webp'),
  'sofia-bellini': require('../../assets/ios-companions/sofia-bellini.webp'),
  'marco-de-santis': require('../../assets/ios-companions/marco-de-santis.webp'),
};

export function iosCompanionPortrait(slug?: string): number | undefined {
  return slug && Object.hasOwn(portraits, slug) ? portraits[slug] : undefined;
}
