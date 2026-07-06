/**
 * iv-monitor.tsx  (Web platform file)
 *
 * Expo Router resolves platform-specific files automatically:
 *   iv-monitor.tsx        → native (Android / iOS)
 *   iv-monitor.web.tsx    → web browser
 *
 * This file has zero native-module imports — it will never crash the bundler
 * on web. All camera and TFLite code lives exclusively in the native file.
 *
 * Design: matches the app-wide dark system (#0B1120 bg, #7C3AED violet accent).
 */

import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

// ─── Constants ────────────────────────────────────────────────────────────────

const ACCENT    = '#7C3AED';
const ACCENT_DIM = 'rgba(124,58,237,0.12)';
const ACCENT_BDR = 'rgba(124,58,237,0.28)';

// ─── Animated pulse dot (no deps, pure Animated API) ─────────────────────────

const PulseDot = () => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.15, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1,    duration: 750, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  return <Animated.View style={[styles.pulseDot, { opacity }]} />;
};

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function IVMonitorWeb() {
  // Staggered entrance: icon first, then pill+title, then body, then button
  const iconAnim   = useRef(new Animated.Value(0)).current;
  const headerAnim = useRef(new Animated.Value(0)).current;
  const bodyAnim   = useRef(new Animated.Value(0)).current;
  const btnAnim    = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.stagger(90, [
      Animated.timing(iconAnim,   { toValue: 1, duration: 360, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(headerAnim, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(bodyAnim,   { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(btnAnim,    { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, []);

  const slideUp = (anim: Animated.Value) => ({
    opacity: anim,
    transform: [{
      translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }),
    }],
  });

  return (
    <SafeAreaView style={styles.root}>
      {/* Violet top rule — matches iv-monitor native + landing screen badge */}
      <View style={styles.topRule} />

      <View style={styles.centreBox}>

        {/* ── Phone icon ── */}
        <Animated.View style={[styles.iconWrap, slideUp(iconAnim)]}>
          <Text style={styles.bigEmoji}>📱</Text>
          {/* Outer ring for depth */}
          <View style={styles.iconRing} />
        </Animated.View>

        {/* ── Role pill ── */}
        <Animated.View style={[styles.rolePill, slideUp(headerAnim)]}>
          <PulseDot />
          <Text style={styles.rolePillText}>MOBILE ONLY FEATURE</Text>
        </Animated.View>

        {/* ── Title ── */}
        <Animated.Text style={[styles.screenTitle, slideUp(headerAnim)]}>
          Camera Required
        </Animated.Text>

        {/* ── Body text ── */}
        <Animated.Text style={[styles.screenSub, slideUp(bodyAnim)]}>
          AI drip detection uses the device camera and an on-board TFLite model
          running entirely on-device. Open this screen on a physical Android or
          iOS device to start live IV monitoring.
        </Animated.Text>

        {/* ── Divider ── */}
        <Animated.View style={[styles.dividerRow, slideUp(bodyAnim)]}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerLabel}>OR CONTINUE WITH</Text>
          <View style={styles.dividerLine} />
        </Animated.View>

        {/* ── CTA ── */}
        <Animated.View style={[styles.btnGroup, slideUp(btnAnim)]}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Return to dashboard"
          >
            <Text style={styles.primaryBtnText}>← Return to Dashboard</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.ghostBtn}
            onPress={() => router.push('/nurse' as any)}
            accessibilityRole="button"
            accessibilityLabel="Open Nurse Portal"
          >
            <Text style={styles.ghostBtnText}>Open Nurse Portal  ›</Text>
          </TouchableOpacity>
        </Animated.View>

      </View>

      {/* Footer */}
      <Animated.Text style={[styles.footer, { opacity: btnAnim }]}>
        v2.4.1 · Web build · AI features require native device
      </Animated.Text>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1120' },

  topRule: { height: 3, backgroundColor: ACCENT },

  centreBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },

  // ── Icon ──
  iconWrap: {
    width: 100,
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  bigEmoji: { fontSize: 64, lineHeight: 72 },
  iconRing: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    borderColor: ACCENT_BDR,
  },

  // ── Role pill ──
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: ACCENT_DIM,
    borderWidth: 1,
    borderColor: ACCENT_BDR,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 18,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: ACCENT,
  },
  rolePillText: {
    color: ACCENT,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
  },

  // ── Text ──
  screenTitle: {
    color: '#F8FAFC',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
    marginBottom: 14,
  },
  screenSub: {
    color: '#64748B',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 23,
    marginBottom: 28,
  },

  // ── Divider ──
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    marginBottom: 24,
  },
  dividerLine:  { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: '#1E293B' },
  dividerLabel: { color: '#334155', fontSize: 10, fontWeight: '700', letterSpacing: 1.4 },

  // ── Buttons ──
  btnGroup: { width: '100%', gap: 10 },

  primaryBtn: {
    backgroundColor: ACCENT,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    width: '100%',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', letterSpacing: 0.2 },

  ghostBtn: {
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    width: '100%',
  },
  ghostBtnText: { color: '#475569', fontSize: 15, fontWeight: '600' },

  // ── Footer ──
  footer: {
    color: '#1E293B',
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.3,
    textAlign: 'center',
    paddingBottom: 20,
  },
});
