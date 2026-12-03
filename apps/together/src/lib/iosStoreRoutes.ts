export function canBrowseScenarios(platform: string): boolean {
  return platform !== 'ios';
}

export function isUnavailableIosRoute(path: string): boolean {
  return /^(?:\/(?:create|call|photo-settings|media-content-settings|media-preferences|ops|debug|market))(?:\/|$)/.test(path);
}
