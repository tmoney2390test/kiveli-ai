import { isUnavailableIosRoute } from '../lib/iosStoreRoutes';
import { lazy, Suspense, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { router, usePathname, useUnstableGlobalHref } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { LoadingSkeleton } from '../components/RouteState';
import { RouteLoadingState } from '../components/RouteLoadingState';
import { StartupLoadingState } from '../components/StartupLoadingState';
import { useAuth } from '../hooks/useAuth';
import { useWebHydrated } from '../hooks/useWebHydrated';
import { isAuthenticatedAccountSwap, isPublicAppPath, shouldHoldPrivateWebRouteForHydration, shouldKeepAuthTransitionMounted, signInPathFor } from '../lib/sessionRouting';
import { consumeWebEntryHref, effectiveWebEntryHref, entryPathname, initialWebEntryHref, shouldRecoverWebEntry } from '../lib/webEntryRoute';
import { clearSessionSnapshot } from '../lib/sessionSnapshotCache';
import { clearPrivateClientCaches } from '../lib/privateClientCache';
import { hasCompletedStartupInThisTab } from '../lib/startupLoadingSession';
import { useTogether } from '../store/useTogether';

const AuthenticatedSessionGate = lazy(() => import('./AuthenticatedSessionGate').then((module) => ({ default: module.AuthenticatedSessionGate })));

const demoMode = __DEV__ && process.env.EXPO_PUBLIC_TOGETHER_DEMO_MODE === 'true';

export function KivelleSessionGate({ children }: PropsWithChildren) {
  const routerPathname = usePathname();
  const pathname = Platform.OS === 'web' && typeof window !== 'undefined'
    ? window.location.pathname
    : routerPathname;
  const href = useUnstableGlobalHref();
  const blockedIosRoute = Platform.OS === 'ios' && isUnavailableIosRoute(pathname);
  const { session, loading: authLoading, signingOut } = useAuth();
  const snapshotReady=useTogether((state)=>Boolean(state.snapshot));
  const webHydrated = useWebHydrated();
  const redirectTarget = useRef<string | null>(null);
  const previousUserId=useRef<string|null>(null);
  const initialEntryComplete=useRef(hasCompletedStartupInThisTab());
  if(snapshotReady && pathname !== '/') initialEntryComplete.current=true;
  const sessionResetSequence=useRef(0);
  const [sessionResetInProgress,setSessionResetInProgress]=useState(false);
  const publicPath = isPublicAppPath(pathname);
  const entryHrefRef=useRef<string|null>(Platform.OS==='web'?initialWebEntryHref():null);
  const entryHref = effectiveWebEntryHref(entryHrefRef.current);
  const entryPath = entryHref ? entryPathname(entryHref) : null;

  useEffect(() => {
    if (Platform.OS !== 'web' || authLoading) return;
    if (!entryHref || entryPath === '/') {
      consumeWebEntryHref();
      return;
    }
    if(session&&shouldRecoverWebEntry({entryHref,browserPathname:pathname})){
      // The root route can unmount before its own recovery effect observes
      // Expo's transient /home redirect. This layout-level gate survives that
      // transition and restores the captured destination.
      router.replace(entryHref as never);
    }
    // AuthenticatedSessionGate consumes the entry only after the browser and
    // router have both settled on it with an authenticated snapshot.
  }, [authLoading, entryHref, entryPath, pathname,session]);

  useEffect(() => {
    if (demoMode) return;
    if (authLoading) return;
    if (!session) {
      if(previousUserId.current){if(Platform.OS==='web')clearSessionSnapshot(previousUserId.current);void clearPrivateClientCaches();}
      previousUserId.current=null;
      sessionResetSequence.current+=1;
      setSessionResetInProgress(false);
      // Avoid loading the authenticated world store into signed-out public pages.
      if (useTogether.getState().snapshot) useTogether.getState().clear();
      if (!publicPath) {
        const target = signInPathFor(href);
        if (redirectTarget.current !== target) {
          redirectTarget.current = target;
          router.replace(target as never);
        }
      }
      return;
    }
    if(isAuthenticatedAccountSwap(previousUserId.current,session.user.id)){
      const priorUserId=previousUserId.current!;
      const resetSequence=++sessionResetSequence.current;
      setSessionResetInProgress(true);
      if(Platform.OS==='web')clearSessionSnapshot(priorUserId);
      useTogether.getState().clear();
      void clearPrivateClientCaches().finally(()=>{
        if(sessionResetSequence.current===resetSequence)setSessionResetInProgress(false);
      });
    }
    previousUserId.current=session.user.id;
    redirectTarget.current = null;
  }, [authLoading, session?.user.id, publicPath, href]);

  useEffect(() => {
    if (blockedIosRoute && session) router.replace('/home');
  }, [blockedIosRoute, session?.user.id]);

  if (blockedIosRoute && session) return <StartupLoadingState />;
  if (shouldHoldPrivateWebRouteForHydration({ platform: Platform.OS, hydrated: webHydrated, pathname })) {
    // Keep SSR and the first browser render identical; the next render knows
    // whether this tab has already shown its one startup presentation.
    return <View style={styles.hydration} />;
  }

  if(session&&(sessionResetInProgress||isAuthenticatedAccountSwap(previousUserId.current,session.user.id))){
    return <View style={styles.hydration}><RouteLoadingState pathname={pathname} label="Switching accounts…" /></View>;
  }

  if (session && shouldKeepAuthTransitionMounted(pathname)) {
    // Auth and callback screens present their own success/loading state and
    // navigate only after the destination is ready. Preserve their component
    // identity so controlled credentials and feedback do not reset mid-flow.
    return <>{children}</>;
  }

  if (demoMode || session) {
    return <Suspense fallback={initialEntryComplete.current?<RouteLoadingState pathname={pathname}/>:<StartupLoadingState />}>
      <AuthenticatedSessionGate>{children}</AuthenticatedSessionGate>
    </Suspense>;
  }

  let blocker = null;
  if (authLoading && !publicPath) blocker = initialEntryComplete.current?<RouteLoadingState pathname={pathname}/>:<StartupLoadingState />;
  else if (!session && !publicPath) blocker = <LoadingSkeleton label={signingOut ? 'Signing you out…' : 'Taking you to sign in…'} />;

  return <>
    {children}
    {blocker ? <View style={styles.blocker}>{blocker}</View> : null}
  </>;
}

const styles = StyleSheet.create({
  blocker: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, backgroundColor: '#080B13' },
  hydration: { flex: 1, minHeight: 420, backgroundColor: '#080B13' },
});
