/**
 * index.tsx  —  KIT Smart Hospital Central Auth Portal
 *
 * Biomedical design direction:
 * • Animated ECG / heartbeat sweep trace behind the header
 * • Telemetry strip (Active IV Beds · System status)
 * • Live 24-hour monospace clock + automatic shift label
 * • Medical-cross logo mark replacing the generic "+" square
 * • Clinical dark theme: near-black navy base, medical green accent
 * • Portal cards styled as clinical monitoring modules with module codes
 * • Language throughout matches a hospital deployment context
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';

// ─── Types ────────────────────────────────────────────────────────────────────

type PortalRoute = '/iv-monitor' | '/nurse' | '/doctor';

interface PortalConfig {
  route:       PortalRoute;
  label:       string;
  sublabel:    string;
  symbol:      string;
  accentColor: string;
  borderColor: string;
  bgColor:     string;
  moduleCode:  string;
  badge?:      string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PORTALS: PortalConfig[] = [
  {
    route:       '/iv-monitor',
    label:       'IV Drip Monitor',
    sublabel:    'AI-powered real-time drip & flow analysis',
    symbol:      '💉',
    accentColor: '#7C3AED',
    borderColor: '#3B0F8C',
    bgColor:     '#0A0618',
    moduleCode:  'IVM',
    badge:       'AI ACTIVE',
  },
  {
    route:       '/nurse',
    label:       'Nurse Station',
    sublabel:    'Shift assignment · bed monitoring · alerts',
    symbol:      '🩺',
    accentColor: '#0EA5E9',
    borderColor: '#0C3D5E',
    bgColor:     '#040D18',
    moduleCode:  'NST',
  },
  {
    route:       '/doctor',
    label:       'Physician Console',
    sublabel:    'Ward oversight · patient records · prescriptions',
    symbol:      '🏥',
    accentColor: '#10B981',
    borderColor: '#063B29',
    bgColor:     '#020D09',
    moduleCode:  'PHY',
  },
];

const STAGGER_MS   = 130;
const ENTER_MS     = 380;
const ECG_CYCLE_MS = 3000;

// Returns the current shift name based on 24h clock
function getShiftLabel(hour: number): string {
  if (hour >= 6  && hour < 14) return 'Morning Shift  06:00–14:00';
  if (hour >= 14 && hour < 22) return 'Evening Shift  14:00–22:00';
  return 'Night Shift  22:00–06:00';
}

// ─── ECG sweep animation ──────────────────────────────────────────────────────
// A glowing vertical pulse bar that sweeps left→right on a loop,
// leaving a trailing fade — mimics a real bedside monitor.

const EcgSweep = ({ color }: { color: string }) => {
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: ECG_CYCLE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    ).start();
  }, []);

  const translateX = x.interpolate({
    inputRange:  [0, 1],
    outputRange: [-60, 400],
  });

  // Trail segments — decreasing opacity going backward
  const TRAIL = [0.55, 0.32, 0.18, 0.09, 0.04];

  return (
    <Animated.View
      style={[styles.ecgSweepWrap, { transform: [{ translateX }] }]}
      pointerEvents="none"
    >
      {/* Leading bright bar */}
      <View style={[styles.ecgHead, { backgroundColor: color }]} />
      {/* Trailing segments */}
      {TRAIL.map((op, i) => (
        <View
          key={i}
          style={[
            styles.ecgTrail,
            {
              backgroundColor: color,
              opacity: op,
              width: 20 + i * 18,
              right: 3 + i * 22,
            },
          ]}
        />
      ))}
    </Animated.View>
  );
};

// ─── Vital chip ───────────────────────────────────────────────────────────────

interface VitalChipProps {
  label: string;
  value: string;
  unit:  string;
  color: string;
  blink?: boolean;
}

const VitalChip = ({ label, value, unit, color, blink }: VitalChipProps) => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!blink) return;
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.25, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1,    duration: 700, useNativeDriver: true }),
      ])
    ).start();
  }, [blink]);

  return (
    <View style={styles.vitalChip}>
      <Animated.View style={[styles.vitalDot, { backgroundColor: color, opacity }]} />
      <Text style={styles.vitalLabel}>{label}</Text>
      <Text style={[styles.vitalValue, { color }]}>{value}</Text>
      {unit ? <Text style={styles.vitalUnit}>{unit}</Text> : null}
    </View>
  );
};

// ─── Pulse dot ────────────────────────────────────────────────────────────────

const PulseDot = ({ color }: { color: string }) => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.15, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1,    duration: 750, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  return <Animated.View style={[styles.pulseDot, { backgroundColor: color, opacity }]} />;
};

// ─── Portal card ──────────────────────────────────────────────────────────────

interface PortalCardProps {
  config:    PortalConfig;
  animValue: Animated.Value;
  onPress:   () => void;
}

const PortalCard = ({ config, animValue, onPress }: PortalCardProps) => {
  const scale = useRef(new Animated.Value(1)).current;

  const onIn  = () => Animated.spring(scale, { toValue: 0.97, useNativeDriver: true, speed: 30 }).start();
  const onOut = () => Animated.spring(scale, { toValue: 1,    useNativeDriver: true, speed: 20 }).start();

  const translateY = animValue.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  return (
    <Animated.View style={{ opacity: animValue, transform: [{ translateY }, { scale }] }}>
      <TouchableOpacity
        activeOpacity={1}
        onPress={onPress}
        onPressIn={onIn}
        onPressOut={onOut}
        accessibilityRole="button"
        accessibilityLabel={`Open ${config.label}`}
        style={[styles.card, { backgroundColor: config.bgColor, borderColor: config.borderColor }]}
      >
        {/* Left accent bar */}
        <View style={[styles.cardAccentBar, { backgroundColor: config.accentColor }]} />

        {/* Vertical module code along the accent bar */}
        <View style={[styles.moduleStrip, { backgroundColor: `${config.accentColor}22` }]}>
          {config.moduleCode.split('').map((ch, i) => (
            <Text key={i} style={[styles.moduleChar, { color: config.accentColor }]}>{ch}</Text>
          ))}
        </View>

        {/* Card content */}
        <View style={styles.cardContent}>
          <Text style={styles.cardSymbol}>{config.symbol}</Text>

          <View style={styles.cardText}>
            <Text style={styles.cardTitle}>{config.label}</Text>
            <Text style={styles.cardSub}>{config.sublabel}</Text>
          </View>

          <View style={styles.cardTrailing}>
            {config.badge ? (
              <View style={[
                styles.badge,
                { backgroundColor: `${config.accentColor}15`, borderColor: `${config.accentColor}40` },
              ]}>
                <PulseDot color={config.accentColor} />
                <Text style={[styles.badgeText, { color: config.accentColor }]}>{config.badge}</Text>
              </View>
            ) : (
              <Text style={[styles.chevron, { color: config.accentColor }]}>›</Text>
            )}
          </View>
        </View>

        {/* Top-edge glow hairline */}
        <View style={[styles.cardGlow, { backgroundColor: config.accentColor }]} pointerEvents="none" />
      </TouchableOpacity>
    </Animated.View>
  );
};

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function LandingScreen() {
  const router = useRouter();

  const [clockStr, setClockStr] = useState('--:--:--');
  const [shiftStr, setShiftStr] = useState('');

  const headerAnim = useRef(new Animated.Value(0)).current;
  const vitalsAnim = useRef(new Animated.Value(0)).current;
  const cardAnims  = useRef(PORTALS.map(() => new Animated.Value(0))).current;

  // ── Live clock ──
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const pad = (n: number) => n.toString().padStart(2, '0');
      setClockStr(`${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`);
      setShiftStr(getShiftLabel(now.getHours()));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // ── Entrance sequence ──
  useEffect(() => {
    Animated.sequence([
      Animated.timing(headerAnim, { toValue: 1, duration: ENTER_MS, useNativeDriver: true }),
      Animated.timing(vitalsAnim, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.stagger(
        STAGGER_MS,
        cardAnims.map((a) => Animated.timing(a, { toValue: 1, duration: ENTER_MS, useNativeDriver: true }))
      ),
    ]).start();
  }, []);

  const headerSlide = headerAnim.interpolate({ inputRange: [0, 1], outputRange: [-18, 0] });

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#060C18" />

      {/* Subtle scan-line overlay for clinical monitor feel */}
      <View style={styles.scanLines} pointerEvents="none">
        {Array.from({ length: 8 }).map((_, i) => (
          <View key={i} style={[styles.scanLine, { top: `${(i + 1) * 11}%` as any }]} />
        ))}
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Header ── */}
        <Animated.View
          style={[
            styles.header,
            { opacity: headerAnim, transform: [{ translateY: headerSlide }] },
          ]}
        >
          {/* ECG sweep behind the logo */}
          <View style={styles.ecgBand} pointerEvents="none">
            <EcgSweep color="#10B981" />
          </View>

          {/* Medical-cross logo mark */}
          <View style={styles.logoWrap}>
            <View style={styles.crossH} />
            <View style={styles.crossV} />
            <View style={styles.logoRing} />
          </View>

          <Text style={styles.institution}>KIT Multi-Specialty Hospital</Text>
          <Text style={styles.systemName}>
            Smart IV Monitoring{'\n'}Central Portal
          </Text>
          <Text style={styles.systemTagline}>
            Biomedical IoT  ·  TinyML AI  ·  Firebase RTDB
          </Text>

          {/* Live clock + shift */}
          <View style={styles.clockBox}>
            <Text style={styles.clockTime}>{clockStr}</Text>
            <Text style={styles.clockShift}>{shiftStr}</Text>
          </View>
        </Animated.View>

        {/* ── Vital signs strip (Updated to only show IV Beds and System Status) ── */}
        <Animated.View style={[styles.vitalsStrip, { opacity: vitalsAnim }]}>
          <VitalChip label="ACTIVE BEDS" value="4" unit="live" color="#0EA5E9" />
          <View style={styles.vitalDivider} />
          <VitalChip label="SYS STATUS"  value="ONLINE" unit="" color="#10B981" />
        </Animated.View>

        {/* ── Section divider ── */}
        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerLabel}>AUTHORISED CLINICAL ACCESS</Text>
          <View style={styles.dividerLine} />
        </View>

        {/* ── Portal cards ── */}
        <View style={styles.cardList}>
          {PORTALS.map((portal, i) => (
            <PortalCard
              key={portal.route}
              config={portal}
              animValue={cardAnims[i]}
              onPress={() => router.push(portal.route)}
            />
          ))}
        </View>

        {/* ── Footer ── */}
        <Animated.View style={[styles.footer, { opacity: headerAnim }]}>
          <Text style={styles.footerText}>
            v2.4.1  ·  Dept. of Biomedical Engineering, KIT  ·  Expo SDK 51
          </Text>
          <Text style={styles.footerDisclaimer}>
            For authorised hospital staff only. Unauthorised access is prohibited.
          </Text>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#060C18' },

  scanLines: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  scanLine: {
    position: 'absolute', left: 0, right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.022)',
  },

  scroll: { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 48 },

  // ── Header ──
  header: { alignItems: 'center', marginBottom: 18 },

  ecgBand: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    height: 60,
    overflow: 'hidden',
    opacity: 0.3,
  },
  ecgSweepWrap: {
    position: 'absolute',
    top: 18,
    flexDirection: 'row',
    alignItems: 'center',
  },
  ecgHead: { width: 3, height: 32, borderRadius: 2 },
  ecgTrail: { position: 'absolute', height: 2, borderRadius: 1, bottom: 15 },

  // Medical cross
  logoWrap: {
    width: 68, height: 68,
    justifyContent: 'center', alignItems: 'center',
    marginBottom: 18, marginTop: 8,
  },
  crossH: {
    position: 'absolute',
    width: 50, height: 17,
    borderRadius: 4,
    backgroundColor: '#1D4ED8',
  },
  crossV: {
    position: 'absolute',
    width: 17, height: 50,
    borderRadius: 4,
    backgroundColor: '#1D4ED8',
  },
  logoRing: {
    position: 'absolute',
    width: 68, height: 68,
    borderRadius: 34,
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.28)',
  },

  institution: {
    color: '#334155',
    fontSize: 11,
    letterSpacing: 2.5,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  systemName: {
    color: '#F1F5F9',
    fontSize: 27,
    fontWeight: '800',
    marginTop: 8,
    letterSpacing: -0.6,
    textAlign: 'center',
    lineHeight: 33,
  },
  systemTagline: {
    color: '#475569',
    fontSize: 12,
    marginTop: 8,
    textAlign: 'center',
    letterSpacing: 0.4,
    fontWeight: '500',
  },

  // Clock
  clockBox: {
    alignItems: 'center',
    marginTop: 18,
    backgroundColor: 'rgba(16,185,129,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.15)',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 3,
  },
  clockTime: {
    color: '#10B981',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 4,
    fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
  },
  clockShift: {
    color: '#334155',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
  },

  // ── Vital signs strip ──
  vitalsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B1628',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#0F1E35',
    paddingVertical: 10,
    paddingHorizontal: 4,
    marginBottom: 22,
  },
  vitalChip: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
    paddingHorizontal: 2,
  },
  vitalDot:   { width: 5, height: 5, borderRadius: 3, marginBottom: 2 },
  vitalLabel: { color: '#334155', fontSize: 9, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  vitalValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  vitalUnit:  { color: '#1E293B', fontSize: 9, fontWeight: '600' },
  vitalDivider: { width: StyleSheet.hairlineWidth, height: 28, backgroundColor: '#1E293B' },

  // ── Divider ──
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 20 },
  dividerLine:  { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: '#0D1829' },
  dividerLabel: { color: '#1E293B', fontSize: 9, fontWeight: '700', letterSpacing: 1.8 },

  // ── Cards ──
  cardList: { gap: 12 },

  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 7 },
    }),
  },

  cardAccentBar: { width: 3, alignSelf: 'stretch' },

  moduleStrip: {
    width: 18,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 3,
  },
  moduleChar: {
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 0,
    fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
  },

  cardContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 18,
    paddingHorizontal: 14,
    gap: 12,
  },
  cardGlow: {
    position: 'absolute',
    top: 0, left: 21, right: 0,
    height: 1,
    opacity: 0.18,
  },

  cardSymbol:  { fontSize: 32 },
  cardText:    { flex: 1 },
  cardTitle:   { color: '#E2E8F0', fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  cardSub:     { color: '#334155', fontSize: 12, marginTop: 3, lineHeight: 17 },
  cardTrailing:{ alignItems: 'flex-end' },

  chevron: { fontSize: 26, fontWeight: '300', lineHeight: 30 },

  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.9 },

  pulseDot: { width: 5, height: 5, borderRadius: 3 },

  // ── Footer ──
  footer: { marginTop: 44, alignItems: 'center', gap: 6 },
  footerText: {
    color: '#0F172A',
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  footerDisclaimer: {
    color: '#0D1829',
    fontSize: 10,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
});