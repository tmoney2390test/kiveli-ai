import { lazy, Suspense } from 'react';
import { Platform } from 'react-native';
import { canBrowseScenarios } from '../lib/iosStoreRoutes';
import { LoadingSkeleton } from './ui';

const ScenarioBrowserContent = lazy(async () => ({
  default: (await import('./ScenarioBrowser')).ScenarioBrowser,
}));

type ScenarioBrowserProps = Parameters<typeof ScenarioBrowserContent>[0];

export function ScenarioBrowser(props: ScenarioBrowserProps) {
  if (!canBrowseScenarios(Platform.OS)) return null;
  return <Suspense fallback={<LoadingSkeleton label="Loading scenarios…" />}>
    <ScenarioBrowserContent {...props} />
  </Suspense>;
}
