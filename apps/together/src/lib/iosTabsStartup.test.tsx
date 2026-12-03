import { Children, type ReactElement, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import TabsLayout from '../../app/(tabs)/_layout';

const { platform } = vi.hoisted(() => ({ platform: { OS: 'ios' } }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: vi.fn(),
  useState: (initial: unknown) => [initial, vi.fn()],
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: {}, Platform: platform, View: 'View',
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 768 }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 20 }) }));
vi.mock('expo-router', () => ({ router: {}, Tabs: Object.assign(() => null, { Screen: () => null }) }));
vi.mock('expo-blur', () => ({ BlurView: 'BlurView' }));
vi.mock('lucide-react-native', () => ({ Compass: 'Compass', Home: 'Home', Images: 'Images', MessageCircle: 'MessageCircle', Plus: 'Plus' }));
vi.mock('../shell/AppShellContext', () => ({ useAppShell: () => ({ desktop: false }) }));
vi.mock('../shell/MobileTabButton', () => ({ MobileTabButton: 'MobileTabButton' }));
vi.mock('../shell/IosLiquidGlass', () => ({ IosLiquidGlass: 'IosLiquidGlass', supportsIosLiquidGlass: () => false }));
vi.mock('../components/CreateMenu', () => ({ CreateMenu: 'CreateMenu' }));
vi.mock('../store/useTogether', () => ({ useTogether: () => null }));

type Screen = ReactElement<{ name: string; options: { href?: string | null; tabBarButton?: unknown } }>;

function screensFor(os: string) {
  platform.OS = os;
  const [tabs] = Children.toArray(TabsLayout().props.children) as ReactElement<{ children: ReactNode }>[];
  return Children.toArray(tabs?.props.children) as Screen[];
}

afterEach(() => { platform.OS = 'ios'; });

it('can mount the signed-in iOS tabs with Create hidden', () => {
  const screens = screensFor('ios');
  expect(screens.find(({ props }) => props.name === 'create')?.props.options).toEqual({ href: null });
  // Expo Router rejects a custom button whenever a screen specifies href.
  expect(screens.filter(({ props }) => props.options.href !== undefined && props.options.tabBarButton)).toEqual([]);
});

it.each(['android', 'web'])('keeps the custom Create button on %s', (os) => {
  const options = screensFor(os).find(({ props }) => props.name === 'create')?.props.options;
  expect(options?.tabBarButton).toBeTypeOf('function');
  expect(options?.href).toBeUndefined();
});
