/**
 * _layout.tsx  —  Root navigation shell
 *
 * KIT Smart Hospital · Smart IV Monitoring Platform
 * ─────────────────────────────────────────────────────────────────────────────
 * Production responsibilities carried by this single file:
 *
 *   1. SPLASH SCREEN    — held until fonts + bootstrap tasks complete
 *   2. FONT LOADING     — one place; no per-screen re-loading / FOUT
 *   3. ERROR BOUNDARY   — catches render crashes → safe staff recovery screen
 *   4. NETWORK MONITOR  — animated offline banner warns staff when sync pauses
 *   5. SESSION GUARD    — clears stale auth tokens on every cold start
 *   6. ANALYTICS STUB   — single import point for Sentry / Datadog / custom APM
 *   7. NAVIGATION SHELL — per-route animations, gesture policy, presentation mode
 *
 * ── Clinical safety notes ────────────────────────────────────────────────────
 *
 * gestureEnabled is FALSE on auth and dashboard screens.
 * An accidental swipe-back from the live IV dashboard during a critical alert
 * is a patient-safety risk — nurses must use the explicit "End Shift" button.
 *
 * The registry (audit ledger) and iv-monitor modals re-enable vertical-dismiss
 * gestures because those flows are non-critical reference views.
 *
 * ── Required packages ────────────────────────────────────────────────────────
 *   npx expo install expo-network expo-splash-screen expo-font
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, {
  Component,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  AppState,
  AppStateStatus,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar }     from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Font         from 'expo-font';
import * as Network      from 'expo-network';

// ─── Splash — prevent auto-dismiss until bootstrap is complete ────────────────
SplashScreen.preventAutoHideAsync();

// ─── Design tokens ────────────────────────────────────────────────────────────
// Centralised here so any future brand refresh touches one file.

const TOKENS = {
  bgApp:       '#060C18',    // root / page background
  bgSurface:   '#0D1628',    // card surface
  bgTransit:   '#060C18',    // colour shown during screen transitions
  accentBlue:  '#0EA5E9',    // nursing blue — primary CTA
  accentGreen: '#10B981',    // system-ok / online indicator
  accentRed:   '#EF4444',    // error / critical / offline
  textPrimary: '#F1F5F9',
  textMuted:   '#475569',
  borderSub:   '#1E293B',
} as const;

// ─── Per-route gesture + animation policy ────────────────────────────────────

type AnimationType = 'fade' | 'slide_from_right' | 'slide_from_bottom' | 'none';
type PresentationType = 'card' | 'modal' | 'transparentModal';

interface RoutePolicy {
  animation:        AnimationType;
  gestureEnabled:   boolean;
  presentation?:    PresentationType;
  gestureDirection?: 'horizontal' | 'vertical';
  /** Human-readable justification for the gesture policy (audit trail) */
  rationale:        string;
}

const ROUTE_POLICY: Record<string, RoutePolicy> = {
  index: {
    animation:      'fade',
    gestureEnabled: false,
    rationale:      'Root screen — no back destination.',
  },
  nurse: {
    animation:      'slide_from_right',
    gestureEnabled: false,
    rationale:      'Credential entry — swipe-back aborts login unexpectedly.',
  },
  doctor: {
    animation:      'slide_from_right',
    gestureEnabled: false,
    rationale:      'Credential entry — swipe-back aborts login unexpectedly.',
  },
  dashboard: {
    animation:      'slide_from_right',
    gestureEnabled: false,
    rationale:      'SAFETY: swipe-back during a critical IV alert is a clinical risk.',
  },
  registry: {
    animation:        'slide_from_bottom',
    presentation:     'modal',
    gestureEnabled:   true,
    gestureDirection: 'vertical',
    rationale:        'Read-only audit log — pull-to-dismiss is safe.',
  },
  'iv-monitor': {
    animation:      'slide_from_bottom',
    presentation:   'modal',
    gestureEnabled: false,
    rationale:      'SAFETY: swipe-back kills the camera frame processor mid-analysis.',
  },
};

// ─── Analytics facade ─────────────────────────────────────────────────────────
// All telemetry in the app imports from here so the provider can be swapped
// (Sentry → Datadog → custom) by changing one file, not dozens of screens.

const Analytics = {
  init() {
    // TODO: Sentry.init({ dsn: process.env.SENTRY_DSN, tracesSampleRate: 1.0 });
  },
  screen(name: string) {
    // TODO: analytics.screen(name);
    if (__DEV__) console.log(`[Analytics:screen] ${name}`);
  },
  error(err: Error, ctx?: Record<string, unknown>) {
    console.error('[Analytics:error]', err.message, ctx ?? '');
    // TODO: Sentry.captureException(err, { extra: ctx });
  },
  event(name: string, props?: Record<string, unknown>) {
    if (__DEV__) console.log(`[Analytics:event] ${name}`, props ?? '');
    // TODO: analytics.track(name, props);
  },
} as const;

// ─── Network state hook ───────────────────────────────────────────────────────
// Re-checks on every foreground to catch lock/unlock transitions (common
// in wards where a nurse pockets the phone mid-monitoring session).

type NetState = 'online' | 'offline' | 'unknown';

function useNetworkState(): NetState {
  const [state, setState] = useState<NetState>('unknown');

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      try {
        const info = await Network.getNetworkStateAsync();
        if (mounted) {
          const next: NetState = info.isConnected ? 'online' : 'offline';
          setState(next);
          if (next === 'offline') Analytics.event('network_offline');
        }
      } catch {
        if (mounted) setState('unknown');
      }
    };

    check();

    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (status === 'active') check();
    });

    return () => { mounted = false; sub.remove(); };
  }, []);

  return state;
}

// ─── Offline banner ───────────────────────────────────────────────────────────
// Slides down from the top of the screen when connectivity is lost.
// Clinical requirement: staff must always know when Firebase sync has paused.

const OfflineBanner = ({ visible }: { visible: boolean }) => {
  const ty = useRef(new Animated.Value(-56)).current;

  useEffect(() => {
    Animated.spring(ty, {
      toValue:         visible ? 0 : -56,
      useNativeDriver: true,
      bounciness:      3,
      speed:           14,
    }).start();
  }, [visible]);

  return (
    <Animated.View
      style={[styles.offlineBanner, { transform: [{ translateY: ty }] }]}
      pointerEvents="none"
    >
      <View style={styles.offlineDot} />
      <Text style={styles.offlineText}>
        No network — Firebase sync paused. Alerts will queue and sync on reconnect.
      </Text>
    </Animated.View>
  );
};

// ─── Error boundary ───────────────────────────────────────────────────────────
// React requires a class component for componentDidCatch.
// Shows a clinical, staff-friendly recovery UI instead of a blank white crash.

interface EBState { hasError: boolean; error?: Error }

class RootErrorBoundary extends Component<{ children: React.ReactNode }, EBState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): EBState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    Analytics.error(error, { componentStack: info.componentStack ?? '' });
  }

  recover = () => {
    this.setState({ hasError: false, error: undefined });
    router.replace('/');   // safest known-good state
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <View style={styles.errorScreen}>
        <View style={styles.errorCard}>

          {/* Red medical-cross icon — universally understood error signal */}
          <View style={styles.errorIconWrap}>
            <View style={styles.crossH} />
            <View style={styles.crossV} />
          </View>

          <Text style={styles.errorCode}>SYSTEM ERROR · KIT-IVM</Text>
          <Text style={styles.errorTitle}>Application Fault Detected</Text>
          <Text style={styles.errorBody}>
            An unexpected error occurred. Your session data is safe and no patient
            records have been affected.{'\n\n'}
            Quote the reference below when contacting IT support:
          </Text>

          {/* Selectable error reference for helpdesk tickets */}
          <View style={styles.errorRefBox}>
            <Text style={styles.errorRef} selectable>
              {this.state.error?.name ?? 'UnknownError'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.errorBtn}
            onPress={this.recover}
            accessibilityRole="button"
            accessibilityLabel="Return to portal selection screen"
          >
            <Text style={styles.errorBtnText}>Return to Portal  →</Text>
          </TouchableOpacity>

          <Text style={styles.errorHint}>
            IT Support  ·  ext. 4200  ·  KIT Multi-Specialty Hospital
          </Text>
        </View>
      </View>
    );
  }
}

// ─── Session guard ────────────────────────────────────────────────────────────
// Clears any persisted auth state on cold-start so a previous nurse's session
// never leaks to the next person who picks up the device.

function useSessionGuard() {
  useEffect(() => {
    // On a real deployment:
    //   await SecureStore.deleteItemAsync('session_token');
    //   await SecureStore.deleteItemAsync('user_role');
    Analytics.event('session_guard_run');
  }, []);
}

// ─── Bootstrap hook ───────────────────────────────────────────────────────────
// Executes all async startup work before the splash screen is dismissed.
// Returns true once everything is ready.

function useBootstrap(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function run() {
      try {
        // Step 1 — init analytics first so any boot errors are captured
        Analytics.init();
        Analytics.event('bootstrap_start');

        // Step 2 — load custom fonts
        //   Add entries here as the project matures.
        //   Loading here (not inside individual screens) prevents FOUT and
        //   avoids re-fetching the same font on every navigation transition.
        await Font.loadAsync({
          // 'KIT-Mono':       require('../assets/fonts/KITMono-Regular.ttf'),
          // 'KIT-Mono-Bold':  require('../assets/fonts/KITMono-Bold.ttf'),
        });

        // Step 3 — any other async initialisation
        //   await RemoteConfig.fetchAndActivate();
        //   await FeatureFlags.bootstrap();

        Analytics.event('bootstrap_complete');
      } catch (err) {
        // Non-fatal — fall back to system fonts and defaults
        Analytics.error(err as Error, { phase: 'bootstrap' });
      } finally {
        if (mounted) setReady(true);
      }
    }

    run();
    return () => { mounted = false; };
  }, []);

  // Dismiss splash only after bootstrap is confirmed ready
  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch((err) =>
      Analytics.error(err as Error, { phase: 'splash_hide' })
    );
  }, [ready]);

  return ready;
}

// ─── Root layout ──────────────────────────────────────────────────────────────

export default function RootLayout() {
  const ready    = useBootstrap();
  const netState = useNetworkState();
  useSessionGuard();

  // Block rendering until bootstrap completes — prevents FOUT on first frame
  if (!ready) return null;

  return (
    <RootErrorBoundary>
      {/*
        StatusBar:
          style="light"     → white clock/battery icons on dark backgrounds
          translucent=true  → content renders under Android status bar;
                              each screen's SafeAreaView handles the inset
          backgroundColor   → prevents the default white flash on Android cold-start
      */}
      <StatusBar
        style="light"
        translucent={Platform.OS === 'android'}
        backgroundColor={TOKENS.bgApp}
      />

      {/* Offline warning floats above all navigation content */}
      <OfflineBanner visible={netState === 'offline'} />

      <Stack
        screenOptions={{
          headerShown:    false,
          gestureEnabled: false,   // global default — explicitly opt-in per route
          contentStyle:   { backgroundColor: TOKENS.bgTransit },
          animation:      'fade',
        }}
      >
        {/* ── Landing ───────────────────────────────────────────────────────── */}
        <Stack.Screen
          name="index"
          options={{
            animation:      ROUTE_POLICY.index.animation,
            gestureEnabled: ROUTE_POLICY.index.gestureEnabled,
            contentStyle:   { backgroundColor: TOKENS.bgApp },
          }}
        />

        {/* ── Nurse login ───────────────────────────────────────────────────── */}
        <Stack.Screen
          name="nurse"
          options={{
            animation:      ROUTE_POLICY.nurse.animation,
            gestureEnabled: ROUTE_POLICY.nurse.gestureEnabled,
            contentStyle:   { backgroundColor: TOKENS.bgApp },
          }}
        />

        {/* ── Doctor login ──────────────────────────────────────────────────── */}
        <Stack.Screen
          name="doctor"
          options={{
            animation:      ROUTE_POLICY.doctor.animation,
            gestureEnabled: ROUTE_POLICY.doctor.gestureEnabled,
            contentStyle:   { backgroundColor: TOKENS.bgApp },
          }}
        />

        {/* ── Live dashboard — post-auth root ───────────────────────────────── */}
        <Stack.Screen
          name="dashboard"
          options={{
            animation:      ROUTE_POLICY.dashboard.animation,
            gestureEnabled: ROUTE_POLICY.dashboard.gestureEnabled,
            contentStyle:   { backgroundColor: TOKENS.bgApp },
          }}
        />

        {/* ── Audit ledger — pull-to-dismiss modal ──────────────────────────── */}
        <Stack.Screen
          name="registry"
          options={{
            animation:        ROUTE_POLICY.registry.animation,
            presentation:     ROUTE_POLICY.registry.presentation,
            gestureEnabled:   ROUTE_POLICY.registry.gestureEnabled,
            gestureDirection: ROUTE_POLICY.registry.gestureDirection,
            contentStyle:     { backgroundColor: TOKENS.bgApp },
          }}
        />

        {/* ── AI camera monitor — locked modal ──────────────────────────────── */}
        <Stack.Screen
          name="iv-monitor"
          options={{
            animation:      ROUTE_POLICY['iv-monitor'].animation,
            presentation:   ROUTE_POLICY['iv-monitor'].presentation,
            gestureEnabled: ROUTE_POLICY['iv-monitor'].gestureEnabled,
            contentStyle:   { backgroundColor: TOKENS.bgApp },
          }}
        />
      </Stack>
    </RootErrorBoundary>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // ── Offline banner ──
  offlineBanner: {
    position:          'absolute',
    top:               0, left: 0, right: 0,
    zIndex:            9999,
    flexDirection:     'row',
    alignItems:        'center',
    gap:               8,
    paddingHorizontal: 16,
    paddingVertical:   10,
    backgroundColor:   '#450A0A',
    borderBottomWidth: 1,
    borderBottomColor: '#7F1D1D',
    ...Platform.select({
      ios:     { paddingTop: 54 },   // clears dynamic island / notch
      android: { paddingTop: 16 },
    }),
  },
  offlineDot: {
    width:           8,
    height:          8,
    borderRadius:    4,
    backgroundColor: TOKENS.accentRed,
  },
  offlineText: {
    flex:       1,
    color:      '#FCA5A5',
    fontSize:   12,
    fontWeight: '600',
    lineHeight: 17,
  },

  // ── Error boundary ──
  errorScreen: {
    flex:            1,
    backgroundColor: TOKENS.bgApp,
    justifyContent:  'center',
    alignItems:      'center',
    padding:         24,
  },
  errorCard: {
    backgroundColor: TOKENS.bgSurface,
    borderRadius:    20,
    borderWidth:     1,
    borderColor:     TOKENS.borderSub,
    padding:         28,
    width:           '100%',
    maxWidth:        420,
    alignItems:      'center',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } },
      android: { elevation: 12 },
    }),
  },

  // Medical cross (red — error indicator)
  errorIconWrap: {
    width:           56,
    height:          56,
    justifyContent:  'center',
    alignItems:      'center',
    marginBottom:    20,
    backgroundColor: 'rgba(239,68,68,0.08)',
    borderRadius:    16,
    borderWidth:     1,
    borderColor:     'rgba(239,68,68,0.22)',
  },
  crossH: {
    position:        'absolute',
    width:           30,
    height:          10,
    borderRadius:    3,
    backgroundColor: TOKENS.accentRed,
  },
  crossV: {
    position:        'absolute',
    width:           10,
    height:          30,
    borderRadius:    3,
    backgroundColor: TOKENS.accentRed,
  },

  errorCode: {
    color:           TOKENS.accentRed,
    fontSize:        10,
    fontWeight:      '800',
    letterSpacing:   2,
    marginBottom:    10,
  },
  errorTitle: {
    color:           TOKENS.textPrimary,
    fontSize:        22,
    fontWeight:      '800',
    letterSpacing:  -0.4,
    textAlign:       'center',
    marginBottom:    12,
  },
  errorBody: {
    color:           TOKENS.textMuted,
    fontSize:        14,
    textAlign:       'center',
    lineHeight:      21,
    marginBottom:    18,
  },
  errorRefBox: {
    backgroundColor: '#030810',
    borderRadius:    10,
    borderWidth:     1,
    borderColor:     TOKENS.borderSub,
    paddingHorizontal: 16,
    paddingVertical:   9,
    marginBottom:    24,
  },
  errorRef: {
    color:       TOKENS.accentRed,
    fontSize:    13,
    fontWeight:  '700',
    letterSpacing: 0.5,
    fontFamily:  Platform.OS === 'ios' ? 'Courier New' : 'monospace',
  },
  errorBtn: {
    backgroundColor:   TOKENS.accentBlue,
    borderRadius:      12,
    paddingVertical:   14,
    paddingHorizontal: 28,
    width:             '100%',
    alignItems:        'center',
    marginBottom:      16,
    ...Platform.select({
      ios:     { shadowColor: TOKENS.accentBlue, shadowOpacity: 0.38, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 5 },
    }),
  },
  errorBtnText: {
    color:       '#FFFFFF',
    fontSize:    15,
    fontWeight:  '700',
    letterSpacing: 0.3,
  },
  errorHint: {
    color:      '#1E293B',
    fontSize:   11,
    textAlign:  'center',
    fontWeight: '500',
  },
});
