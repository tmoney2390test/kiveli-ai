import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import { BrowserPageTitle } from '../src/components/BrowserPageTitle';
import { StatusBar } from 'expo-status-bar';
import { AppProviders } from '../src/providers/AppProviders';
import { colors } from '../src/theme';
import { createKivelliNavigationTheme } from '../src/lib/navigationTheme';
import { RouteTransitionVeil } from '../src/components/RouteTransitionVeil';
import { installWebNavigationCompatibility } from '../src/lib/appNavigation';
import { canBrowseScenarios } from '../src/lib/iosStoreRoutes';
import { Platform } from 'react-native';

const navigationTheme=createKivelliNavigationTheme(DarkTheme);
installWebNavigationCompatibility(router);

export default function RootLayout() {
  return <ThemeProvider value={navigationTheme}>
    <BrowserPageTitle />
    <AppProviders>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'fade' }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={canBrowseScenarios(Platform.OS)}>
          <Stack.Screen name="scenarios" />
          <Stack.Screen name="story/[id]" />
        </Stack.Protected>
      </Stack>
      <RouteTransitionVeil />
    </AppProviders>
  </ThemeProvider>;
}
