import { Platform } from 'react-native';
import { iosStoreCatalogRevision } from '@together/domain/src/ios-store-content';

/** A platform hint for product policy; unknown clients remain fail-closed. */
export function nativePlatformHeaders(): Record<string, string> {
  if (Platform.OS === 'ios') {
    return { 'x-kivelli-client-platform': 'ios', 'x-kivelli-ios-catalog': iosStoreCatalogRevision };
  }
  return Platform.OS === 'android' ? { 'x-kivelli-client-platform': 'android' } : {};
}
