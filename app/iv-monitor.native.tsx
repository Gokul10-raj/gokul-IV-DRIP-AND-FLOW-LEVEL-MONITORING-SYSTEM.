/**
 * iv-monitor.tsx
 *
 * Smart IV Drip AI Camera Monitor
 * ─────────────────────────────────────────────────────────────────────────────
 * Mobile  : VisionCamera v3 + react-native-fast-tflite + vision-camera-resize-plugin
 * • YOLO float32 model → real-time drop detection
 * • Drop counter → drops-per-minute (DPM) rolling window
 * • Worklet-safe bridge via react-native-worklets-core
 * • Frame throttling (every Nth frame) for battery efficiency
 *
 * Web     : Graceful fallback (camera API unavailable in browser)
 *
 * Accent  : #7C3AED (violet) — mirrors the landing screen IV badge
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { router } from 'expo-router';
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// ─── Native AI & Camera Imports ───────────────────────────────────────────────
import { useTensorflowModel } from 'react-native-fast-tflite';
import { Camera, Frame, useCameraDevice, useCameraPermission, useFrameProcessor } from 'react-native-vision-camera';
// @ts-ignore
import { Worklets } from 'react-native-worklets-core';
// @ts-ignore
import { resize } from 'vision-camera-resize-plugin';

// ─── Types ────────────────────────────────────────────────────────────────────

type AIStatus =
  | 'initializing'
  | 'ready'
  | 'detecting'
  | 'blocked'
  | 'error';

/** Parsed result handed to the UI after each successful inference */
interface DetectionResult {
  label:        string;
  confidence:   number;         // 0–1, highest-confidence box this frame
  alertLevel:   0 | 1 | 2 | 3;
  dropCount:    number;         // cumulative session drop count
  dpm:          number;         // rolling drops-per-minute
}

/** One bounding box from the raw YOLO output */
interface RawBox {
  x1: number; y1: number;
  x2: number; y2: number;
  confidence: number;
  classId:    number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ACCENT = '#7C3AED';

/** alertLevel → UI colour, mirrors the dashboard alert palette exactly */
const ALERT_COLORS: Record<number, string> = {
  0: '#10B981',   // Normal     — emerald
  1: '#F59E0B',   // Degrading  — amber
  2: '#F97316',   // Low volume — orange
  3: '#EF4444',   // Critical   — red
};

const STATUS_LABELS: Record<AIStatus, string> = {
  initializing: 'Loading AI model…',
  ready:        'Point at drip chamber',
  detecting:    'Analysing…',
  blocked:      'View obstructed',
  error:        'Model failed to load',
};

/** Run inference every Nth frame. 4 ≈ 7–8 inferences/sec at 30 fps. */
const FRAME_SKIP     = 4;
/** 🟢 UPDATED: Increased confidence threshold from 0.45 to 0.60 to stop hallucinations */
const CONF_THRESHOLD = 0.60;
/** IoU threshold for NMS suppression */
const IOU_THRESHOLD  = 0.45;
/** Rolling window for DPM calculation (seconds) */
const DPM_WINDOW_SEC = 60;

// ─── Utilities ────────────────────────────────────────────────────────────────

function iou(a: RawBox, b: RawBox): number {
  const ix1 = Math.max(a.x1, b.x1), iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2), iy2 = Math.min(a.y2, b.y2);
  const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  if (inter === 0) return 0;
  const aA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const bA = (b.x2 - b.x1) * (b.y2 - b.y1);
  return inter / (aA + bA - inter);
}

function nms(boxes: RawBox[], thresh: number): RawBox[] {
  const sorted    = [...boxes].sort((a, b) => b.confidence - a.confidence);
  const kept: RawBox[] = [];
  const skip       = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    if (skip.has(i)) continue;
    kept.push(sorted[i]);
    for (let j = i + 1; j < sorted.length; j++) {
      if (iou(sorted[i], sorted[j]) > thresh) skip.add(j);
    }
  }
  return kept;
}

/**
 * YOLOv8 TFLite usually returns [1, 4 + classes, anchors], flattened with all
 * anchors for channel 0 first, then all anchors for channel 1, and so on.
 * parseYoloOutput expects one contiguous record per anchor, so transpose here.
 */
function transposeYoloOutput(
  output: number[],
  numClasses = 1,
): number[] {
  const stride = 4 + numClasses;
  const numAnchors = Math.floor(output.length / stride);
  const transposed = new Array<number>(numAnchors * stride);

  for (let anchor = 0; anchor < numAnchors; anchor++) {
    for (let channel = 0; channel < stride; channel++) {
      transposed[anchor * stride + channel] = output[channel * numAnchors + anchor];
    }
  }

  return transposed;
}

/**
 * parseYoloOutput
 *
 * Decodes a YOLOv8 float32 output tensor into filtered bounding boxes.
 *
 * YOLOv8 default export shape: [1, 4 + numClasses, numAnchors]
 * transposed to [numAnchors, 4 + numClasses] before this function receives it.
 *
 * For this single-class drop-detector model, numClasses = 1.
 */
function parseYoloOutput(
  output: number[],
  numClasses = 1,
): RawBox[] {
  const stride     = 4 + numClasses;
  const numAnchors = Math.floor(output.length / stride);
  const candidates: RawBox[] = [];

  for (let i = 0; i < numAnchors; i++) {
    const b = i * stride;
    const cx = output[b], cy = output[b + 1];
    const w  = output[b + 2], h = output[b + 3];

    let maxConf = 0, classId = 0;
    for (let c = 0; c < numClasses; c++) {
      const conf = output[b + 4 + c];
      if (conf > maxConf) { maxConf = conf; classId = c; }
    }

    if (maxConf >= CONF_THRESHOLD) {
      candidates.push({
        x1: cx - w / 2, y1: cy - h / 2,
        x2: cx + w / 2, y2: cy + h / 2,
        confidence: maxConf, classId,
      });
    }
  }

  return nms(candidates, IOU_THRESHOLD);
}

/** Converts #RRGGBB → "R,G,B" string for use in rgba() */
function hexToRgb(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

// ─── Animated sub-components ──────────────────────────────────────────────────

const ScanLine = ({ color }: { color: string }) => {
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: 220, duration: 2000, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(y, { toValue: 0,   duration: 2000, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    ).start();
  }, []);

  return (
    <Animated.View
      style={[styles.scanLine, { backgroundColor: color, transform: [{ translateY: y }] }]}
    />
  );
};

const Reticle = ({ color }: { color: string }) => (
  <View style={styles.reticleOuter}>
    <View style={[styles.corner, styles.cornerTL, { borderColor: color }]} />
    <View style={[styles.corner, styles.cornerTR, { borderColor: color }]} />
    <View style={[styles.corner, styles.cornerBL, { borderColor: color }]} />
    <View style={[styles.corner, styles.cornerBR, { borderColor: color }]} />
  </View>
);

const PulseDot = ({ color }: { color: string }) => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.2, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1,   duration: 700, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  return <Animated.View style={[styles.pulseDot, { backgroundColor: color, opacity }]} />;
};

// ─── Metric card ──────────────────────────────────────────────────────────────

interface MetricProps {
  label: string;
  value: string | number;
  unit?: string;
  color: string;
}

const MetricCard = ({ label, value, unit, color }: MetricProps) => (
  <View style={styles.metricCard}>
    <Text style={styles.metricLabel}>{label}</Text>
    <Text style={[styles.metricValue, { color }]}>
      {value}
      {unit ? <Text style={styles.metricUnit}> {unit}</Text> : null}
    </Text>
  </View>
);

// ─── Shared centred layout ────────────────────────────────────────────────────

interface CentreScreenProps {
  emoji: string;
  title: string;
  subtitle: string;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  pill?: React.ReactNode;
}

const CentreScreen = ({
  emoji, title, subtitle,
  primaryLabel, onPrimary,
  secondaryLabel, onSecondary,
  pill,
}: CentreScreenProps) => (
  <SafeAreaView style={styles.root}>
    <View style={styles.topRule} />
    <View style={styles.centreBox}>
      <Text style={styles.bigEmoji}>{emoji}</Text>
      {pill}
      <Text style={styles.screenTitle}>{title}</Text>
      <Text style={styles.screenSub}>{subtitle}</Text>
      <TouchableOpacity
        style={styles.primaryBtn}
        onPress={onPrimary}
        accessibilityRole="button"
        accessibilityLabel={primaryLabel}
      >
        <Text style={styles.primaryBtnText}>{primaryLabel}</Text>
      </TouchableOpacity>
      {secondaryLabel && onSecondary && (
        <TouchableOpacity
          style={styles.ghostBtn}
          onPress={onSecondary}
          accessibilityRole="button"
        >
          <Text style={styles.ghostBtnText}>{secondaryLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  </SafeAreaView>
);

// ─── Web fallback ─────────────────────────────────────────────────────────────

function WebFallback() {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, []);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.topRule} />
      <Animated.View style={[styles.centreBox, { opacity: fadeAnim }]}>
        <Text style={styles.bigEmoji}>📱</Text>
        <View style={styles.rolePill}>
          <PulseDot color={ACCENT} />
          <Text style={styles.rolePillText}>MOBILE ONLY FEATURE</Text>
        </View>
        <Text style={styles.screenTitle}>Camera Required</Text>
        <Text style={styles.screenSub}>
          AI drip detection uses the device camera and an on-board TFLite model.
          Please open this screen on a physical Android or iOS device.
        </Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Return to dashboard"
        >
          <Text style={styles.primaryBtnText}>← Return to Dashboard</Text>
        </TouchableOpacity>
      </Animated.View>
    </SafeAreaView>
  );
}

// ─── Permission screen ────────────────────────────────────────────────────────

function PermissionScreen({ onRequest }: { onRequest: () => void }) {
  return (
    <CentreScreen
      emoji="📷"
      title="Camera Permission"
      subtitle="Live IV drip analysis requires camera access. Your feed is processed entirely on-device — nothing is uploaded."
      primaryLabel="Grant Camera Access"
      onPrimary={onRequest}
      secondaryLabel="Not Now"
      onSecondary={() => router.back()}
    />
  );
}

// ─── Mobile monitor ───────────────────────────────────────────────────────────

function MobileMonitor() {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device      = useCameraDevice('back');
  const modelResult = useTensorflowModel(require('../assets/best_float32.tflite'));
  const model       = modelResult?.state === 'loaded' ? modelResult.model : null;

  const [aiStatus,  setAiStatus]  = useState<AIStatus>('initializing');
  const [detection, setDetection] = useState<DetectionResult | null>(null);

  // Mutable counters — stored in refs so they are readable inside the worklet
  // bridge callback without causing stale-closure bugs.
  const dropCountRef  = useRef(0);
  const dropTimesRef  = useRef<number[]>([]);
  const frameCountRef = useRef(0);
  const sessionStart  = useRef(Date.now());

  const hudOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => { requestPermission(); }, []);

  useEffect(() => {
    if (modelResult?.state === 'loaded') setAiStatus('ready');
    if (modelResult?.state === 'error')  setAiStatus('error');
  }, [modelResult?.state]);

  useEffect(() => {
    if (aiStatus === 'ready' || aiStatus === 'detecting') {
      Animated.timing(hudOpacity, { toValue: 1, duration: 500, useNativeDriver: true }).start();
    }
  }, [aiStatus]);

  /**
   * handleInferenceResult — runs on the JS main thread.
   *
   * Receives the raw TFLite output as a plain number[] from the worklet,
   * performs all parsing and state logic here (not in the worklet).
   */
  const handleInferenceResult = useCallback((rawOutput: number[]) => {
    const boxes       = parseYoloOutput(transposeYoloOutput(rawOutput));
    const dropsFound  = boxes.length;

    if (dropsFound > 0) {
      dropCountRef.current += dropsFound;
      const now = Date.now();
      for (let i = 0; i < dropsFound; i++) dropTimesRef.current.push(now);
      
      console.log(`[JS Thread] Detected ${dropsFound} drop(s)! Total: ${dropCountRef.current}`);
    }

    // Prune timestamps outside the rolling window
    const cutoff = Date.now() - DPM_WINDOW_SEC * 1000;
    dropTimesRef.current = dropTimesRef.current.filter((t) => t >= cutoff);

    // DPM — normalised to the actual elapsed session time up to DPM_WINDOW_SEC
    const windowSec = Math.min(
      (Date.now() - sessionStart.current) / 1000,
      DPM_WINDOW_SEC
    );
    const dpm = windowSec > 2
      ? (dropTimesRef.current.length / windowSec) * 60
      : 0;

    // Alert level based on DPM thresholds (standard adult IV: 20–60 dpm)
    let alertLevel: 0 | 1 | 2 | 3 = 0;
    let label = 'Normal flow';
    if (dpm === 0 && windowSec > 10) {
      alertLevel = 3; label = 'Flow stopped';
    } else if (dpm > 0 && dpm < 10) {
      alertLevel = 2; label = 'Low flow';
    } else if (dpm >= 10 && dpm < 18) {
      alertLevel = 1; label = 'Flow degrading';
    }

    const topConf = boxes.length > 0
      ? Math.max(...boxes.map((b) => b.confidence))
      : detection?.confidence ?? 0;

    // Only update state if we found drops (to avoid clearing the screen too fast)
    // Or if flow has stopped
    if (dropsFound > 0 || dpm === 0) {
      setDetection({
        label,
        confidence: topConf,
        alertLevel,
        dropCount: dropCountRef.current,
        dpm: Math.round(dpm * 10) / 10,
      });
      setAiStatus('detecting');
    }
  }, []);   // intentionally empty — accesses only refs and pure functions

  // 1. CREATE THE BRIDGE (This explicitly wraps the function for Worklets)
  const handleInferenceResultJS = Worklets.createRunOnJS(handleInferenceResult);

  /**
   * frameProcessor — executes on the VisionCamera background thread (Worklet).
   *
   * Worklet rules strictly followed:
   * • 'worklet' pragma required as the first statement
   * • No JS heap reads (no setState, no closures over mutable JS state)
   * • model is read from the closure — it is stable (null or loaded model)
   * • runOnJS bridges the output back to the main thread as a plain array
   * • Frame throttled by frameCountRef (incremented each call)
   */
  const frameProcessor = useFrameProcessor(
    (frame: Frame) => {     
      'worklet';

      frameCountRef.current += 1;
      if (frameCountRef.current % FRAME_SKIP !== 0) return;
      if (model == null) return;

      try {
        // 🟢 1. Resize frame to 640x640 using the C++ native resizer
        const resized = resize(frame, {
          scale: { width: 640, height: 640 },
          pixelFormat: 'rgb',
          dataType: 'float32',
        });

        // 🟢 2. Feed the perfect 640x640 image to the model
        const outputs = model.runSync([resized]);
        
        const raw = outputs[0] as Float32Array;
        if (!raw || raw.length === 0) return;

        // 🟢 3. FIRE THE BRIDGE
        handleInferenceResultJS(Array.from(raw));

      } catch (error: any) {
        console.log("❌ AI INFERENCE ERROR: ", error.message || error); 
      }
    },
    [model, handleInferenceResultJS]
  );

  // ── Render guards ──────────────────────────────────────────────────────────

  if (!hasPermission) return <PermissionScreen onRequest={requestPermission} />;

  if (!device) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={[styles.centreBox, { gap: 16 }]}>
          <ActivityIndicator color={ACCENT} size="large" />
          <Text style={styles.screenSub}>Locating camera…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const alertColor  = detection ? ALERT_COLORS[detection.alertLevel] : ACCENT;
  const rgb         = hexToRgb(alertColor);

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.topRule} />

      {/* ── Header ── */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.backBtnText}>‹  Back</Text>
        </TouchableOpacity>

        {/* Role pill color updates reactively with alertLevel */}
        <View style={[
          styles.rolePill,
          { backgroundColor: `rgba(${rgb},0.12)`, borderColor: `rgba(${rgb},0.3)` },
        ]}>
          <PulseDot color={alertColor} />
          <Text style={[styles.rolePillText, { color: alertColor }]}>
            IV MONITOR LIVE
          </Text>
        </View>
      </View>

      {/* ── Camera viewport ── */}
      <View style={styles.cameraWrapper}>
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive
          frameProcessor={model ? frameProcessor : undefined}
          pixelFormat="rgb" 
        />

        <Reticle color={alertColor} />
        {aiStatus !== 'initializing' && <ScanLine color={alertColor} />}

        {aiStatus === 'initializing' && (
          <View style={styles.initOverlay}>
            <ActivityIndicator color="#FFFFFF" size="large" />
            <Text style={styles.initText}>Loading AI model…</Text>
          </View>
        )}
      </View>

      {/* ── HUD ── */}
      <Animated.View style={[styles.hud, { opacity: hudOpacity }]}>

        {/* Status row */}
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: alertColor }]} />
          <Text style={styles.statusText}>{STATUS_LABELS[aiStatus]}</Text>
          {detection && aiStatus === 'detecting' && (
            <Text style={[styles.statusBadge, { color: alertColor }]}>
              {detection.label.toUpperCase()}
            </Text>
          )}
        </View>

        {/* 3-card metric row */}
        {detection && (
          <View style={styles.metricRow}>
            <MetricCard
              label="DROP COUNT"
              value={detection.dropCount}
              color={alertColor}
            />
            <MetricCard
              label="FLOW RATE"
              value={detection.dpm.toFixed(1)}
              unit="dpm"
              color={alertColor}
            />
            <MetricCard
              label="CONFIDENCE"
              value={`${(detection.confidence * 100).toFixed(0)}%`}
              color={alertColor}
            />
          </View>
        )}

        <Text style={styles.hint}>
          Centre the drip chamber inside the bracket and hold steady.
        </Text>
      </Animated.View>
    </SafeAreaView>
  );
}

// ─── Root export ──────────────────────────────────────────────────────────────

export default function IVMonitorScreen() {
  if (Platform.OS === 'web') return <WebFallback />;
  return <MobileMonitor />;
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const CORNER_SIZE  = 28;
const CORNER_WIDTH = 3;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1120' },

  topRule: { height: 3, backgroundColor: ACCENT },

  // ── Header ──
  headerRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 14,
  },
  backBtn:     { paddingVertical: 4 },
  backBtnText: { color: '#38BDF8', fontSize: 16, fontWeight: '600', letterSpacing: 0.2 },

  rolePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5,
  },
  rolePillText: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },

  pulseDot: { width: 6, height: 6, borderRadius: 3 },

  // ── Camera ──
  cameraWrapper: {
    marginHorizontal: 20, borderRadius: 20,
    overflow: 'hidden', flex: 1, backgroundColor: '#000',
  },

  // ── Reticle ──
  reticleOuter: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  corner:       { position: 'absolute', width: CORNER_SIZE, height: CORNER_SIZE },
  cornerTL: { top: '30%', left: '15%',    borderTopWidth: CORNER_WIDTH,    borderLeftWidth: CORNER_WIDTH,  borderTopLeftRadius: 6 },
  cornerTR: { top: '30%', right: '15%',   borderTopWidth: CORNER_WIDTH,    borderRightWidth: CORNER_WIDTH, borderTopRightRadius: 6 },
  cornerBL: { bottom: '30%', left: '15%', borderBottomWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH,  borderBottomLeftRadius: 6 },
  cornerBR: { bottom: '30%', right: '15%',borderBottomWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderBottomRightRadius: 6 },

  scanLine: {
    position: 'absolute', left: '15%', right: '15%', top: '30%', height: 2, opacity: 0.7,
  },

  // ── Init overlay ──
  initOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center', alignItems: 'center', gap: 16,
  },
  initText: { color: '#F1F5F9', fontSize: 15, fontWeight: '600' },

  // ── HUD ──
  hud: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 },

  statusRow:   { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  statusDot:   { width: 8, height: 8, borderRadius: 4 },
  statusText:  { color: '#94A3B8', fontSize: 13, fontWeight: '500', flex: 1 },
  statusBadge: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },

  metricRow:  { flexDirection: 'row', gap: 10, marginBottom: 12 },
  metricCard: {
    flex: 1, backgroundColor: '#111827', borderRadius: 12,
    borderWidth: 1, borderColor: '#1E293B', padding: 12, alignItems: 'center',
  },
  metricLabel: {
    color: '#475569', fontSize: 9, fontWeight: '700',
    letterSpacing: 1.1, marginBottom: 5,
  },
  metricValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5, lineHeight: 26 },
  metricUnit:  { fontSize: 11, fontWeight: '500', color: '#64748B' },

  hint: { color: '#334155', fontSize: 12, textAlign: 'center', lineHeight: 18 },

  // ── Shared centred screens ──
  centreBox: {
    flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32,
  },
  bigEmoji:    { fontSize: 72, marginBottom: 24 },
  screenTitle: {
    color: '#F8FAFC', fontSize: 28, fontWeight: '800',
    letterSpacing: -0.5, marginBottom: 12, textAlign: 'center',
  },
  screenSub: {
    color: '#64748B', fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 32,
  },
  primaryBtn: {
    backgroundColor: ACCENT, borderRadius: 14,
    paddingVertical: 16, paddingHorizontal: 32,
    width: '100%', alignItems: 'center', marginBottom: 12,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },

  ghostBtn:     { paddingVertical: 12, paddingHorizontal: 32 },
  ghostBtnText: { color: '#475569', fontSize: 15, fontWeight: '600' },
});
