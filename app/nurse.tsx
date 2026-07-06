/**
 * nurse.tsx — Nursing Staff Authentication
 *
 * Hospital design additions over the base version:
 *   • Live duty-clock + automatic shift label matching index.tsx
 *   • ECG sweep behind the header title (nursing blue, 25% opacity)
 *   • Vital-signs mini-strip (WARD · ALERTS · SYS) — matches the main portal
 *   • "Staff ID / Full Name" replacing generic "name" — hospital ID card format
 *   • Field sublabels give clinical context (NMC, ward administrator, etc.)
 *   • Monospace input font — matches clinical monitor readout panels
 *   • Submit button shows 🔐 icon and reads "Authenticate · Enter Station"
 *   • Compliance warning box — NMC Code and hospital IT policy reference
 *   • Footer nudges the nurse toward the ward-assignment step after sign-in
 *   • Language matches NHS/AIIMS clinical staff portal conventions throughout
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Animated,
  ActivityIndicator,
  Alert,
  Easing,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';

// ─── Constants ────────────────────────────────────────────────────────────────

const NURSE_CREDENTIALS = { email: 'nurse', password: '1234' } as const;

const ACCENT     = '#0EA5E9';
const ACCENT_DIM = 'rgba(14,165,233,0.08)';
const ACCENT_BDR = 'rgba(14,165,233,0.20)';
const ECG_CYCLE  = 2800;

// ─── Types ────────────────────────────────────────────────────────────────────

interface FormState  { name: string; email: string; password: string }
interface FieldErrors { name?: string; email?: string; password?: string }
type FieldKey = keyof FormState;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function validate(form: FormState): FieldErrors {
  const e: FieldErrors = {};
  if (!form.name.trim())  e.name     = 'Staff ID / full name is required.';
  if (!form.email.trim()) e.email    = 'NMC email is required.';
  if (!form.password)     e.password = 'Passcode is required.';
  return e;
}

function getShiftLabel(h: number) {
  if (h >= 6  && h < 14) return 'Morning Shift  06:00 – 14:00';
  if (h >= 14 && h < 22) return 'Evening Shift  14:00 – 22:00';
  return 'Night Shift  22:00 – 06:00';
}

// ─── ECG sweep ────────────────────────────────────────────────────────────────

const EcgSweep = () => {
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.timing(x, { toValue: 1, duration: ECG_CYCLE, easing: Easing.linear, useNativeDriver: true })
    ).start();
  }, []);

  const tx = x.interpolate({ inputRange: [0, 1], outputRange: [-80, 420] });

  return (
    <Animated.View style={[styles.ecgWrap, { transform: [{ translateX: tx }] }]} pointerEvents="none">
      <View style={styles.ecgHead} />
      {[0.5, 0.28, 0.13, 0.05].map((op, i) => (
        <View key={i} style={[styles.ecgTrail, { opacity: op, width: 20 + i * 18, right: 3 + i * 22 }]} />
      ))}
    </Animated.View>
  );
};

// ─── Vital chip ───────────────────────────────────────────────────────────────

const VitalChip = ({ label, value, blink }: { label: string; value: string; blink?: boolean }) => {
  const op = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!blink) return;
    Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 0.2, duration: 700, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1,   duration: 700, useNativeDriver: true }),
    ])).start();
  }, [blink]);
  return (
    <View style={styles.vitalChip}>
      <Animated.View style={[styles.vitalDot, { opacity: op }]} />
      <Text style={styles.vitalLabel}>{label}</Text>
      <Text style={styles.vitalValue}>{value}</Text>
    </View>
  );
};

// ─── Pulse dot ────────────────────────────────────────────────────────────────

const PulseDot = () => {
  const op = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 0.15, duration: 750, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1,    duration: 750, useNativeDriver: true }),
    ])).start();
  }, []);
  return <Animated.View style={[styles.pulseDot, { opacity: op }]} />;
};

// ─── Form field ───────────────────────────────────────────────────────────────

interface FieldProps {
  label:     string;
  sublabel?: string;
  error?:    string;
  innerRef?: React.Ref<TextInput>;
  inputProps: TextInputProps;
}

const FormField = ({ label, sublabel, error, innerRef, inputProps }: FieldProps) => {
  const shakeX  = useRef(new Animated.Value(0)).current;
const prevErr = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error !== prevErr.current) {
      Animated.sequence([
        Animated.timing(shakeX, { toValue:  6, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: -6, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue:  4, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue:  0, duration: 55, useNativeDriver: true }),
      ]).start();
    }
    prevErr.current = error;
  }, [error]);

  return (
    <Animated.View style={[styles.fieldWrapper, { transform: [{ translateX: shakeX }] }]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {sublabel ? <Text style={styles.fieldSub}>{sublabel}</Text> : null}
      </View>
      <TextInput
        ref={innerRef}
        placeholderTextColor="#334155"
        style={[styles.input, Boolean(error) && styles.inputError]}
        {...inputProps}
      />
      {Boolean(error) && (
        <View style={styles.errorRow}>
          <Text style={styles.errorIcon}>⚠</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
    </Animated.View>
  );
};

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function NurseLogin() {
  const router = useRouter();

  const [form,      setForm]      = useState<FormState>({ name: '', email: '', password: '' });
  const [errors,    setErrors]    = useState<FieldErrors>({});
  const [showPwd,   setShowPwd]   = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [clockStr,  setClockStr]  = useState('--:--:--');
  const [shiftStr,  setShiftStr]  = useState('');

  const emailRef    = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const headerAnim  = useRef(new Animated.Value(0)).current;
  const cardAnim    = useRef(new Animated.Value(0)).current;

  // Live clock
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const p   = (n: number) => n.toString().padStart(2, '0');
      setClockStr(`${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`);
      setShiftStr(getShiftLabel(now.getHours()));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // Entrance
  useEffect(() => {
    Animated.sequence([
      Animated.timing(headerAnim, { toValue: 1, duration: 360, useNativeDriver: true }),
      Animated.timing(cardAnim,   { toValue: 1, duration: 320, useNativeDriver: true }),
    ]).start();
  }, []);

  const updateField = useCallback(
    (key: FieldKey) => (value: string) => {
      setForm((prev) => ({ ...prev, [key]: value }));
      if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    },
    [errors]
  );

  const handleLogin = useCallback(async () => {
    const errs = validate(form);
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }

    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 800));

    const ok = form.email.toLowerCase().trim() === NURSE_CREDENTIALS.email
            && form.password === NURSE_CREDENTIALS.password;

    if (ok) {
      router.replace(`/dashboard?role=nurse&name=${encodeURIComponent(form.name.trim())}`);
    } else {
      setIsLoading(false);
      setErrors({ password: 'Invalid credentials. Access denied.' });
      Alert.alert(
        'Authentication Failed',
        'Credentials not recognised. Contact your ward administrator if the issue persists.',
        [{ text: 'OK' }]
      );
    }
  }, [form, router]);

  const headerSlide = headerAnim.interpolate({ inputRange: [0, 1], outputRange: [-18, 0] });
  const cardSlide   = cardAnim.interpolate({   inputRange: [0, 1], outputRange: [22, 0]  });

  return (
    <SafeAreaView style={styles.root}>
      {/* Nursing-blue top rule */}
      <View style={styles.topRule} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── Header ── */}
          <Animated.View style={[styles.header, { opacity: headerAnim, transform: [{ translateY: headerSlide }] }]}>

            {/* ECG sweep sits behind the role pill + title */}
            <View style={styles.ecgBand} pointerEvents="none">
              <EcgSweep />
            </View>

            {/* Back */}
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Return to portal selection"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={styles.backBtnText}>‹  All Portals</Text>
            </TouchableOpacity>

            {/* Role pill + live clock */}
            <View style={styles.headerMeta}>
              <View style={styles.rolePill}>
                <PulseDot />
                <Text style={styles.rolePillText}>NURSING STAFF ACCESS</Text>
              </View>
              <View style={styles.clockBox}>
                <Text style={styles.clockTime}>{clockStr}</Text>
              </View>
            </View>

            <Text style={styles.pageTitle}>Staff Sign-In</Text>
            <Text style={styles.pageSubtitle}>KIT Multi-Specialty Hospital · Nursing Station</Text>

            {/* Shift label */}
            <View style={styles.shiftBadge}>
              <Text style={styles.shiftText}>{shiftStr}</Text>
            </View>

            {/* Vital strip */}
            <View style={styles.vitalsRow}>
              <VitalChip label="WARD"   value="Live" blink />
              <View style={styles.vitalDivider} />
              <VitalChip label="ALERTS" value="—" />
              <View style={styles.vitalDivider} />
              <VitalChip label="SYS"    value="ON" />
            </View>
          </Animated.View>

          {/* ── Form card ── */}
          <Animated.View style={[styles.card, { opacity: cardAnim, transform: [{ translateY: cardSlide }] }]}>

            <View style={styles.cardStrip} />

            {/* Card module label */}
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardHeaderLabel}>AUTHENTICATION PANEL</Text>
              <Text style={styles.cardHeaderSub}>MOD-NST · Nursing Station</Text>
            </View>

            <View style={styles.cardBody}>

              {/* Staff ID */}
              <FormField
                label="Staff ID / Full Name"
                sublabel="As printed on your hospital ID card"
                error={errors.name}
                inputProps={{
                  placeholder: 'e.g. RN Gokulraj P · NS-2041',
                  value: form.name,
                  onChangeText: updateField('name'),
                  autoCapitalize: 'words',
                  autoCorrect: false,
                  returnKeyType: 'next',
                  onSubmitEditing: () => emailRef.current?.focus(),
                  editable: !isLoading,
                }}
              />

              {/* NMC email */}
              <FormField
                label="NMC Email"
                sublabel="Nursing & Midwifery Council registered address"
                error={errors.email}
                innerRef={emailRef}
                inputProps={{
                  placeholder: 'nurse@kit.edu',
                  value: form.email,
                  onChangeText: updateField('email'),
                  keyboardType: 'email-address',
                  autoCapitalize: 'none',
                  autoCorrect: false,
                  returnKeyType: 'next',
                  onSubmitEditing: () => passwordRef.current?.focus(),
                  editable: !isLoading,
                }}
              />

              {/* Passcode with show/hide */}
              <View style={styles.fieldWrapper}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Passcode</Text>
                  <Text style={styles.fieldSub}>Assigned by ward administrator</Text>
                </View>
                <View style={styles.passwordRow}>
                  <TextInput
                    ref={passwordRef}
                    placeholder="••••••••"
                    placeholderTextColor="#334155"
                    value={form.password}
                    onChangeText={updateField('password')}
                    secureTextEntry={!showPwd}
                    returnKeyType="done"
                    onSubmitEditing={handleLogin}
                    editable={!isLoading}
                    style={[styles.input, styles.passwordInput, errors.password && styles.inputError]}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPwd((v) => !v)}
                    style={styles.eyeBtn}
                    accessibilityLabel={showPwd ? 'Hide passcode' : 'Reveal passcode'}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.eyeIcon}>{showPwd ? '🙈' : '👁️'}</Text>
                  </TouchableOpacity>
                </View>
                {errors.password && (
                  <View style={styles.errorRow}>
                    <Text style={styles.errorIcon}>⚠</Text>
                    <Text style={styles.errorText}>{errors.password}</Text>
                  </View>
                )}
              </View>

              {/* Authenticate */}
              <TouchableOpacity
                style={[styles.submitBtn, isLoading && styles.submitBtnBusy]}
                onPress={handleLogin}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Authenticate and enter Nurse Station"
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <>
                    <Text style={styles.submitIcon}>🔐</Text>
                    <Text style={styles.submitText}>Enter Nurse Station</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Compliance note */}
              <View style={styles.complianceBox}>
                <Text style={styles.complianceSymbol}>⚕</Text>
                <Text style={styles.complianceText}>
                  Access is logged and audited per hospital IT Policy §4.2.
                  Sharing credentials violates the NMC Code of Conduct.
                </Text>
              </View>

            </View>
          </Animated.View>

          {/* ── Footer ── */}
          <Animated.View style={[styles.footer, { opacity: cardAnim }]}>
            <Text style={styles.footerText}>
              After sign-in you will be prompted to assign your ward and beds for this shift.
            </Text>
          </Animated.View>

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:  { flex: 1, backgroundColor: '#060C18' },
  flex:  { flex: 1 },

  topRule: { height: 3, backgroundColor: ACCENT },

  scroll: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 52 },

  // ── Header ──
  header: { marginBottom: 22 },

  ecgBand: {
    position: 'absolute', top: 36, left: 0, right: 0,
    height: 50, overflow: 'hidden', opacity: 0.25,
  },
  ecgWrap:  { position: 'absolute', top: 10, flexDirection: 'row', alignItems: 'center' },
  ecgHead:  { width: 3, height: 30, borderRadius: 2, backgroundColor: ACCENT },
  ecgTrail: { position: 'absolute', height: 2, borderRadius: 1, backgroundColor: ACCENT, bottom: 14 },

  backBtn:     { alignSelf: 'flex-start', marginBottom: 20, paddingVertical: 4 },
  backBtnText: { color: '#38BDF8', fontSize: 16, fontWeight: '600', letterSpacing: 0.2 },

  headerMeta: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 14,
  },

  rolePill: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: ACCENT_DIM, borderWidth: 1, borderColor: ACCENT_BDR,
    borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6,
  },
  rolePillText: { color: ACCENT, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  pulseDot:     { width: 6, height: 6, borderRadius: 3, backgroundColor: ACCENT },

  clockBox: {
    backgroundColor: ACCENT_DIM, borderWidth: 1, borderColor: ACCENT_BDR,
    borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5,
  },
  clockTime: {
    color: ACCENT, fontSize: 13, fontWeight: '800', letterSpacing: 2,
    fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
  },

  pageTitle:    { color: '#F1F5F9', fontSize: 30, fontWeight: '800', letterSpacing: -0.7 },
  pageSubtitle: { color: '#475569', fontSize: 13, marginTop: 5, fontWeight: '500' },

  shiftBadge: {
    alignSelf: 'flex-start', marginTop: 10,
    backgroundColor: 'rgba(16,185,129,0.06)',
    borderWidth: 1, borderColor: 'rgba(16,185,129,0.16)',
    borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4,
  },
  shiftText: { color: '#10B981', fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },

  vitalsRow: {
    flexDirection: 'row', alignItems: 'center', marginTop: 14,
    backgroundColor: '#0B1628', borderRadius: 12, borderWidth: 1,
    borderColor: '#0F1E35', paddingVertical: 8, paddingHorizontal: 6,
  },
  vitalChip:    { flex: 1, alignItems: 'center', gap: 2 },
  vitalDot:     { width: 5, height: 5, borderRadius: 3, backgroundColor: ACCENT, marginBottom: 1 },
  vitalLabel:   { color: '#334155', fontSize: 8, fontWeight: '700', letterSpacing: 1 },
  vitalValue:   { color: ACCENT, fontSize: 13, fontWeight: '800' },
  vitalDivider: { width: StyleSheet.hairlineWidth, height: 22, backgroundColor: '#1E293B' },

  // ── Card ──
  card: {
    borderRadius: 18, backgroundColor: '#0D1628',
    borderWidth: 1, borderColor: '#1E293B', overflow: 'hidden',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 22, shadowOffset: { width: 0, height: 8 } },
      android: { elevation: 10 },
    }),
  },
  cardStrip: { height: 3, backgroundColor: ACCENT },

  cardHeaderRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#1E293B',
  },
  cardHeaderLabel: { color: '#334155', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  cardHeaderSub:   { color: '#1E293B', fontSize: 10, fontWeight: '600' },

  cardBody: { padding: 20 },

  // ── Fields ──
  fieldWrapper: { marginBottom: 18 },
  labelRow:     { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 7 },
  label:        { color: '#475569', fontSize: 10, fontWeight: '700', letterSpacing: 1.3, textTransform: 'uppercase' },
  fieldSub:     { color: '#1E293B', fontSize: 9,  fontWeight: '600' },

  input: {
    backgroundColor: '#060C18', borderRadius: 10, borderWidth: 1,
    borderColor: '#1E293B', paddingHorizontal: 14, paddingVertical: 13,
    fontSize: 15, color: '#CBD5E1', fontWeight: '500',
    fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
  },
  inputError: { borderColor: '#EF4444', backgroundColor: 'rgba(239,68,68,0.04)' },

  errorRow:  { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  errorIcon: { color: '#F87171', fontSize: 11 },
  errorText: { color: '#F87171', fontSize: 11, fontWeight: '600' },

  // Password
  passwordRow:   { flexDirection: 'row', alignItems: 'center' },
  passwordInput: { flex: 1, paddingRight: 46 },
  eyeBtn:        { position: 'absolute', right: 12, height: '100%', justifyContent: 'center' },
  eyeIcon:       { fontSize: 17 },

  // Submit
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: ACCENT, borderRadius: 12, paddingVertical: 15,
    marginTop: 10, minHeight: 52,
    ...Platform.select({
      ios:     { shadowColor: ACCENT, shadowOpacity: 0.38, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 6 },
    }),
  },
  submitBtnBusy: { opacity: 0.65 },
  submitIcon:    { fontSize: 15 },
  submitText:    { color: '#FFFFFF', fontSize: 15, fontWeight: '700', letterSpacing: 0.3 },

  // Compliance
  complianceBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 20,
    backgroundColor: 'rgba(14,165,233,0.04)', borderRadius: 10,
    borderWidth: 1, borderColor: '#0F1E35', padding: 12,
  },
  complianceSymbol: { color: '#1E3A5F', fontSize: 14, marginTop: 1 },
  complianceText:   { flex: 1, color: '#1E3A5F', fontSize: 11, lineHeight: 17, fontWeight: '500' },

  // Footer
  footer:     { marginTop: 28, paddingHorizontal: 4 },
  footerText: { color: '#1E293B', fontSize: 12, textAlign: 'center', lineHeight: 18 },
});
