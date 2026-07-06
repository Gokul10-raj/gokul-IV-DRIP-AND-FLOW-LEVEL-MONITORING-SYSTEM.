import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, ActivityIndicator, SafeAreaView,
  StatusBar, Dimensions, TouchableOpacity, Modal, TextInput,
  KeyboardAvoidingView, ScrollView, Platform, Animated, Easing
} from 'react-native';
import { ref, onValue, push, set, update } from 'firebase/database';
import { database } from '../firebaseConfig';
import { useRouter, useLocalSearchParams } from 'expo-router';

const { width, height } = Dimensions.get('window');
const cardWidth = width / 2 - 24;

// ─── DESIGN TOKENS ──────────────────────────────────────────────────────────
const COLORS = {
  // Base
  bg:           '#060A12',
  surface:      '#0D1421',
  surfaceRaised:'#111827',
  border:       '#1E293B',
  borderLight:  '#263347',

  // Text
  textPrimary:  '#F0F4FF',
  textSecondary:'#8899AA',
  textMuted:    '#445566',

  // Brand
  accent:       '#00D4FF',
  accentDim:    '#00D4FF22',
  accentGlow:   '#00D4FF44',

  // Alerts (clinical)
  ok:           '#00E396',
  okDim:        '#00E39620',
  warn:         '#FFB800',
  warnDim:      '#FFB80020',
  alert:        '#FF6B35',
  alertDim:     '#FF6B3520',
  critical:     '#FF2D55',
  criticalDim:  '#FF2D5520',
};

const HOSPITAL_WARDS = [
  { id: 'icu_a',     name: 'Intensive Care Unit',  sub: 'ICU-A',    icon: '⚡', color: COLORS.critical },
  { id: 'general_1', name: 'General Ward',         sub: 'Ward 1',   icon: '🛏', color: COLORS.accent },
  { id: 'er_triage', name: 'Emergency Room',       sub: 'Triage',   icon: '🚑', color: COLORS.warn },
  { id: 'maternity', name: 'Maternity Ward',       sub: 'OB/GYN',   icon: '💠', color: COLORS.ok },
];

const getStatusColor = (level: number): string => {
  switch (level) {
    case 0:  return COLORS.ok;
    case 1:  return COLORS.warn;
    case 2:  return COLORS.alert;
    case 3:  return COLORS.critical;
    default: return COLORS.textMuted;
  }
};
const getStatusLabel = (level: number): string => {
  switch (level) {
    case 0:  return 'NOMINAL';
    case 1:  return 'CAUTION';
    case 2:  return 'ALERT';
    case 3:  return 'CRITICAL';
    default: return 'UNKNOWN';
  }
};

// ─── PULSE RING ANIMATION ────────────────────────────────────────────────────
const PulseRing = ({ color, active }: { color: string; active: boolean }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.8)).current;

  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, { toValue: 1.6, duration: 900, useNativeDriver: true, easing: Easing.out(Easing.ease) }),
          Animated.timing(scale, { toValue: 1, duration: 0, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0, duration: 900, useNativeDriver: true, easing: Easing.out(Easing.ease) }),
          Animated.timing(opacity, { toValue: 0.8, duration: 0, useNativeDriver: true }),
        ]),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active]);

  if (!active) return null;
  return (
    <Animated.View style={{
      position: 'absolute', width: 10, height: 10, borderRadius: 5,
      backgroundColor: color, transform: [{ scale }], opacity,
    }} />
  );
};

// ─── BLINKING ALERT TEXT ─────────────────────────────────────────────────────
const BlinkingAlertText = ({ status, alertLevel, color, style }: any) => {
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    if (alertLevel >= 2) {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(fadeAnim, { toValue: 0.15, duration: 350, useNativeDriver: true }),
          Animated.timing(fadeAnim, { toValue: 1, duration: 350, useNativeDriver: true }),
        ])
      );
      loop.start();
    } else {
      fadeAnim.setValue(1);
    }
    return () => loop?.stop();
  }, [alertLevel]);

  const displayText = status === 'CRITICAL: EMPTY/STOPPED' ? '⬛ FLOW STOPPED' : status;
  return (
    <Animated.Text style={[style, { color, opacity: fadeAnim }]}>
      {displayText}
    </Animated.Text>
  );
};

// ─── SPARKLINE COMPONENT ─────────────────────────────────────────────────────
const FlowSparkline = ({ flowHistory, color }: { flowHistory: number[]; color: string }) => {
  if (!flowHistory || flowHistory.length < 2) {
    return (
      <View style={sparkStyles.empty}>
        <Text style={sparkStyles.emptyText}>NO HISTORY AVAILABLE</Text>
      </View>
    );
  }

  const W = 300, H = 70, PAD = 6;
  const data = flowHistory.slice(-20);
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const pts = data.map((v, i) => {
    const x = PAD + (i / (data.length - 1)) * (W - PAD * 2);
    const y = PAD + (1 - (v - min) / range) * (H - PAD * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const areaPath =
    `M ${pts[0]} ` + pts.slice(1).map(p => `L ${p}`).join(' ') +
    ` L ${(PAD + W - PAD * 2).toFixed(1)},${(H - PAD).toFixed(1)}` +
    ` L ${PAD},${(H - PAD).toFixed(1)} Z`;

  return (
    <View style={sparkStyles.container}>
      <View style={sparkStyles.header}>
        <Text style={sparkStyles.title}>FLOW RATE HISTORY</Text>
        <Text style={sparkStyles.count}>{data.length} readings</Text>
      </View>
      <View style={sparkStyles.chart}>
        {Platform.OS === 'web' ? (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block' } as any}>
            <defs>
              <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.3" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#grad)" />
            <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2.5"
              strokeLinejoin="round" strokeLinecap="round" />
            {(() => { const [cx, cy] = pts[pts.length - 1].split(',');
              return <circle cx={cx} cy={cy} r="4" fill={color} />;
            })()}
          </svg>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: H, gap: 2 }}>
            {data.map((v, i) => {
              const barH = Math.max(4, ((v - min) / range) * (H - 8));
              return (
                <View key={i} style={{
                  flex: 1, height: barH, backgroundColor: color,
                  opacity: 0.3 + (i / data.length) * 0.7, borderRadius: 2,
                }} />
              );
            })}
          </View>
        )}
        <View style={sparkStyles.footer}>
          <Text style={sparkStyles.footerText}>↓ {min.toFixed(0)} dpm</Text>
          <Text style={sparkStyles.footerText}>↑ {max.toFixed(0)} dpm</Text>
        </View>
      </View>
    </View>
  );
};

const sparkStyles = StyleSheet.create({
  container:  { marginTop: 20 },
  header:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title:      { fontSize: 11, color: COLORS.textMuted, fontWeight: '800', letterSpacing: 2 },
  count:      { fontSize: 11, color: COLORS.textMuted },
  chart:      { backgroundColor: COLORS.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.border },
  footer:     { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  footerText: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  empty:      { marginTop: 20, padding: 20, backgroundColor: COLORS.surface, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border },
  emptyText:  { color: COLORS.textMuted, fontSize: 11, letterSpacing: 2 },
});

// ─── MAIN COMPONENT ──────────────────────────────────────────────────────────
export default function CentralNurseStation() {
  const router   = useRouter();
  const params   = useLocalSearchParams();
  const role     = params.role as string;
  const name     = params.name as string;
  const isDoctor = role === 'doctor';
  const staffName = (name && name.trim().length > 0)
    ? name.trim()
    : (isDoctor ? 'Doctor (unnamed)' : 'Nurse (unnamed)');

  const [shiftActive,        setShiftActive]        = useState(false);
  const isReadyToMonitor = isDoctor || shiftActive;

  const [assignments,        setAssignments]        = useState<{ wardId: string; bedId: string }[]>([]);
  const [setupWard,          setSetupWard]          = useState<any | null>(null);
  const [setupBeds,          setSetupBeds]          = useState('');
  const [addBedModalVisible, setAddBedModalVisible] = useState(false);
  const [newBedNumber,       setNewBedNumber]       = useState('');
  const [selectedWard,       setSelectedWard]       = useState<any | null>(null);
  const [beds,               setBeds]               = useState<any[]>([]);
  const [loading,            setLoading]            = useState(false);
  const [selectedBedModal,   setSelectedBedModal]   = useState<any | null>(null);
  const [isEditingPatient,   setIsEditingPatient]   = useState(false);
  const [editPatientName,    setEditPatientName]    = useState('');
  const [editPatientAge,     setEditPatientAge]     = useState('');
  const [newBagModalVisible, setNewBagModalVisible] = useState(false);
  const [newBagVolume,       setNewBagVolume]       = useState('');
  const BAG_PRESETS = [100, 250, 500, 1000];

  // Header scan line animation
  const scanAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.timing(scanAnim, { toValue: 1, duration: 3000, useNativeDriver: true, easing: Easing.linear })
    ).start();
  }, []);

  // ── REALTIME LISTENER ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isReadyToMonitor || !selectedWard) return;
    setLoading(true);
    const wardRef = ref(database, `wards/${selectedWard.id}`);
    const unsubscribe = onValue(wardRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.val();
        const bedArray = Object.keys(data).map(key => ({ id: key, ...data[key] }));
        bedArray.sort((a, b) => (b.alertLevel || 0) - (a.alertLevel || 0));
        setBeds(bedArray);
        if (selectedBedModal && !isEditingPatient) {
          const updated = bedArray.find(b => b.id === selectedBedModal.id);
          if (updated) setSelectedBedModal(updated);
        }
      } else {
        setBeds([]);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [isReadyToMonitor, selectedWard, isEditingPatient]);

  // ── HANDLERS ─────────────────────────────────────────────────────────────
  const handleStartShift = () => {
    let initialAssignments: { wardId: any; bedId: string }[] = [];
    let logDetails = 'No initial beds assigned';
    if (setupWard && setupBeds.trim() !== '') {
      const bedArray = setupBeds.split(',').map(b => b.trim()).filter(b => b !== '');
      bedArray.forEach(bedId => {
        initialAssignments.push({ wardId: setupWard.id, bedId });
        update(ref(database, `wards/${setupWard.id}/bed_${bedId}`), { assignedNurse: staffName });
      });
      logDetails = `${setupWard.name} - Beds: ${bedArray.join(', ')}`;
    }
    setAssignments(initialAssignments);
    setShiftActive(true);
    set(push(ref(database, 'shift_logs')), {
      nurseName: staffName, action: 'Shift Started',
      assignedBeds: logDetails, timestamp: Date.now(),
    });
  };

  const handleClaimExtraBed = () => {
    if (newBedNumber.trim() === '') return;
    const newAssignment = { wardId: selectedWard.id, bedId: newBedNumber.trim() };
    setAssignments([...assignments, newAssignment]);
    update(ref(database, `wards/${selectedWard.id}/bed_${newBedNumber.trim()}`), { assignedNurse: staffName });
    setAddBedModalVisible(false);
    setNewBedNumber('');
    set(push(ref(database, 'shift_logs')), {
      nurseName: staffName, action: 'Added Bed Mid-Shift',
      assignedBeds: `${selectedWard.name} - Bed ${newAssignment.bedId}`, timestamp: Date.now(),
    });
  };

  const handleEndShift = () => {
    if (!isDoctor) {
      assignments.forEach(a => {
        update(ref(database, `wards/${a.wardId}/bed_${a.bedId}`), { assignedNurse: 'Unassigned' });
      });
      set(push(ref(database, 'shift_logs')), {
        nurseName: staffName, action: 'Shift Ended',
        assignedBeds: `Total Beds Monitored: ${assignments.length}`, timestamp: Date.now(),
      });
    }
    setShiftActive(false);
    setSelectedWard(null);
    setAssignments([]);
    setSetupWard(null);
    setSetupBeds('');
    router.replace('/');
  };

  const handleSavePatientDetails = () => {
    if (!selectedBedModal || !selectedWard) return;
    update(ref(database, `wards/${selectedWard.id}/${selectedBedModal.id}`), {
      patientName: editPatientName.trim(),
      patientAge: editPatientAge.trim(),
    });
    setIsEditingPatient(false);
    setSelectedBedModal({ ...selectedBedModal, patientName: editPatientName.trim(), patientAge: editPatientAge.trim() });
  };

  const openBedModal = (item: any) => {
    setSelectedBedModal(item);
    setEditPatientName(item.patientName || '');
    setEditPatientAge(item.patientAge || '');
    setIsEditingPatient(false);
  };

  const handleAcknowledgeAndClose = () => {
    if (selectedBedModal?.alertLevel >= 2) {
      set(push(ref(database, 'shift_logs')), {
        nurseName: staffName,
        action: 'Alert Acknowledged',
        assignedBeds: `Acknowledged [${selectedBedModal.aiStatus}] on Bed ${selectedBedModal.id.replace('bed_', '')}`,
        timestamp: Date.now(),
      });
    }
    setSelectedBedModal(null);
  };

  const handleNewBagConfirm = () => {
    const vol = parseFloat(newBagVolume);
    if (!selectedBedModal || !selectedWard || isNaN(vol) || vol <= 0) return;
    update(ref(database, `wards/${selectedWard.id}/${selectedBedModal.id}`), {
      resetBag: { newVolume_mL: vol, requestedBy: staffName, timestamp: Date.now() },
    });
    set(push(ref(database, 'shift_logs')), {
      nurseName: staffName, action: 'Bag Changed',
      assignedBeds: `New ${vol}mL bag on Bed ${selectedBedModal.id.replace('bed_', '')}`,
      timestamp: Date.now(),
    });
    setNewBagModalVisible(false);
    setNewBagVolume('');
  };

  // ─────────────────────────────────────────────────────────────────────────
  // SCREEN: AUTH LOADING
  // ─────────────────────────────────────────────────────────────────────────
  if (!role) {
    return (
      <View style={s.centerScreen}>
        <ActivityIndicator size="large" color={COLORS.accent} />
        <Text style={s.loadingText}>AUTHENTICATING PORTAL</Text>
      </View>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SCREEN 1: NURSE SHIFT SETUP
  // ─────────────────────────────────────────────────────────────────────────
  if (!isDoctor && !shiftActive) {
    return (
      <SafeAreaView style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
            {/* Login Header */}
            <View style={s.loginHeader}>
              <View style={s.loginLogoRow}>
                <View style={s.logoMark}><Text style={s.logoMarkText}>+</Text></View>
                <View>
                  <Text style={s.loginHospitalLabel}>MEDIFLOW SYSTEM</Text>
                  <Text style={s.loginTagline}>IV Monitoring Network</Text>
                </View>
              </View>
              <View style={s.loginDivider} />
              <Text style={s.loginWelcome}>WELCOME BACK</Text>
              <Text style={s.loginName}>{staffName}</Text>
              <Text style={s.loginSub}>Configure your shift before going live</Text>
            </View>

            <View style={s.setupForm}>
              {/* Ward select */}
              <Text style={s.setupSectionLabel}>SELECT WARD</Text>
              <View style={{ gap: 10 }}>
                {HOSPITAL_WARDS.map(ward => {
                  const isSelected = setupWard?.id === ward.id;
                  return (
                    <TouchableOpacity
                      key={ward.id}
                      style={[s.wardOptionBtn, isSelected && { borderColor: ward.color, backgroundColor: ward.color + '18' }]}
                      onPress={() => setSetupWard(ward)}
                      activeOpacity={0.75}
                    >
                      <View style={[s.wardOptionIcon, { backgroundColor: ward.color + '22' }]}>
                        <Text style={{ fontSize: 22 }}>{ward.icon}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.wardOptionName, isSelected && { color: ward.color }]}>{ward.name}</Text>
                        <Text style={s.wardOptionSub}>{ward.sub}</Text>
                      </View>
                      <View style={[s.wardOptionCheck, isSelected && { backgroundColor: ward.color, borderColor: ward.color }]}>
                        {isSelected && <Text style={{ color: '#000', fontSize: 12, fontWeight: '900' }}>✓</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Beds */}
              <Text style={[s.setupSectionLabel, { marginTop: 28 }]}>ASSIGNED BED NUMBERS</Text>
              <Text style={s.setupHelperText}>Comma separated · e.g. 101, 102, 105</Text>
              <TextInput
                style={s.setupInput}
                placeholder="101, 102, 105..."
                placeholderTextColor={COLORS.textMuted}
                keyboardType="numbers-and-punctuation"
                value={setupBeds}
                onChangeText={setSetupBeds}
              />

              <TouchableOpacity style={s.loginBtn} onPress={handleStartShift} activeOpacity={0.85}>
                <Text style={s.loginBtnText}>BEGIN SHIFT</Text>
                <Text style={{ color: COLORS.bg, fontSize: 18 }}>→</Text>
              </TouchableOpacity>

              <TouchableOpacity style={s.registryBtn} onPress={() => router.push('/registry')} activeOpacity={0.75}>
                <Text style={s.registryBtnText}>📋  DUTY REGISTRY</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SCREEN 2: HOSPITAL MAP
  // ─────────────────────────────────────────────────────────────────────────
  if (!selectedWard) {
    return (
      <SafeAreaView style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

        <View style={s.mapHeader}>
          <View style={s.mapHeaderTop}>
            <View style={s.mapHeaderLeft}>
              <View style={s.onlineDot} />
              <Text style={s.mapHeaderRole}>{isDoctor ? 'PHYSICIAN' : 'DUTY NURSE'}</Text>
            </View>
            <TouchableOpacity style={s.endShiftBtn} onPress={handleEndShift}>
              <Text style={s.endShiftBtnText}>{isDoctor ? 'LOG OUT' : 'END SHIFT'}</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.mapStaffName}>{staffName}</Text>
          <Text style={s.mapSubtitle}>SELECT A WARD TO MONITOR</Text>
        </View>

        <ScrollView contentContainerStyle={s.wardMenuContainer}>
          {HOSPITAL_WARDS.map((ward, i) => (
            <TouchableOpacity
              key={ward.id}
              style={[s.wardMapCard, { borderColor: ward.color + '55' }]}
              onPress={() => setSelectedWard(ward)}
              activeOpacity={0.8}
            >
              <View style={[s.wardMapAccent, { backgroundColor: ward.color }]} />
              <View style={[s.wardMapIconBg, { backgroundColor: ward.color + '20' }]}>
                <Text style={{ fontSize: 28 }}>{ward.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.wardMapName}>{ward.name}</Text>
                <Text style={[s.wardMapSub, { color: ward.color }]}>{ward.sub}</Text>
              </View>
              <Text style={[s.wardMapArrow, { color: ward.color }]}>→</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SCREEN 3: LIVE WARD DASHBOARD
  // ─────────────────────────────────────────────────────────────────────────
  const criticalCount  = beds.filter(b => b.alertLevel >= 2).length;
  const topCriticalBed = beds.length > 0 && beds[0].alertLevel >= 2 ? beds[0] : null;

  return (
    <SafeAreaView style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* ── Dashboard Header ── */}
      <View style={s.dashHeader}>
        <View style={s.dashHeaderRow}>
          <TouchableOpacity onPress={() => setSelectedWard(null)} style={s.backBtn}>
            <Text style={s.backBtnText}>← MAP</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.endShiftBtnSmall} onPress={handleEndShift}>
            <Text style={s.endShiftBtnSmallText}>{isDoctor ? 'LOG OUT' : 'END SHIFT'}</Text>
          </TouchableOpacity>
        </View>

        <Text style={s.dashWardName}>{selectedWard.name.toUpperCase()}</Text>
        <Text style={s.dashWardSub}>{selectedWard.sub} · {isDoctor ? `DR. ${staffName.toUpperCase()}` : staffName.toUpperCase()}</Text>

        {/* Stats row */}
        <View style={s.dashStatsRow}>
          <View style={s.dashStat}>
            <Text style={s.dashStatValue}>{beds.length}</Text>
            <Text style={s.dashStatLabel}>ACTIVE BEDS</Text>
          </View>
          <View style={s.dashStatDivider} />
          <View style={s.dashStat}>
            <Text style={[s.dashStatValue, criticalCount > 0 && { color: COLORS.critical }]}>
              {criticalCount}
            </Text>
            <Text style={s.dashStatLabel}>CRITICAL</Text>
          </View>
          <View style={s.dashStatDivider} />
          <View style={s.dashStat}>
            <Text style={s.dashStatValue}>{beds.filter(b => b.alertLevel === 0).length}</Text>
            <Text style={s.dashStatLabel}>NOMINAL</Text>
          </View>
        </View>
      </View>

      {!isDoctor && (
        <TouchableOpacity style={s.addBedStrip} onPress={() => setAddBedModalVisible(true)}>
          <Text style={s.addBedStripText}>⊕  MONITOR ADDITIONAL BED</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={s.centerScreen}>
          <ActivityIndicator size="large" color={COLORS.accent} />
          <Text style={s.loadingText}>SYNCING WARD DATA</Text>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <FlatList
            data={beds}
            keyExtractor={(item) => item.id}
            numColumns={2}
            contentContainerStyle={s.gridContainer}
            columnWrapperStyle={s.gridRow}
            ListEmptyComponent={
              <View style={s.emptyState}>
                <Text style={s.emptyStateIcon}>📡</Text>
                <Text style={s.emptyStateText}>NO IV STANDS ACTIVE</Text>
                <Text style={s.emptyStateSub}>Waiting for device connections in this ward</Text>
              </View>
            }
            renderItem={({ item }) => {
              const statusColor = getStatusColor(item.alertLevel || 0);
              const statusLabel = getStatusLabel(item.alertLevel || 0);
              const rawVol      = Number(item.currentVolume_mL) || 0;
              const rawPercent  = Number(item.volumePercent) || 0;
              const fillPct     = Math.max(0, Math.min(100, rawPercent));
              const bedNumber   = item.id.replace('bed_', '');
              const isMyBed     = !isDoctor && assignments.some(
                a => a.wardId === selectedWard.id && a.bedId === bedNumber
              );
              const trendArrow  = item.flowTrend > 1 ? '↑' : item.flowTrend < -1 ? '↓' : '→';
              const trendColor  = item.flowTrend > 1 ? COLORS.ok : item.flowTrend < -1 ? COLORS.critical : COLORS.textMuted;
              const patientDisplay = item.patientName
                ? `${item.patientName}${item.patientAge ? `, ${item.patientAge}y` : ''}`
                : 'Unassigned';

              return (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => openBedModal(item)}
                  style={[s.bedCard, {
                    borderColor: item.alertLevel > 0 || isMyBed ? statusColor + '88' : COLORS.border,
                    borderWidth: item.alertLevel > 0 || isMyBed ? 1.5 : 1,
                  }]}
                >
                  {/* Card top accent bar */}
                  <View style={[s.cardAccentBar, { backgroundColor: statusColor }]} />

                  {/* Bed number + status badge */}
                  <View style={s.cardTopRow}>
                    <Text style={s.cardBedNum}>BED {bedNumber}</Text>
                    <View style={[s.statusBadge, { backgroundColor: statusColor + '22', borderColor: statusColor + '66' }]}>
                      {item.alertLevel >= 2 && (
                        <View style={[s.statusDot, { backgroundColor: statusColor }]}>
                          <PulseRing color={statusColor} active={true} />
                        </View>
                      )}
                      <Text style={[s.statusBadgeText, { color: statusColor }]}>{statusLabel}</Text>
                    </View>
                  </View>

                  {/* Patient */}
                  <Text style={s.cardPatient} numberOfLines={1}>
                    {patientDisplay}
                  </Text>
                  <Text style={s.cardNurse} numberOfLines={1}>
                    {item.assignedNurse && item.assignedNurse !== 'Unassigned'
                      ? `◆ ${item.assignedNurse}` : '◇ Unassigned'}
                  </Text>

                  {/* AI Status */}
                  <BlinkingAlertText
                    status={item.aiStatus}
                    alertLevel={item.alertLevel}
                    color={statusColor}
                    style={s.cardAiStatus}
                  />

                  {/* Volume bar */}
                  <View style={s.volBarBg}>
                    <View style={[s.volBarFill, { width: `${fillPct}%` as any, backgroundColor: statusColor }]} />
                  </View>
                  <View style={s.volBarLabels}>
                    <Text style={s.volBarPct}>{fillPct.toFixed(0)}%</Text>
                    <Text style={s.volBarMl}>{rawVol.toFixed(0)} mL</Text>
                  </View>

                  {/* Footer */}
                  <View style={s.cardFooter}>
                    <Text style={s.cardFooterVal}>
                      {(Number(item.flowRate_DPM) || 0).toFixed(0)} dpm
                      <Text style={{ color: trendColor }}> {trendArrow}</Text>
                    </Text>
                    {isMyBed && (
                      <View style={s.myBedTag}>
                        <Text style={s.myBedTagText}>MY BED</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              );
            }}
          />

          {/* ── Floating Critical Banner ── */}
          {topCriticalBed && (!selectedBedModal || selectedBedModal.id !== topCriticalBed.id) && (
            <TouchableOpacity
              style={s.criticalBanner}
              activeOpacity={0.9}
              onPress={() => openBedModal(topCriticalBed)}
            >
              <View style={s.criticalBannerPulse} />
              <BlinkingAlertText
                status={`⚠  EMERGENCY: BED ${topCriticalBed.id.replace('bed_', '').toUpperCase()} — TAP TO RESPOND`}
                alertLevel={topCriticalBed.alertLevel}
                color="#FFFFFF"
                style={s.criticalBannerText}
              />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          MODAL: BED DETAIL
      ═══════════════════════════════════════════════════════════════ */}
      <Modal
        visible={selectedBedModal !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleAcknowledgeAndClose}
      >
        {selectedBedModal && (() => {
          const sc = getStatusColor(selectedBedModal.alertLevel || 0);
          const fillPct = Math.max(0, Math.min(100, Number(selectedBedModal.volumePercent) || 0));
          return (
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.modalShell}>
              {/* Critical banner */}
              {selectedBedModal.alertLevel === 3 && (
                <View style={s.criticalModalBanner}>
                  <BlinkingAlertText
                    status="⚠  CRITICAL — IMMEDIATE ATTENTION REQUIRED"
                    alertLevel={3} color="#FFFFFF" style={s.criticalModalBannerText}
                  />
                </View>
              )}

              <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
                {/* Modal header */}
                <View style={[s.modalHeaderBlock, { backgroundColor: sc + '22', borderBottomColor: sc + '44' }]}>
                  <View style={[s.modalHeaderAccent, { backgroundColor: sc }]} />
                  <Text style={s.modalBedLabel}>BED {selectedBedModal.id.replace('bed_', '')}</Text>
                  <Text style={[s.modalStatusLabel, { color: sc }]}>
                    {getStatusLabel(selectedBedModal.alertLevel || 0)}
                  </Text>
                  <Text style={s.modalNurseLabel}>
                    {selectedBedModal.assignedNurse || 'Unassigned'}
                  </Text>
                </View>

                <View style={s.modalBody}>
                  {/* Patient info */}
                  <View style={s.modalSection}>
                    <Text style={s.modalSectionTitle}>PATIENT RECORD</Text>
                    {isEditingPatient ? (
                      <View>
                        <Text style={s.fieldLabel}>FULL NAME</Text>
                        <TextInput
                          style={s.fieldInput}
                          placeholder="Patient name..."
                          placeholderTextColor={COLORS.textMuted}
                          value={editPatientName}
                          onChangeText={setEditPatientName}
                        />
                        <Text style={s.fieldLabel}>AGE (YEARS)</Text>
                        <TextInput
                          style={s.fieldInput}
                          placeholder="Age..."
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="numeric"
                          value={editPatientAge}
                          onChangeText={setEditPatientAge}
                        />
                        <View style={s.editBtnRow}>
                          <TouchableOpacity style={s.cancelBtn} onPress={() => setIsEditingPatient(false)}>
                            <Text style={s.cancelBtnText}>CANCEL</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={s.saveBtn} onPress={handleSavePatientDetails}>
                            <Text style={s.saveBtnText}>SAVE RECORD</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View style={s.patientDisplay}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.patientDisplayName}>
                            {selectedBedModal.patientName || 'Not Assigned'}
                          </Text>
                          <Text style={s.patientDisplayAge}>
                            {selectedBedModal.patientAge ? `Age ${selectedBedModal.patientAge}` : 'Age unknown'}
                          </Text>
                        </View>
                        <TouchableOpacity style={s.editPatientBtn} onPress={() => setIsEditingPatient(true)}>
                          <Text style={s.editPatientBtnText}>EDIT</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>

                  {/* Telemetry grid */}
                  <Text style={[s.modalSectionTitle, { marginTop: 24 }]}>LIVE TELEMETRY</Text>
                  <View style={s.telemetryGrid}>
                    {/* IV bag visual */}
                    <View style={s.ivVisualCard}>
                      <View style={s.ivBagCap} />
                      <View style={[s.ivBagBody, { borderColor: sc + '66' }]}>
                        <View style={[s.ivBagFluid, {
                          height: `${fillPct}%` as any,
                          backgroundColor: sc,
                          shadowColor: sc,
                          shadowOpacity: 0.4,
                          shadowRadius: 8,
                        }]} />
                      </View>
                      <Text style={[s.ivPctText, { color: sc }]}>{fillPct.toFixed(0)}%</Text>
                      <TouchableOpacity
                        style={[s.newBagBtn, { borderColor: COLORS.accent + '66' }]}
                        onPress={() => { setNewBagVolume(''); setNewBagModalVisible(true); }}
                      >
                        <Text style={s.newBagBtnText}>⟳  NEW BAG</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Metric cards */}
                    <View style={s.metricsColumn}>
                      {/* Volume */}
                      <View style={s.metricCard}>
                        <Text style={s.metricLabel}>FLUID REMAINING</Text>
                        <Text style={s.metricValue}>
                          {(Number(selectedBedModal.currentVolume_mL) || 0).toFixed(1)}
                          <Text style={s.metricUnit}> mL</Text>
                        </Text>
                      </View>
                      {/* Flow */}
                      <View style={s.metricCard}>
                        <Text style={s.metricLabel}>FLOW RATE</Text>
                        <Text style={s.metricValue}>
                          {(Number(selectedBedModal.flowRate_DPM) || 0).toFixed(1)}
                          <Text style={s.metricUnit}> dpm</Text>
                          <Text style={{
                            fontSize: 22,
                            color: selectedBedModal.flowTrend > 1 ? COLORS.ok
                                 : selectedBedModal.flowTrend < -1 ? COLORS.critical
                                 : COLORS.textMuted,
                          }}>
                            {selectedBedModal.flowTrend > 1 ? ' ↑'
                             : selectedBedModal.flowTrend < -1 ? ' ↓' : ' →'}
                          </Text>
                        </Text>
                      </View>
                      {/* ETA */}
                      <View style={s.metricCard}>
                        <Text style={s.metricLabel}>EST. TIME REMAINING</Text>
                        <Text style={s.metricValue}>
                          {selectedBedModal.timeRemaining_min > 0
                            ? Math.floor(selectedBedModal.timeRemaining_min) : '--'}
                          <Text style={s.metricUnit}> min</Text>
                        </Text>
                      </View>
                      {/* AI Status */}
                      <View style={[s.metricCard, { borderColor: sc + '66', borderWidth: 1.5 }]}>
                        <Text style={s.metricLabel}>AI DIAGNOSIS</Text>
                        <BlinkingAlertText
                          status={selectedBedModal.aiStatus}
                          alertLevel={selectedBedModal.alertLevel}
                          color={sc}
                          style={s.metricAiStatus}
                        />
                      </View>
                    </View>
                  </View>

                  {/* Sparkline */}
                  <FlowSparkline
                    flowHistory={
                      selectedBedModal.flowHistory
                        ? Object.values(selectedBedModal.flowHistory as Record<string, number>)
                        : []
                    }
                    color={sc}
                  />
                </View>

                {/* Acknowledge */}
                <TouchableOpacity style={s.ackBtn} onPress={handleAcknowledgeAndClose}>
                  <Text style={s.ackBtnText}>ACKNOWLEDGE & CLOSE</Text>
                </TouchableOpacity>
              </ScrollView>
            </KeyboardAvoidingView>
          );
        })()}
      </Modal>

      {/* ═══════════════════════════════════════════════════════════════
          MODAL: NEW BAG
      ═══════════════════════════════════════════════════════════════ */}
      <Modal visible={newBagModalVisible} transparent animationType="fade">
        <View style={s.overlayBg}>
          <View style={s.overlayBox}>
            <Text style={s.overlayTitle}>⟳  NEW BAG INSERTION</Text>
            <Text style={s.overlaySub}>Select a preset volume or enter custom amount. This will reset the IV counter immediately.</Text>
            <View style={s.presetRow}>
              {BAG_PRESETS.map(ml => (
                <TouchableOpacity
                  key={ml}
                  style={[s.presetBtn, newBagVolume === String(ml) && s.presetBtnActive]}
                  onPress={() => setNewBagVolume(String(ml))}
                >
                  <Text style={[s.presetBtnText, newBagVolume === String(ml) && s.presetBtnTextActive]}>
                    {ml}
                  </Text>
                  <Text style={[s.presetBtnUnit, newBagVolume === String(ml) && { color: COLORS.accent }]}>mL</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.fieldLabel}>CUSTOM VOLUME (mL)</Text>
            <TextInput
              style={s.overlayInput}
              placeholder="e.g. 350"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="number-pad"
              value={newBagVolume}
              onChangeText={setNewBagVolume}
            />
            <View style={s.overlayBtnRow}>
              <TouchableOpacity style={s.overlayCancelBtn} onPress={() => { setNewBagModalVisible(false); setNewBagVolume(''); }}>
                <Text style={s.overlayCancelBtnText}>CANCEL</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.overlayConfirmBtn, (!newBagVolume || parseFloat(newBagVolume) <= 0) && { opacity: 0.35 }]}
                onPress={handleNewBagConfirm}
                disabled={!newBagVolume || parseFloat(newBagVolume) <= 0}
              >
                <Text style={s.overlayConfirmBtnText}>CONFIRM RESET</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ═══════════════════════════════════════════════════════════════
          MODAL: ADD BED MID-SHIFT
      ═══════════════════════════════════════════════════════════════ */}
      <Modal visible={addBedModalVisible} transparent animationType="fade">
        <View style={s.overlayBg}>
          <View style={s.overlayBox}>
            <Text style={s.overlayTitle}>⊕  MONITOR NEW BED</Text>
            <Text style={s.overlaySub}>Enter the bed number to add to your active shift in {selectedWard?.name}.</Text>
            <Text style={s.fieldLabel}>BED NUMBER</Text>
            <TextInput
              style={s.overlayInput}
              placeholder="e.g. 105"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="number-pad"
              value={newBedNumber}
              onChangeText={setNewBedNumber}
            />
            <View style={s.overlayBtnRow}>
              <TouchableOpacity style={s.overlayCancelBtn} onPress={() => setAddBedModalVisible(false)}>
                <Text style={s.overlayCancelBtnText}>CANCEL</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.overlayConfirmBtn} onPress={handleClaimExtraBed}>
                <Text style={s.overlayConfirmBtnText}>ADD TO SHIFT</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─── STYLES ──────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  container:    { flex: 1, backgroundColor: COLORS.bg },
  centerScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg, gap: 16 },
  loadingText:  { fontSize: 12, color: COLORS.textMuted, letterSpacing: 3, fontWeight: '800' },

  // ── Login ──
  loginHeader: {
    backgroundColor: COLORS.surface, paddingHorizontal: 28, paddingTop: 60, paddingBottom: 36,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  loginLogoRow:      { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 24 },
  logoMark:          { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center' },
  logoMarkText:      { color: COLORS.bg, fontSize: 26, fontWeight: '900', lineHeight: 30 },
  loginHospitalLabel:{ fontSize: 13, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: 3 },
  loginTagline:      { fontSize: 11, color: COLORS.textMuted, letterSpacing: 1, marginTop: 2 },
  loginDivider:      { height: 1, backgroundColor: COLORS.border, marginBottom: 20 },
  loginWelcome:      { fontSize: 11, color: COLORS.textMuted, letterSpacing: 3, fontWeight: '800', marginBottom: 6 },
  loginName:         { fontSize: 32, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: -0.5 },
  loginSub:          { fontSize: 13, color: COLORS.textSecondary, marginTop: 6 },

  setupForm:          { padding: 24, paddingBottom: 48 },
  setupSectionLabel:  { fontSize: 11, color: COLORS.textMuted, letterSpacing: 3, fontWeight: '900', marginBottom: 14 },
  setupHelperText:    { fontSize: 12, color: COLORS.textMuted, marginBottom: 10 },
  setupInput: {
    backgroundColor: COLORS.surface, borderRadius: 12, padding: 16, fontSize: 18,
    color: COLORS.textPrimary, borderWidth: 1, borderColor: COLORS.border,
    fontWeight: '700', marginBottom: 6,
  },
  wardOptionBtn: {
    backgroundColor: COLORS.surface, padding: 16, borderRadius: 14, borderWidth: 1,
    borderColor: COLORS.border, flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  wardOptionIcon:  { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  wardOptionName:  { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  wardOptionSub:   { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  wardOptionCheck: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  loginBtn: {
    backgroundColor: COLORS.accent, padding: 18, borderRadius: 14, marginTop: 32,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
    shadowColor: COLORS.accent, shadowOpacity: 0.35, shadowRadius: 20, elevation: 8,
  },
  loginBtnText:   { fontSize: 16, fontWeight: '900', color: COLORS.bg, letterSpacing: 2 },
  registryBtn:    { marginTop: 14, padding: 16, alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border },
  registryBtnText:{ color: COLORS.textSecondary, fontSize: 13, fontWeight: '800', letterSpacing: 2 },

  // ── Map ──
  mapHeader: {
    backgroundColor: COLORS.surface, paddingHorizontal: 24, paddingTop: 48, paddingBottom: 28,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  mapHeaderTop:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  mapHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  onlineDot:     { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.ok },
  mapHeaderRole: { fontSize: 11, color: COLORS.ok, letterSpacing: 3, fontWeight: '900' },
  mapStaffName:  { fontSize: 30, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: -0.5 },
  mapSubtitle:   { fontSize: 11, color: COLORS.textMuted, letterSpacing: 3, marginTop: 6 },
  endShiftBtn:   { backgroundColor: COLORS.criticalDim, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.critical + '55' },
  endShiftBtnText: { color: COLORS.critical, fontWeight: '900', fontSize: 12, letterSpacing: 2 },

  wardMenuContainer: { padding: 20, gap: 14 },
  wardMapCard: {
    backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, padding: 20,
    flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden',
  },
  wardMapAccent:  { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  wardMapIconBg:  { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  wardMapName:    { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  wardMapSub:     { fontSize: 12, fontWeight: '700', letterSpacing: 1, marginTop: 3 },
  wardMapArrow:   { fontSize: 22, fontWeight: '900' },

  // ── Dashboard ──
  dashHeader: {
    backgroundColor: COLORS.surface, paddingHorizontal: 20, paddingTop: 48, paddingBottom: 20,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  dashHeaderRow:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  backBtn:           { paddingVertical: 6, paddingRight: 12 },
  backBtnText:       { color: COLORS.accent, fontSize: 13, fontWeight: '900', letterSpacing: 2 },
  endShiftBtnSmall:  { backgroundColor: COLORS.criticalDim, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: COLORS.critical + '55' },
  endShiftBtnSmallText: { color: COLORS.critical, fontWeight: '900', fontSize: 11, letterSpacing: 1.5 },
  dashWardName:      { fontSize: 26, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: -0.5 },
  dashWardSub:       { fontSize: 11, color: COLORS.textMuted, letterSpacing: 2, marginTop: 4, fontWeight: '700' },
  dashStatsRow:      { flexDirection: 'row', alignItems: 'center', marginTop: 18, backgroundColor: COLORS.surfaceRaised, borderRadius: 12, padding: 16, gap: 16 },
  dashStat:          { flex: 1, alignItems: 'center' },
  dashStatValue:     { fontSize: 28, fontWeight: '900', color: COLORS.textPrimary },
  dashStatLabel:     { fontSize: 10, color: COLORS.textMuted, letterSpacing: 2, marginTop: 2, fontWeight: '800' },
  dashStatDivider:   { width: 1, height: 36, backgroundColor: COLORS.border },

  addBedStrip: {
    marginHorizontal: 20, marginTop: 14, paddingVertical: 12, borderRadius: 10,
    backgroundColor: COLORS.accentDim, borderWidth: 1, borderColor: COLORS.accentGlow,
    borderStyle: 'dashed', alignItems: 'center',
  },
  addBedStripText: { color: COLORS.accent, fontSize: 12, fontWeight: '900', letterSpacing: 2 },

  gridContainer: { padding: 12, paddingBottom: 120 },
  gridRow:       { justifyContent: 'space-between', marginBottom: 12 },

  // ── Empty State ──
  emptyState: { 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 60, 
    paddingHorizontal: 20,
    backgroundColor: COLORS.surface, 
    borderRadius: 16, 
    borderWidth: 1, 
    borderColor: COLORS.border, 
    marginTop: 20 
  },
  emptyStateIcon: { fontSize: 42, marginBottom: 16 },
  emptyStateText: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  emptyStateSub:  { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', fontWeight: '500' },

  bedCard: {
    backgroundColor: COLORS.surface, width: cardWidth, borderRadius: 16,
    padding: 14, overflow: 'hidden',
  },
  cardAccentBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  cardTopRow:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 6 },
  cardBedNum:    { fontSize: 16, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: 0.5 },
  statusBadge:   { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  statusDot:     { width: 8, height: 8, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  statusBadgeText: { fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  cardPatient:   { fontSize: 12, color: COLORS.textPrimary, fontWeight: '700', marginBottom: 2 },
  cardNurse:     { fontSize: 10, color: COLORS.accent, fontWeight: '700', marginBottom: 10, letterSpacing: 0.5 },
  cardAiStatus:  { fontSize: 10, fontWeight: '900', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.5 },

  volBarBg:     { height: 6, backgroundColor: COLORS.border, borderRadius: 3, overflow: 'hidden', marginBottom: 6 },
  volBarFill:   { height: '100%', borderRadius: 3 },
  volBarLabels: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  volBarPct:    { fontSize: 11, color: COLORS.textSecondary, fontWeight: '800' },
  volBarMl:     { fontSize: 11, color: COLORS.textMuted },

  cardFooter:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  cardFooterVal:{ fontSize: 12, color: COLORS.textPrimary, fontWeight: '800' },
  myBedTag:     { backgroundColor: COLORS.accentDim, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  myBedTagText: { fontSize: 9, color: COLORS.accent, fontWeight: '900', letterSpacing: 1 },

  criticalBanner: {
    position: 'absolute', bottom: 28, left: 16, right: 16, backgroundColor: COLORS.critical,
    borderRadius: 14, padding: 18, alignItems: 'center',
    shadowColor: COLORS.critical, shadowOpacity: 0.5, shadowRadius: 20, elevation: 12,
  },
  criticalBannerPulse: {
    position: 'absolute', inset: 0 as any, borderRadius: 14,
    borderWidth: 2, borderColor: COLORS.critical,
  },
  criticalBannerText: { fontSize: 14, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },

  // ── Modal ──
  modalShell:       { flex: 1, backgroundColor: COLORS.bg },
  criticalModalBanner:{ backgroundColor: COLORS.critical, padding: 14, alignItems: 'center' },
  criticalModalBannerText: { color: '#FFF', fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
  modalHeaderBlock: { padding: 32, paddingTop: 48, alignItems: 'center', borderBottomWidth: 1, overflow: 'hidden' },
  modalHeaderAccent:{ position: 'absolute', top: 0, left: 0, right: 0, height: 4 },
  modalBedLabel:    { fontSize: 36, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: 1, marginBottom: 6 },
  modalStatusLabel: { fontSize: 14, fontWeight: '900', letterSpacing: 4, marginBottom: 8 },
  modalNurseLabel:  { fontSize: 13, color: COLORS.textSecondary, fontWeight: '600' },
  modalBody:        { padding: 20, maxWidth: 800, alignSelf: 'center', width: '100%' },
  modalSection:     { backgroundColor: COLORS.surface, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: COLORS.border },
  modalSectionTitle:{ fontSize: 11, color: COLORS.textMuted, letterSpacing: 3, fontWeight: '900', marginBottom: 16 },

  patientDisplay:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  patientDisplayName: { fontSize: 22, fontWeight: '900', color: COLORS.textPrimary },
  patientDisplayAge:  { fontSize: 13, color: COLORS.textSecondary, marginTop: 4 },
  editPatientBtn:     { backgroundColor: COLORS.accentDim, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.accentGlow },
  editPatientBtnText: { color: COLORS.accent, fontWeight: '900', fontSize: 12, letterSpacing: 1.5 },

  fieldLabel:  { fontSize: 11, color: COLORS.textMuted, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  fieldInput: {
    backgroundColor: COLORS.surfaceRaised, padding: 14, borderRadius: 10, borderWidth: 1,
    borderColor: COLORS.border, marginBottom: 16, fontSize: 16, color: COLORS.textPrimary, fontWeight: '700',
  },
  editBtnRow:   { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 4 },
  cancelBtn:    { padding: 12 },
  cancelBtnText:{ color: COLORS.textSecondary, fontWeight: '800', fontSize: 13 },
  saveBtn:      { backgroundColor: COLORS.ok, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10 },
  saveBtnText:  { color: COLORS.bg, fontWeight: '900', fontSize: 13, letterSpacing: 1 },

  telemetryGrid: {
    flexDirection: Platform.OS === 'web' ? 'row' : 'column', gap: 16, marginTop: 14,
  },
  ivVisualCard: {
    backgroundColor: COLORS.surface, borderRadius: 20, padding: 20, alignItems: 'center',
    borderWidth: 1, borderColor: COLORS.border, minWidth: 140,
  },
  ivBagCap:   { width: 28, height: 10, backgroundColor: COLORS.textMuted, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  ivBagBody:  {
    width: 76, height: 160, borderWidth: 2, borderRadius: 14, overflow: 'hidden',
    justifyContent: 'flex-end', backgroundColor: COLORS.surfaceRaised,
  },
  ivBagFluid: { width: '100%', borderRadius: 10 },
  ivPctText:  { marginTop: 14, fontSize: 26, fontWeight: '900' },
  newBagBtn:  {
    marginTop: 14, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10,
    backgroundColor: COLORS.accentDim, borderWidth: 1,
  },
  newBagBtnText: { color: COLORS.accent, fontWeight: '900', fontSize: 12, letterSpacing: 1 },

  metricsColumn: { flex: 1, gap: 14 },
  metricCard: {
    backgroundColor: COLORS.surface, padding: 18, borderRadius: 16, borderWidth: 1,
    borderColor: COLORS.border,
  },
  metricLabel:    { fontSize: 10, color: COLORS.textMuted, fontWeight: '900', letterSpacing: 2.5, marginBottom: 8 },
  metricValue:    { fontSize: 32, fontWeight: '900', color: COLORS.textPrimary },
  metricUnit:     { fontSize: 15, color: COLORS.textSecondary, fontWeight: '600' },
  metricAiStatus: { fontSize: 14, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 },

  ackBtn:     { margin: 24, backgroundColor: COLORS.surfaceRaised, padding: 20, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border },
  ackBtnText: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '900', letterSpacing: 2 },

  // ── Overlays ──
  overlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', padding: 20 },
  overlayBox: { backgroundColor: COLORS.surface, padding: 28, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border },
  overlayTitle: { fontSize: 18, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: 1, marginBottom: 10 },
  overlaySub:   { fontSize: 13, color: COLORS.textSecondary, marginBottom: 24, lineHeight: 20 },
  overlayInput: {
    backgroundColor: COLORS.surfaceRaised, padding: 16, borderRadius: 12, fontSize: 22,
    borderWidth: 1, borderColor: COLORS.border, marginTop: 10, marginBottom: 24,
    textAlign: 'center', fontWeight: '900', color: COLORS.textPrimary,
  },
  overlayBtnRow:      { flexDirection: 'row', gap: 12 },
  overlayCancelBtn:   { flex: 1, padding: 16, alignItems: 'center', backgroundColor: COLORS.surfaceRaised, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border },
  overlayCancelBtnText: { color: COLORS.textSecondary, fontWeight: '900', letterSpacing: 1 },
  overlayConfirmBtn:  { flex: 1, padding: 16, alignItems: 'center', backgroundColor: COLORS.accent, borderRadius: 12 },
  overlayConfirmBtnText: { color: COLORS.bg, fontWeight: '900', letterSpacing: 1 },

  presetRow:         { flexDirection: 'row', gap: 8, marginBottom: 20, flexWrap: 'wrap' },
  presetBtn:         { flex: 1, minWidth: 64, paddingVertical: 14, borderRadius: 10, backgroundColor: COLORS.surfaceRaised, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border },
  presetBtnActive:   { backgroundColor: COLORS.accentDim, borderColor: COLORS.accent },
  presetBtnText:     { color: COLORS.textSecondary, fontWeight: '900', fontSize: 18 },
  presetBtnTextActive:{ color: COLORS.accent },
  presetBtnUnit:     { color: COLORS.textMuted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
});