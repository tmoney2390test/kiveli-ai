export function isUnavailableIosRoute(path: string): boolean {
  return /^(?:\/(?:create|call|photo-settings|media-content-settings|media-preferences|ops|debug|market|story|scenarios))(?:\/|$)/.test(path);
}
