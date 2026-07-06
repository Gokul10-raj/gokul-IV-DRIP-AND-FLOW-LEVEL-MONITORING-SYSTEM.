import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  Alert,
  ScrollView,
  Animated,
  ActivityIndicator,
  TextInputProps,
} from 'react-native';
import { useRouter } from 'expo-router';

// ─── Constants ────────────────────────────────────────────────────────────────

const DOCTOR_CREDENTIALS = { email: 'dr', password: '1234' } as const;

// ─── Types ────────────────────────────────────────────────────────────────────

interface FormState {
  name: string;
  email: string;
  password: string;
}

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
}

type FieldKey = keyof FormState;

// ─── Validation ───────────────────────────────────────────────────────────────

function validate(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.name.trim())    errors.name = 'Full name is required.';
  if (!form.email.trim())   errors.email = 'Doctor email is required.';
  if (!form.password)       errors.password = 'Password is required.';
  return errors;
}

// ─── FormField sub-component ──────────────────────────────────────────────────

// FIX: Separated the ref out into its own 'innerRef' prop and made it accept any React Ref
interface FieldProps {
  label: string;
  error?: string;
  innerRef?: React.Ref<TextInput>;
  inputProps: TextInputProps;
}

const FormField = ({ label, error, inputProps, innerRef }: FieldProps) => {
  const shakeAnim = useRef(new Animated.Value(0)).current;
  
  // FIX: Added 'undefined' as the explicit initial value
  const prevError  = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (error && error !== prevError.current) {
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue:  6, duration: 60, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -6, duration: 60, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue:  4, duration: 60, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue:  0, duration: 60, useNativeDriver: true }),
      ]).start();
    }
    prevError.current = error;
  }, [error]);

  return (
    <Animated.View
      style={[styles.fieldWrapper, { transform: [{ translateX: shakeAnim }] }]}
    >
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={innerRef} // FIX: Apply the ref directly to the TextInput here
        placeholderTextColor="#475569"
        style={[styles.input, Boolean(error) && styles.inputError]}
        {...inputProps}
      />
      {Boolean(error) && <Text style={styles.errorText}>{error}</Text>}
    </Animated.View>
  );
};

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function DoctorLogin() {
  const router = useRouter();

  const [form, setForm]               = useState<FormState>({ name: '', email: '', password: '' });
  const [errors, setErrors]           = useState<FieldErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading]     = useState(false);

  // Focus chain refs
  const emailRef    = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  // Entrance animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const cardAnim   = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(headerAnim, { toValue: 1, duration: 380, useNativeDriver: true }),
      Animated.timing(cardAnim,   { toValue: 1, duration: 340, useNativeDriver: true }),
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
    const newErrors = validate(form);
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsLoading(true);

    // Simulate auth network round-trip (replace with real Firebase Auth call)
    await new Promise((r) => setTimeout(r, 800));

    const emailMatch = form.email.toLowerCase().trim() === DOCTOR_CREDENTIALS.email;
    const passMatch  = form.password === DOCTOR_CREDENTIALS.password;

    if (emailMatch && passMatch) {
      const encodedName = encodeURIComponent(form.name.trim());
      router.replace(`/dashboard?role=doctor&name=${encodedName}`);
    } else {
      setIsLoading(false);
      setErrors({ password: 'Incorrect email or password.' });
      Alert.alert(
        'Access Denied',
        'The credentials you entered are incorrect. Please try again.',
        [{ text: 'OK' }]
      );
    }
  }, [form, router]);

  const headerTranslate = headerAnim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] });
  const cardTranslate   = cardAnim.interpolate({   inputRange: [0, 1], outputRange: [24, 0]  });

  return (
    <SafeAreaView style={styles.root}>
      {/* Doctor portal top accent — green, distinct from nurse's blue */}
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
          <Animated.View
            style={[
              styles.header,
              { opacity: headerAnim, transform: [{ translateY: headerTranslate }] },
            ]}
          >
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Go back to portals"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={styles.backBtnText}>‹  Portals</Text>
            </TouchableOpacity>

            <View style={styles.rolePill}>
              <View style={styles.rolePillDot} />
              <Text style={styles.rolePillText}>PHYSICIAN ACCESS</Text>
            </View>

            <Text style={styles.pageTitle}>Secure Sign In</Text>
            <Text style={styles.pageSubtitle}>
              KIT Multi-Specialty · Doctor Portal
            </Text>
          </Animated.View>

          {/* ── Form Card ── */}
          <Animated.View
            style={[
              styles.card,
              { opacity: cardAnim, transform: [{ translateY: cardTranslate }] },
            ]}
          >
            <View style={styles.cardStrip} />

            <View style={styles.cardBody}>
              <FormField
                label="Attending Doctor Name"
                error={errors.name}
                inputProps={{
                  placeholder: 'e.g. Dr. Sivamani',
                  value: form.name,
                  onChangeText: updateField('name'),
                  autoCapitalize: 'words',
                  autoCorrect: false,
                  returnKeyType: 'next',
                  onSubmitEditing: () => emailRef.current?.focus(),
                  editable: !isLoading,
                }}
              />

              <FormField
                label="Doctor Email"
                error={errors.email}
                innerRef={emailRef} // FIX: Passed as the new separate prop
                inputProps={{
                  placeholder: 'dr@kit.edu',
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

              {/* Password with show/hide toggle */}
              <View style={styles.fieldWrapper}>
                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordRow}>
                  <TextInput
                    ref={passwordRef}
                    placeholder="••••••••"
                    placeholderTextColor="#475569"
                    value={form.password}
                    onChangeText={updateField('password')}
                    secureTextEntry={!showPassword}
                    returnKeyType="done"
                    onSubmitEditing={handleLogin}
                    editable={!isLoading}
                    style={[
                      styles.input,
                      styles.passwordInput,
                      errors.password && styles.inputError,
                    ]}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((v) => !v)}
                    style={styles.eyeBtn}
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.eyeIcon}>{showPassword ? '🙈' : '👁️'}</Text>
                  </TouchableOpacity>
                </View>
                {errors.password && (
                  <Text style={styles.errorText}>{errors.password}</Text>
                )}
              </View>

              {/* Submit */}
              <TouchableOpacity
                style={[styles.submitBtn, isLoading && styles.submitBtnLoading]}
                onPress={handleLogin}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Sign in to Doctor Portal"
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.submitBtnText}>Enter Doctor Portal  →</Text>
                )}
              </TouchableOpacity>

              <Text style={styles.hintText}>
                Access restricted to authorised KIT medical officers only.
              </Text>
            </View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

/** Doctor accent: emerald green — mirrors the card color from index.tsx */
const ACCENT = '#10B981';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1120' },
  flex: { flex: 1 },

  topRule: { height: 3, backgroundColor: ACCENT },

  scroll: {
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 48,
  },

  // ── Header ──
  header: { marginBottom: 28 },

  backBtn: { alignSelf: 'flex-start', marginBottom: 24, paddingVertical: 4 },
  backBtnText: { color: '#38BDF8', fontSize: 16, fontWeight: '600', letterSpacing: 0.2 },

  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.25)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
    gap: 6,
    marginBottom: 16,
  },
  rolePillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: ACCENT,
  },
  rolePillText: {
    color: ACCENT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },

  pageTitle: {
    color: '#F8FAFC',
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  pageSubtitle: {
    color: '#475569',
    fontSize: 14,
    marginTop: 6,
    fontWeight: '500',
  },

  // ── Card ──
  card: {
    borderRadius: 20,
    backgroundColor: '#111827',
    borderWidth: 1,
    borderColor: '#1E293B',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.4,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 8 },
      },
      android: { elevation: 10 },
    }),
  },

  cardStrip: { height: 4, backgroundColor: ACCENT },
  cardBody:  { padding: 24 },

  // ── Fields ──
  fieldWrapper: { marginBottom: 20 },

  label: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 8,
  },

  input: {
    backgroundColor: '#0B1120',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E293B',
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#F1F5F9',
    fontWeight: '500',
  },

  inputError: {
    borderColor: '#EF4444',
    backgroundColor: 'rgba(239,68,68,0.05)',
  },

  errorText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 6,
    marginLeft: 2,
  },

  // ── Password ──
  passwordRow:  { flexDirection: 'row', alignItems: 'center' },
  passwordInput: { flex: 1, paddingRight: 48 },
  eyeBtn: {
    position: 'absolute',
    right: 14,
    height: '100%',
    justifyContent: 'center',
  },
  eyeIcon: { fontSize: 18 },

  // ── Submit ──
  submitBtn: {
    backgroundColor: ACCENT,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 52,
    ...Platform.select({
      ios: {
        shadowColor: ACCENT,
        shadowOpacity: 0.35,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 6 },
    }),
  },
  submitBtnLoading: { opacity: 0.7 },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  hintText: {
    color: '#334155',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 20,
    lineHeight: 18,
  },
});