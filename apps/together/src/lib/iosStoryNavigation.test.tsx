import { Children, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import RootLayout from '../../app/_layout';

const { platform, Stack } = vi.hoisted(() => ({
  platform: { OS: 'ios' },
  Stack: Object.assign(() => null, { Screen: () => null, Protected: () => null }),
}));

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo-router', () => ({ DarkTheme: {}, router: {}, Stack, ThemeProvider: () => null }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('../components/BrowserPageTitle', () => ({ BrowserPageTitle: () => null }));
vi.mock('../components/RouteTransitionVeil', () => ({ RouteTransitionVeil: () => null }));
vi.mock('../providers/AppProviders', () => ({ AppProviders: () => null }));
vi.mock('./navigationTheme', () => ({ createKivelliNavigationTheme: () => ({}) }));
vi.mock('./appNavigation', () => ({ installWebNavigationCompatibility: () => undefined }));

it.each([['ios', false], ['android', true], ['web', true]])('keeps startup available and sets Story route access on %s', (os, guard) => {
  platform.OS = os;
  const children = (node: ReactElement<{ children: ReactNode }>) =>
    Children.toArray(node.props.children) as ReactElement<{ children: ReactNode; guard?: boolean; name?: string }>[];
  const [, providers] = children(RootLayout());
  const stack = children(providers!).find((child) => child.type === Stack)!;
  const [index, stories] = children(stack);

  expect(index?.type).toBe(Stack.Screen);
  expect(index?.props.name).toBe('index');
  expect(stories?.type).toBe(Stack.Protected);
  expect(stories?.props.guard).toBe(guard);
  expect(children(stories!).map((route) => route.props.name)).toEqual(['scenarios', 'story/[id]']);
});
