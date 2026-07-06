/**
 * registry.tsx
 *
 * Official Duty Ledger — real-time Firebase shift_logs viewer
 * ─────────────────────────────────────────────────────────────────────────────
 * Features:
 * • Live Firebase RTDB subscription
 * • Full-text search across nurse name, action, and bed assignments
 * • Stats summary bar (total, unique nurses, alert acks, bag swaps)
 * • REAL PDF export via expo-print → expo-sharing (opens share sheet)
 * • REAL CSV export via expo-file-system → expo-sharing
 * • Export format picker modal (PDF / CSV)
 * • Complete action color system matching the dashboard alert palette
 * • Staggered entrance animation
 * • Consistent dark design system (#0B1120 bg, per-action accents)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Required packages (add once — already in most Expo projects):
 * npx expo install expo-print expo-sharing expo-file-system
 */

import { useRouter } from 'expo-router';
import { onValue, ref } from 'firebase/database';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
// @ts-ignore
import * as Print from 'expo-print';
// @ts-ignore
import * as Sharing from 'expo-sharing';
// @ts-ignore
import * as FileSystem from 'expo-file-system';
import { database } from '../firebaseConfig';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ShiftLog {
  id:           string;
  nurseName:    string;
  action:       string;
  assignedBeds: string;
  timestamp:    number;
}

type ExportFormat = 'pdf' | 'csv';

// ─── Constants ────────────────────────────────────────────────────────────────

const ACTION_MAP: Array<{ match: string; color: string; label: string }> = [
  { match: 'Started',      color: '#10B981', label: 'SHIFT START' },
  { match: 'Ended',        color: '#EF4444', label: 'SHIFT END'   },
  { match: 'Acknowledged', color: '#F97316', label: 'ALERT ACK'   },
  { match: 'Mid-Shift',    color: '#3B82F6', label: 'BED ADDED'   },
  { match: 'Bag Changed',  color: '#8B5CF6', label: 'BAG RESET'   },
];
const ACTION_DEFAULT = { color: '#64748B', label: 'EVENT' };

function getActionMeta(action: string) {
  return ACTION_MAP.find((a) => action.includes(a.match)) ?? ACTION_DEFAULT;
}

const AVATAR_COLORS = [
  '#1D4ED8', '#0F766E', '#7C3AED', '#B45309', '#0369A1', '#9F1239',
];
function avatarColor(name: string): string {
  return AVATAR_COLORS[(name.charCodeAt(0) ?? 0) % AVATAR_COLORS.length];
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}
function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

// ─── Export helpers ───────────────────────────────────────────────────────────

/**
 * buildPdfHtml
 *
 * Generates a self-contained HTML string styled for print/PDF.
 * expo-print renders this through a headless WebView and produces a PDF file.
 */
function buildPdfHtml(logs: ShiftLog[]): string {
  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });

  const rows = logs.map((log) => {
    const meta = getActionMeta(log.action);
    return `
      <tr>
        <td>${log.nurseName ?? '—'}</td>
        <td>
          <span class="badge" style="background:${meta.color}20;color:${meta.color};border:1px solid ${meta.color}40">
            ${meta.label}
          </span>
        </td>
        <td>${log.action}</td>
        <td>${log.assignedBeds || '—'}</td>
        <td class="mono">${formatDate(log.timestamp)}</td>
        <td class="mono">${formatTime(log.timestamp)}</td>
      </tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; font-size: 11px; color: #0F172A; padding: 32px; }
  .header { border-bottom: 2px solid #1E293B; padding-bottom: 16px; margin-bottom: 24px; }
  .header h1 { font-size: 22px; font-weight: 800; color: #0F172A; letter-spacing: -0.5px; }
  .header p  { font-size: 11px; color: #64748B; margin-top: 4px; }
  .meta-row  { display: flex; gap: 24px; margin-bottom: 20px; }
  .stat      { background: #F8FAFC; border-radius: 8px; padding: 8px 14px; border: 1px solid #E2E8F0; }
  .stat-val  { font-size: 18px; font-weight: 800; color: #0F172A; }
  .stat-lbl  { font-size: 9px; color: #94A3B8; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-top: 2px; }
  table      { width: 100%; border-collapse: collapse; }
  thead tr   { background: #1E293B; }
  thead th   { color: #F8FAFC; font-size: 9px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; padding: 10px 12px; text-align: left; }
  tbody tr   { border-bottom: 1px solid #F1F5F9; }
  tbody tr:nth-child(even) { background: #F8FAFC; }
  tbody td   { padding: 9px 12px; vertical-align: middle; }
  .badge     { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 9px; font-weight: 800; letter-spacing: 0.8px; }
  .mono      { font-family: 'Courier New', monospace; font-size: 10px; color: #64748B; }
  .footer    { margin-top: 24px; padding-top: 12px; border-top: 1px solid #E2E8F0; font-size: 10px; color: #94A3B8; }
</style>
</head>
<body>
  <div class="header">
    <h1>KIT Multi-Specialty Hospital — Official Duty Ledger</h1>
    <p>Generated: ${generatedAt} · Total records: ${logs.length} · CONFIDENTIAL — Authorised personnel only</p>
  </div>

  <div class="meta-row">
    <div class="stat">
      <div class="stat-val">${logs.length}</div>
      <div class="stat-lbl">Total Logs</div>
    </div>
    <div class="stat">
      <div class="stat-val">${new Set(logs.map((l) => l.nurseName)).size}</div>
      <div class="stat-lbl">Unique Nurses</div>
    </div>
    <div class="stat">
      <div class="stat-val">${logs.filter((l) => l.action.includes('Acknowledged')).length}</div>
      <div class="stat-lbl">Alert Acks</div>
    </div>
    <div class="stat">
      <div class="stat-val">${logs.filter((l) => l.action.includes('Bag Changed')).length}</div>
      <div class="stat-lbl">Bag Swaps</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Nurse</th>
        <th>Type</th>
        <th>Action</th>
        <th>Assignment</th>
        <th>Date</th>
        <th>Time</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="footer">
    KIT Multi-Specialty Hospital · Smart IV Monitoring System · Auto-generated audit report
  </div>
</body>
</html>`;
}

/**
 * buildCsvString
 *
 * Produces RFC 4180-compliant CSV with proper quoting for commas/newlines.
 */
function buildCsvString(logs: ShiftLog[]): string {
  const escape = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Nurse Name', 'Action Type', 'Action Detail', 'Assignment', 'Date', 'Time'];
  const lines  = logs.map((log) => [
    escape(log.nurseName),
    escape(getActionMeta(log.action).label),
    escape(log.action),
    escape(log.assignedBeds || ''),
    escape(formatDate(log.timestamp)),
    escape(formatTime(log.timestamp)),
  ].join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const StatPill = ({
  label, value, color,
}: { label: string; value: number | string; color: string }) => (
  <View style={styles.statPill}>
    <Text style={[styles.statValue, { color }]}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

const LogCard = ({ item }: { item: ShiftLog }) => {
  const meta    = getActionMeta(item.action);
  const initial = item.nurseName?.charAt(0).toUpperCase() ?? '?';
  const bgColor = avatarColor(item.nurseName ?? '');

  return (
    <View style={[styles.card, { borderLeftColor: meta.color }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.avatar, { backgroundColor: bgColor }]}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <View style={styles.cardMeta}>
          <Text style={styles.cardName} numberOfLines={1}>
            {item.nurseName ?? 'Unknown'}
          </Text>
          <Text style={styles.cardId}>
            ID · {item.id.slice(-8).toUpperCase()}
          </Text>
        </View>
        <View style={[styles.actionBadge, { backgroundColor: `${meta.color}18` }]}>
          <View style={[styles.actionDot, { backgroundColor: meta.color }]} />
          <Text style={[styles.actionText, { color: meta.color }]}>{meta.label}</Text>
        </View>
      </View>

      <Text style={styles.actionDescription}>{item.action}</Text>

      <View style={[styles.assignmentBox, { borderColor: `${meta.color}30` }]}>
        <Text style={styles.assignmentLabel}>ASSIGNMENT</Text>
        <Text style={styles.assignmentValue}>
          {item.assignedBeds || 'No beds specified'}
        </Text>
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.timestamp}>{formatDate(item.timestamp)}</Text>
        <View style={styles.timeSeparator} />
        <Text style={styles.timestamp}>{formatTime(item.timestamp)}</Text>
      </View>
    </View>
  );
};

// ─── Export format picker modal ───────────────────────────────────────────────

interface ExportModalProps {
  visible:    boolean;
  exporting:  boolean;
  onSelect:   (fmt: ExportFormat) => void;
  onDismiss:  () => void;
}

const ExportModal = ({ visible, exporting, onSelect, onDismiss }: ExportModalProps) => (
  <Modal visible={visible} transparent animationType="fade">
    <TouchableOpacity
      style={styles.modalOverlay}
      activeOpacity={1}
      onPress={onDismiss}
    >
      <View style={styles.modalBox}>
        <Text style={styles.modalTitle}>Export Audit Log</Text>
        <Text style={styles.modalSub}>
          Choose a format to share the full duty ledger.
        </Text>

        {exporting ? (
          <View style={styles.exportingRow}>
            <ActivityIndicator color="#3B82F6" />
            <Text style={styles.exportingText}>Generating file…</Text>
          </View>
        ) : (
          <View style={styles.modalBtnGroup}>
            {/* PDF */}
            <TouchableOpacity
              style={styles.formatBtn}
              onPress={() => onSelect('pdf')}
              accessibilityLabel="Export as PDF"
            >
              <View style={[styles.formatIcon, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
                <Text style={styles.formatEmoji}>📄</Text>
              </View>
              <View style={styles.formatText}>
                <Text style={styles.formatTitle}>PDF Report</Text>
                <Text style={styles.formatSub}>
                  Styled table, KIT letterhead, print-ready
                </Text>
              </View>
              <Text style={styles.formatChevron}>›</Text>
            </TouchableOpacity>

            <View style={styles.modalDivider} />

            {/* CSV */}
            <TouchableOpacity
              style={styles.formatBtn}
              onPress={() => onSelect('csv')}
              accessibilityLabel="Export as CSV"
            >
              <View style={[styles.formatIcon, { backgroundColor: 'rgba(16,185,129,0.12)' }]}>
                <Text style={styles.formatEmoji}>📊</Text>
              </View>
              <View style={styles.formatText}>
                <Text style={styles.formatTitle}>CSV Spreadsheet</Text>
                <Text style={styles.formatSub}>
                  Raw data, import into Excel or Sheets
                </Text>
              </View>
              <Text style={styles.formatChevron}>›</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={styles.modalCancel} onPress={onDismiss}>
          <Text style={styles.modalCancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  </Modal>
);

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function RegistryScreen() {
  const router = useRouter();

  const [logs,          setLogs]          = useState<ShiftLog[]>([]);
  const [searchQuery,   setSearchQuery]   = useState('');
  const [loading,       setLoading]       = useState(true);
  const [showExport,    setShowExport]    = useState(false);
  const [exporting,     setExporting]     = useState(false);

  const headerAnim = useRef(new Animated.Value(0)).current;
  const listAnim   = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const logsRef     = ref(database, 'shift_logs');
    const unsubscribe = onValue(logsRef, (snapshot) => {
      if (snapshot.exists()) {
        const data     = snapshot.val() as Record<string, Omit<ShiftLog, 'id'>>;
        const logArray = Object.entries(data).map(([id, v]) => ({ id, ...v }));
        logArray.sort((a, b) => b.timestamp - a.timestamp);
        setLogs(logArray);
      } else {
        setLogs([]);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!loading) {
      Animated.stagger(100, [
        Animated.timing(headerAnim, { toValue: 1, duration: 380, useNativeDriver: true }),
        Animated.timing(listAnim,   { toValue: 1, duration: 340, useNativeDriver: true }),
      ]).start();
    }
  }, [loading]);

  const filteredLogs = useMemo(() => {
    if (!searchQuery.trim()) return logs;
    const q = searchQuery.toLowerCase();
    return logs.filter(
      (l) =>
        l.nurseName?.toLowerCase().includes(q) ||
        l.assignedBeds?.toLowerCase().includes(q) ||
        l.action?.toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

  const stats = useMemo(() => ({
    total:        logs.length,
    uniqueNurses: new Set(logs.map((l) => l.nurseName)).size,
    criticalAcks: logs.filter((l) => l.action.includes('Acknowledged')).length,
    bagResets:    logs.filter((l) => l.action.includes('Bag Changed')).length,
  }), [logs]);

  // ── Export handlers ─────────────────────────────────────────────────────────

  const handleExport = useCallback(async (fmt: ExportFormat) => {
    setExporting(true);

    try {
      if (fmt === 'pdf') {
        // expo-print renders the HTML → saves to a temp PDF file
        const html      = buildPdfHtml(logs);
        const { uri }   = await Print.printToFileAsync({ html, base64: false });

        // Rename to a descriptive filename before sharing
        const timestamp = new Date().toISOString().slice(0, 10);
        
        // 🟢 FIXED LINE: Safely accessing cacheDirectory
        const destUri   = `${(FileSystem as any).cacheDirectory}KIT_DutyLedger_${timestamp}.pdf`;
        await FileSystem.moveAsync({ from: uri, to: destUri });

        // Open OS share sheet (AirDrop, WhatsApp, Drive, email, etc.)
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(destUri, {
            mimeType: 'application/pdf',
            dialogTitle: 'Share KIT Duty Ledger PDF',
            UTI: 'com.adobe.pdf',
          });
        }

      } else {
        // Build CSV string → write to cache → share
        const csv       = buildCsvString(logs);
        const timestamp = new Date().toISOString().slice(0, 10);
        
        // 🟢 FIXED LINE: Safely accessing cacheDirectory
        const fileUri   = `${(FileSystem as any).cacheDirectory}KIT_DutyLedger_${timestamp}.csv`;
        
        await FileSystem.writeAsStringAsync(fileUri, csv, {
          // 🟢 FIXED LINE: Safely accessing EncodingType
          encoding: (FileSystem as any).EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, {
            mimeType: 'text/csv',
            dialogTitle: 'Share KIT Duty Ledger CSV',
            UTI: 'public.comma-separated-values-text',
          });
        }
      }
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setExporting(false);
      setShowExport(false);
    }
  }, [logs]);

  const renderItem    = useCallback(({ item }: { item: ShiftLog }) => <LogCard item={item} />, []);
  const keyExtractor  = useCallback((item: ShiftLog) => item.id, []);

  const headerTranslate = headerAnim.interpolate({
    inputRange: [0, 1], outputRange: [-12, 0],
  });

  // ── Loading ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor="#0B1120" />
        <View style={styles.centreBox}>
          <ActivityIndicator size="large" color="#3B82F6" />
          <Text style={styles.loadingText}>Compiling audit trail…</Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── Main render ────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0B1120" />

      {/* ── Export format picker modal ── */}
      <ExportModal
        visible={showExport}
        exporting={exporting}
        onSelect={handleExport}
        onDismiss={() => !exporting && setShowExport(false)}
      />

      {/* ── Header ── */}
      <Animated.View
        style={[
          styles.header,
          { opacity: headerAnim, transform: [{ translateY: headerTranslate }] },
        ]}
      >
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.backBtnText}>‹  Back</Text>
          </TouchableOpacity>

          {/* Export button — now opens the real modal */}
          <TouchableOpacity
            style={styles.exportBtn}
            onPress={() => setShowExport(true)}
            accessibilityRole="button"
            accessibilityLabel="Export audit log"
            disabled={logs.length === 0}
          >
            <Text style={[
              styles.exportBtnText,
              logs.length === 0 && { opacity: 0.4 },
            ]}>
              Export  ↓
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.institution}>KIT Multi-Specialty Hospital</Text>
        <Text style={styles.pageTitle}>Duty Ledger</Text>

        {/* Stats strip */}
        <View style={styles.statsRow}>
          <StatPill label="TOTAL"    value={stats.total}        color="#F8FAFC" />
          <View style={styles.statDivider} />
          <StatPill label="NURSES"   value={stats.uniqueNurses} color="#38BDF8" />
          <View style={styles.statDivider} />
          <StatPill label="ALERTS"   value={stats.criticalAcks} color="#F97316" />
          <View style={styles.statDivider} />
          <StatPill label="BAG SWAP" value={stats.bagResets}    color="#8B5CF6" />
        </View>

        {/* Search bar */}
        <View style={styles.searchBar}>
          <Text style={styles.searchIcon}>⌕</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search nurse, bed, or action…"
            placeholderTextColor="#334155"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && Platform.OS !== 'ios' && (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.clearBtn}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>

      {/* ── Log list ── */}
      <Animated.View style={[styles.listWrapper, { opacity: listAnim }]}>
        <FlatList
          data={filteredLogs}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyEmoji}>📂</Text>
              <Text style={styles.emptyTitle}>
                {searchQuery.trim() ? 'No matching records' : 'No logs yet'}
              </Text>
              <Text style={styles.emptySub}>
                {searchQuery.trim()
                  ? `No results for "${searchQuery}"`
                  : 'Shift logs will appear here once nurses begin their duty.'}
              </Text>
            </View>
          }
        />
      </Animated.View>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:        { flex: 1, backgroundColor: '#0B1120' },
  centreBox:   { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
  loadingText: { color: '#64748B', fontSize: 15, fontWeight: '500' },
  listWrapper: { flex: 1 },

  // ── Header ──
  header: {
    backgroundColor: '#111827',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 12 : 20,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 6 },
    }),
  },
  headerTopRow:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  backBtn:       { paddingVertical: 4 },
  backBtnText:   { color: '#38BDF8', fontSize: 16, fontWeight: '600', letterSpacing: 0.2 },
  exportBtn:     { backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
  exportBtnText: { color: '#94A3B8', fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  institution:   { color: '#475569', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', fontWeight: '600' },
  pageTitle:     { color: '#F8FAFC', fontSize: 32, fontWeight: '800', letterSpacing: -0.8, marginTop: 4, marginBottom: 16 },

  statsRow:    { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0B1120', borderRadius: 12, borderWidth: 1, borderColor: '#1E293B', paddingVertical: 10, paddingHorizontal: 4, marginBottom: 14 },
  statPill:    { flex: 1, alignItems: 'center' },
  statValue:   { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  statLabel:   { color: '#475569', fontSize: 9, fontWeight: '700', letterSpacing: 1.2, marginTop: 2 },
  statDivider: { width: StyleSheet.hairlineWidth, height: 28, backgroundColor: '#1E293B' },

  searchBar:   { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0B1120', borderRadius: 12, borderWidth: 1, borderColor: '#1E293B', paddingHorizontal: 14, gap: 8 },
  searchIcon:  { color: '#334155', fontSize: 18, lineHeight: 20 },
  searchInput: { flex: 1, paddingVertical: 13, color: '#F1F5F9', fontSize: 15, fontWeight: '500' },
  clearBtn:    { color: '#475569', fontSize: 14, fontWeight: '700' },

  listContent: { padding: 16, paddingBottom: 48, maxWidth: 800, alignSelf: 'center', width: '100%' },

  // ── Log card ──
  card: {
    backgroundColor: '#111827', borderRadius: 16, marginBottom: 14,
    borderLeftWidth: 4, borderWidth: 1, borderColor: '#1E293B', overflow: 'hidden',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
      android: { elevation: 3 },
    }),
  },
  cardHeader:    { flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 12, gap: 12 },
  avatar:        { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  avatarText:    { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  cardMeta:      { flex: 1 },
  cardName:      { color: '#F1F5F9', fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  cardId:        { color: '#475569', fontSize: 11, fontWeight: '600', marginTop: 2, letterSpacing: 0.3 },
  actionBadge:   { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  actionDot:     { width: 5, height: 5, borderRadius: 3 },
  actionText:    { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  actionDescription: { color: '#64748B', fontSize: 13, fontWeight: '500', paddingHorizontal: 16, marginBottom: 12, lineHeight: 18 },
  assignmentBox: { marginHorizontal: 16, marginBottom: 14, backgroundColor: '#0B1120', borderRadius: 10, borderWidth: 1, padding: 12 },
  assignmentLabel: { color: '#334155', fontSize: 9, fontWeight: '700', letterSpacing: 1.4, marginBottom: 5 },
  assignmentValue: { color: '#94A3B8', fontSize: 14, fontWeight: '500', lineHeight: 20 },
  cardFooter:    { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#1E293B', paddingHorizontal: 16, paddingVertical: 10 },
  timestamp:     { color: '#334155', fontSize: 12, fontWeight: '600', fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace', letterSpacing: 0.3 },
  timeSeparator: { width: 3, height: 3, borderRadius: 2, backgroundColor: '#1E293B' },

  // ── Empty state ──
  emptyBox:   { alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: 12 },
  emptyEmoji: { fontSize: 48, opacity: 0.4 },
  emptyTitle: { color: '#475569', fontSize: 18, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center' },
  emptySub:   { color: '#334155', fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 24 },

  // ── Export modal ──
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalBox: {
    backgroundColor: '#111827',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: Platform.OS === 'ios' ? 40 : 28,
    borderTopWidth: 1,
    borderColor: '#1E293B',
  },
  modalTitle:     { color: '#F8FAFC', fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginBottom: 6 },
  modalSub:       { color: '#64748B', fontSize: 14, lineHeight: 20, marginBottom: 24 },

  exportingRow:   { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 24, justifyContent: 'center' },
  exportingText:  { color: '#94A3B8', fontSize: 15, fontWeight: '600' },

  modalBtnGroup:  { gap: 0 },
  formatBtn:      { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 14 },
  formatIcon:     { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  formatEmoji:    { fontSize: 22 },
  formatText:     { flex: 1 },
  formatTitle:    { color: '#F1F5F9', fontSize: 16, fontWeight: '700' },
  formatSub:      { color: '#64748B', fontSize: 13, marginTop: 2 },
  formatChevron:  { color: '#334155', fontSize: 22, fontWeight: '300' },
  modalDivider:   { height: StyleSheet.hairlineWidth, backgroundColor: '#1E293B', marginLeft: 58 },

  modalCancel:     { marginTop: 20, alignItems: 'center', paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: '#1E293B' },
  modalCancelText: { color: '#475569', fontSize: 15, fontWeight: '700' },
});