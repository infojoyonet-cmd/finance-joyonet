import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Clock,
  Copy,
  DatabaseBackup,
  Download,
  FileJson,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateTimeID,
  getJakartaTodayYmd,
  getSessionToken,
} from '../lib/api.ts';
import PaginationBar from './PaginationBar.tsx';

export interface AutomationOverview {
  autoBackup: {
    enabled: boolean;
    intervalHours: number;
    retentionDays: number;
    keepMinCount: number;
    lastRunAt: string;
    nextDueAt: string | null;
    autoCount: number;
    manualCount: number;
    totalSizeBytes: number;
  };
  databaseSummary?: {
    dbFileSizeBytes: number;
    tables: {
      customers: number;
      customerGroups: number;
      invoices: number;
      tripayTransactions: number;
      manualPayments: number;
      expenses: number;
      journals: number;
      coaAccounts: number;
      users: number;
      auditLogs: number;
      appSettings: number;
    };
  };
  overdueSync: {
    enabled: boolean;
    intervalMinutes: number;
    lastRunAt: string;
    lastUpdatedCount: number;
  };
  tripayPolling: {
    enabled: boolean;
    intervalMinutes: number;
    scope: string;
    env: string;
    hasApiKey: boolean;
  };
  telegramBot: {
    enabled: boolean;
    pollingRunning: boolean;
    botUsername: string;
    hasToken: boolean;
    lastPollSuccessAt: string;
    lastPollError: string;
  };
  telegramBackup?: {
    enabled: boolean;
    chatId: string;
    topicId: string;
    lastSentAt: string;
    lastError: string;
  };
  aiAssistant: {
    enabled: boolean;
    provider: string;
    model: string;
    maxTokens: number;
    geminiConfigured: boolean;
    hasOpenaiKey: boolean;
  };
  sessionTimeoutMinutes: number;
}

interface SettingsSnapshotItem {
  id: string;
  label: string;
  snapshot_type: 'MANUAL' | 'PRE_RESTORE';
  created_at: string;
  created_by: string;
  app_name?: string;
  company_name?: string;
}

interface DetectedTelegramChatItem {
  chatId: string;
  isGroup: boolean;
  topicThreadId: string;
  username: string;
  groupTitle: string;
  lastSeen: string;
}

interface DetectedTelegramChatsState {
  enabled: boolean;
  hasToken: boolean;
  pollingRunning: boolean;
  botUsername: string;
  allowedChatIds: string[];
  detectedChats: DetectedTelegramChatItem[];
}

interface BackupAutomationPanelProps {
  backups?: any[];
  onRefreshBackups?: () => void;
  onFeedback?: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
  onRequestRestoreDb?: (target: { filename?: string; fileBase64?: string; label: string }) => void;
  onRequestDeleteDb?: (filename: string) => void;
}

type BackupSectionTab = 'db' | 'automation' | 'settings_backup' | 'guide';

export default function BackupAutomationPanel({
  backups: externalBackups,
  onRefreshBackups,
  onFeedback,
  onRequestRestoreDb,
  onRequestDeleteDb,
}: BackupAutomationPanelProps) {
  const [sectionTab, setSectionTab] = useState<BackupSectionTab>('db');
  const [backupPage, setBackupPage] = useState(1);
  const [backupPageSize, setBackupPageSize] = useState(10);

  const [localBackups, setLocalBackups] = useState<any[]>([]);
  const [localFeedback, setLocalFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [localRestoreTarget, setLocalRestoreTarget] = useState<{
    filename?: string;
    fileBase64?: string;
    label: string;
  } | null>(null);
  const [localDeleteTarget, setLocalDeleteTarget] = useState<string | null>(null);
  const [restoringDb, setRestoringDb] = useState(false);

  const backups = externalBackups !== undefined ? externalBackups : localBackups;

  const notify = (fb: { type: 'ok' | 'err'; text: string } | null) => {
    if (onFeedback) {
      onFeedback(fb);
    } else {
      setLocalFeedback(fb);
    }
  };

  const refreshBackups = async () => {
    if (onRefreshBackups) {
      onRefreshBackups();
    } else {
      try {
        const list = await apiFetch<any[]>('/api/backups');
        setLocalBackups(Array.isArray(list) ? list : []);
      } catch (err: any) {
        notify({ type: 'err', text: err.message || 'Gagal memuat daftar snapshot database.' });
      }
    }
  };

  // Automation state
  const [overview, setOverview] = useState<AutomationOverview | null>(null);
  const [loadingAuto, setLoadingAuto] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [runningAutoNow, setRunningAutoNow] = useState(false);
  const [runningOverdue, setRunningOverdue] = useState(false);
  const [sendingTelegramBackup, setSendingTelegramBackup] = useState(false);

  const [autoForm, setAutoForm] = useState({
    autoBackupEnabled: true,
    autoBackupIntervalHours: 24,
    autoBackupRetentionDays: 14,
    autoBackupKeepMinCount: 3,
    autoOverdueSyncEnabled: true,
    autoOverdueSyncIntervalMinutes: 60,
    tripayPollingEnabled: false,
    tripayPollingMinutes: 10,
    telegramEnabled: false,
    telegramBackupEnabled: false,
    telegramBackupChatId: '',
    telegramBackupTopicId: '',
    aiEnabled: true,
    sessionTimeoutMinutes: 30,
  });

  // Settings backup/restore & snapshots state
  const [snapshots, setSnapshots] = useState<SettingsSnapshotItem[]>([]);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [exportingSettings, setExportingSettings] = useState(false);
  const [restoreJsonTarget, setRestoreJsonTarget] = useState<{
    bundle: any;
    fileName: string;
  } | null>(null);
  const [restoreOpts, setRestoreOpts] = useState({
    restoreAppearance: true,
    restoreAutomation: true,
    restoreCutoff: true,
  });
  const [restoringSettings, setRestoringSettings] = useState(false);
  const [snapActionTarget, setSnapActionTarget] = useState<{
    mode: 'restore' | 'delete';
    item: SettingsSnapshotItem;
  } | null>(null);

  // Telegram backup group detection
  const [tgChats, setTgChats] = useState<DetectedTelegramChatsState | null>(null);
  const [loadingTgChats, setLoadingTgChats] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadDetectedTelegramChats = async () => {
    setLoadingTgChats(true);
    try {
      const res = await apiFetch<DetectedTelegramChatsState>('/api/automation/telegram-backup-chats');
      setTgChats(res);
    } catch {
      // ignore background chat detection failure
    } finally {
      setLoadingTgChats(false);
    }
  };

  const loadAutomationAndSnapshots = async () => {
    setLoadingAuto(true);
    try {
      const requests: Promise<any>[] = [
        apiFetch<AutomationOverview>('/api/automation/settings'),
        apiFetch<SettingsSnapshotItem[]>('/api/settings/snapshots'),
        apiFetch<DetectedTelegramChatsState>('/api/automation/telegram-backup-chats').catch(() => null),
      ];
      if (externalBackups === undefined) {
        requests.push(apiFetch<any[]>('/api/backups'));
      }
      const [ov, snaps, detectedTg, dbList] = await Promise.all(requests);
      setOverview(ov);
      if (detectedTg) setTgChats(detectedTg);
      setAutoForm({
        autoBackupEnabled: Boolean(ov.autoBackup.enabled),
        autoBackupIntervalHours: Number(ov.autoBackup.intervalHours || 24),
        autoBackupRetentionDays: Number(ov.autoBackup.retentionDays ?? 14),
        autoBackupKeepMinCount: Number(ov.autoBackup.keepMinCount || 3),
        autoOverdueSyncEnabled: Boolean(ov.overdueSync.enabled),
        autoOverdueSyncIntervalMinutes: Number(ov.overdueSync.intervalMinutes || 60),
        tripayPollingEnabled: Boolean(ov.tripayPolling.enabled),
        tripayPollingMinutes: Number(ov.tripayPolling.intervalMinutes || 10),
        telegramEnabled: Boolean(ov.telegramBot.enabled),
        telegramBackupEnabled: Boolean(ov.telegramBackup?.enabled),
        telegramBackupChatId: String(ov.telegramBackup?.chatId || ''),
        telegramBackupTopicId: String(ov.telegramBackup?.topicId || ''),
        aiEnabled: Boolean(ov.aiAssistant.enabled),
        sessionTimeoutMinutes: Number(ov.sessionTimeoutMinutes ?? 30),
      });
      setSnapshots(Array.isArray(snaps) ? snaps : []);
      if (Array.isArray(dbList)) {
        setLocalBackups(dbList);
      }
    } catch (err: any) {
      notify({ type: 'err', text: err.message || 'Gagal memuat pengaturan otomatisasi.' });
    } finally {
      setLoadingAuto(false);
    }
  };

  useEffect(() => {
    loadAutomationAndSnapshots();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setRestoreJsonTarget(null);
      setSnapActionTarget(null);
      setLocalRestoreTarget(null);
      setLocalDeleteTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pagedBackups = useMemo(
    () => backups.slice((backupPage - 1) * backupPageSize, backupPage * backupPageSize),
    [backups, backupPage, backupPageSize],
  );

  const totalBackupKb = useMemo(
    () => Math.round(backups.reduce((s, b) => s + Number(b.size_bytes || 0), 0) / 1024),
    [backups],
  );

  const latestBackupSizeKb = useMemo(() => {
    const first = backups[0];
    if (!first) {
      const dbBytes = overview?.databaseSummary?.dbFileSizeBytes || 0;
      return dbBytes > 0 ? Math.max(1, Math.round(dbBytes / 1024)) : 450;
    }
    return Math.max(1, Math.round(Number(first.size_bytes || 0) / 1024));
  }, [backups, overview]);

  const estimatedCompressedBackupKb = Math.max(15, Math.round(latestBackupSizeKb * 0.12));

  const handleCreateDbBackup = async () => {
    try {
      await apiFetch('/api/backups', { method: 'POST' });
      notify({ type: 'ok', text: 'Backup All Database (.db) berhasil dibuat.' });
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    }
  };

  const handleRunAutoBackupNow = async () => {
    setRunningAutoNow(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        backupFilename?: string;
        prunedCount: number;
        telegramQueued?: boolean;
      }>('/api/backups/run-auto-now', { method: 'POST' });
      notify({
        type: 'ok',
        text: `Siklus Auto-Backup All Database dijalankan (${res.backupFilename || '-'})${
          res.prunedCount > 0 ? `, ${res.prunedCount} snapshot AUTO kadaluarsa dihapus` : ''
        }${res.telegramQueued ? ', dan salinan .db.gz sedang dikirim ke Telegram' : ''}.`,
      });
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setRunningAutoNow(false);
    }
  };

  const handleSendTelegramBackupNow = async () => {
    setSendingTelegramBackup(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        filename: string;
        compressedBytes: number;
        chatId: string;
      }>('/api/automation/send-telegram-backup', {
        method: 'POST',
        body: JSON.stringify({
          chatId: autoForm.telegramBackupChatId,
          topicId: autoForm.telegramBackupTopicId,
        }),
      });
      const kb = Math.max(1, Math.round(Number(res.compressedBytes || 0) / 1024));
      notify({
        type: 'ok',
        text: `Backup ${res.filename} (${kb.toLocaleString('id-ID')} KB) berhasil dikirim ke Telegram (Chat ID ${res.chatId}).`,
      });
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message || 'Gagal mengirim backup ke Telegram.' });
      loadAutomationAndSnapshots();
    } finally {
      setSendingTelegramBackup(false);
    }
  };

  const handlePruneAutoBackups = async () => {
    setPruning(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        deletedCount: number;
        retentionDays: number;
        keepMinCount: number;
      }>('/api/backups/prune', { method: 'POST' });
      notify({
        type: 'ok',
        text:
          res.deletedCount > 0
            ? `Pembersihan selesai: ${res.deletedCount} snapshot AUTO lebih lama dari ${res.retentionDays} hari dihapus (minimal ${res.keepMinCount} snapshot terbaru tetap dijaga).`
            : `Tidak ada snapshot AUTO yang melebihi batas retensi ${res.retentionDays} hari.`,
      });
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setPruning(false);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    try {
      const token = getSessionToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/backups/download/${encodeURIComponent(filename)}`, {
        credentials: 'include',
        headers,
      });
      if (!res.ok) throw new Error('Gagal mengunduh file backup.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    }
  };

  const triggerRestoreDb = (target: { filename?: string; fileBase64?: string; label: string }) => {
    if (onRequestRestoreDb) {
      onRequestRestoreDb(target);
    } else {
      setLocalRestoreTarget(target);
    }
  };

  const triggerDeleteDb = (filename: string) => {
    if (onRequestDeleteDb) {
      onRequestDeleteDb(filename);
    } else {
      setLocalDeleteTarget(filename);
    }
  };

  const handleConfirmLocalRestoreDb = async () => {
    if (!localRestoreTarget) return;
    setRestoringDb(true);
    try {
      const res = await apiFetch<{ ok: boolean; safetyBackup?: string; message?: string }>('/api/backups/restore', {
        method: 'POST',
        body: JSON.stringify({
          filename: localRestoreTarget.filename,
          fileBase64: localRestoreTarget.fileBase64,
        }),
      });
      setLocalRestoreTarget(null);
      notify({
        type: 'ok',
        text:
          res.message ||
          `Database berhasil dipulihkan!${res.safetyBackup ? ` Cadangan pengaman otomatis tersimpan sebagai ${res.safetyBackup}.` : ''}`,
      });
      window.dispatchEvent(new Event('perwira:appearance-updated'));
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setRestoringDb(false);
    }
  };

  const handleConfirmLocalDeleteDb = async () => {
    if (!localDeleteTarget) return;
    try {
      await apiFetch(`/api/backups/${encodeURIComponent(localDeleteTarget)}`, { method: 'DELETE' });
      notify({ type: 'ok', text: `Snapshot backup ${localDeleteTarget} berhasil dihapus.` });
      setLocalDeleteTarget(null);
      await refreshBackups();
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    }
  };

  const handleUploadBackupForRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const fileBase64 = btoa(binary);
      triggerRestoreDb({ fileBase64, label: `File upload "${file.name}" (${Math.round(file.size / 1024)} KB)` });
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveAutomation = async (
    e?: React.FormEvent | React.MouseEvent,
    pruneNow = false,
  ) => {
    if (e) e.preventDefault();
    setSavingAuto(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        overview: AutomationOverview;
        pruned?: { deletedCount: number } | null;
      }>('/api/automation/settings', {
        method: 'PUT',
        body: JSON.stringify({ ...autoForm, pruneNow }),
      });
      setOverview(res.overview);
      window.dispatchEvent(new Event('perwira:appearance-updated'));
      await refreshBackups();
      const pruneMsg =
        res.pruned && res.pruned.deletedCount > 0
          ? ` Sekaligus menghapus ${res.pruned.deletedCount} snapshot AUTO kadaluarsa.`
          : '';
      notify({
        type: 'ok',
        text: `Pengaturan otomatisasi backup All Database, tagihan terlambat, integrasi & sesi berhasil disimpan.${pruneMsg}`,
      });
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setSavingAuto(false);
    }
  };

  const handleRunOverdueSyncNow = async () => {
    setRunningOverdue(true);
    try {
      const res = await apiFetch<{ ok: boolean; updatedCount: number }>('/api/automation/run-overdue-sync', {
        method: 'POST',
      });
      notify({
        type: 'ok',
        text: `Sinkronisasi selesai: ${res.updatedCount} tagihan melewati jatuh tempo ditandai Terlambat.`,
      });
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setRunningOverdue(false);
    }
  };

  const handleExportSettingsJson = async () => {
    setExportingSettings(true);
    try {
      const bundle = await apiFetch<any>('/api/settings/backup-export');
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `joyonet-settings-backup-${getJakartaTodayYmd()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      notify({
        type: 'ok',
        text: 'Cadangan pengaturan (.json) berhasil diunduh (kunci API & token tidak ikut diekspor demi keamanan).',
      });
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setExportingSettings(false);
    }
  };

  const handleUploadSettingsJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || parsed.format !== 'joyonet-settings-backup-v1' || !parsed.sections) {
        throw new Error('File bukan format backup pengaturan Joyonet Ledger yang valid (joyonet-settings-backup-v1).');
      }
      setRestoreOpts({
        restoreAppearance: Boolean(parsed.sections.appearance_config),
        restoreAutomation: Boolean(parsed.sections.automation),
        restoreCutoff: typeof parsed.sections.accounting_opening_cutoff_date === 'string',
      });
      setRestoreJsonTarget({ bundle: parsed, fileName: file.name });
    } catch (err: any) {
      notify({ type: 'err', text: err.message || 'File JSON pengaturan tidak valid atau rusak.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestoreSettingsJson = async () => {
    if (!restoreJsonTarget) return;
    setRestoringSettings(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        restoredSections: string[];
        appearanceConfig?: any;
        overview?: AutomationOverview;
      }>('/api/settings/backup-restore', {
        method: 'POST',
        body: JSON.stringify({
          bundle: restoreJsonTarget.bundle,
          restoreAppearance: restoreOpts.restoreAppearance,
          restoreAutomation: restoreOpts.restoreAutomation,
          restoreCutoff: restoreOpts.restoreCutoff,
          sourceLabel: restoreJsonTarget.fileName,
        }),
      });
      setRestoreJsonTarget(null);
      if (res.overview) setOverview(res.overview);
      window.dispatchEvent(new CustomEvent('perwira:appearance-updated', { detail: res.appearanceConfig }));
      await loadAutomationAndSnapshots();
      notify({
        type: 'ok',
        text: `Pengaturan berhasil dipulihkan (${res.restoredSections.join(', ')}). Checkpoint pengaman sebelum restore telah disimpan.`,
      });
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setRestoringSettings(false);
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingSnap(true);
    try {
      await apiFetch('/api/settings/snapshots', {
        method: 'POST',
        body: JSON.stringify({ label: snapshotLabel.trim() || `Checkpoint ${getJakartaTodayYmd()}` }),
      });
      setSnapshotLabel('');
      notify({ type: 'ok', text: 'Checkpoint pengaturan berhasil disimpan di server.' });
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleConfirmSnapshotAction = async () => {
    if (!snapActionTarget) return;
    setRestoringSettings(true);
    try {
      if (snapActionTarget.mode === 'restore') {
        const res = await apiFetch<{
          ok: boolean;
          restoredSections: string[];
          appearanceConfig?: any;
        }>(`/api/settings/snapshots/${encodeURIComponent(snapActionTarget.item.id)}/restore`, {
          method: 'POST',
        });
        window.dispatchEvent(new CustomEvent('perwira:appearance-updated', { detail: res.appearanceConfig }));
        notify({
          type: 'ok',
          text: `Pengaturan berhasil dipulihkan ke checkpoint "${snapActionTarget.item.label}".`,
        });
      } else {
        await apiFetch(`/api/settings/snapshots/${encodeURIComponent(snapActionTarget.item.id)}`, {
          method: 'DELETE',
        });
        notify({ type: 'ok', text: `Checkpoint "${snapActionTarget.item.label}" dihapus.` });
      }
      setSnapActionTarget(null);
      loadAutomationAndSnapshots();
    } catch (err: any) {
      notify({ type: 'err', text: err.message });
    } finally {
      setRestoringSettings(false);
    }
  };

  const copyCommand = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      notify({ type: 'err', text: 'Gagal menyalin ke clipboard browser.' });
    }
  };

  const tbl = overview?.databaseSummary?.tables;
  const activeDbKb = Math.round((overview?.databaseSummary?.dbFileSizeBytes || 0) / 1024);

  return (
    <div className="space-y-5">
      {!onFeedback && localFeedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
            localFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{localFeedback.text}</span>
          <button type="button" onClick={() => setLocalFeedback(null)} className="text-current opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation 4 bagian rapi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setSectionTab('db')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              sectionTab === 'db' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <DatabaseBackup className="w-3.5 h-3.5" />
            Backup &amp; Otomatisasi All Database ({backups.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('automation')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              sectionTab === 'automation' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Otomatisasi Sistem Lainnya
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('settings_backup')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              sectionTab === 'settings_backup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Backup &amp; Pulihkan Pengaturan
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('guide')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              sectionTab === 'guide' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Panduan Grup Backup Telegram
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            refreshBackups();
            loadAutomationAndSnapshots();
          }}
          className="px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingAuto ? 'animate-spin' : ''}`} />
          Segarkan Status
        </button>
      </div>

      {/* Ringkasan Jadwal & Ukuran Backup */}
      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Auto Backup All Database</div>
            <div className="text-sm font-semibold text-slate-900 mt-1">
              {overview.autoBackup.enabled
                ? `Aktif · Setiap ${overview.autoBackup.intervalHours} jam`
                : 'Nonaktif'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {overview.autoBackup.lastRunAt
                ? `Terakhir: ${formatDateTimeID(overview.autoBackup.lastRunAt)}`
                : 'Belum ada riwayat auto backup'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Retensi Hapus Otomatis</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
              {overview.autoBackup.retentionDays > 0
                ? `Hapus AUTO > ${overview.autoBackup.retentionDays} hari`
                : 'Disimpan Selamanya'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Minimal {overview.autoBackup.keepMinCount} snapshot AUTO dijaga · Manual aman
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Penyimpanan Snapshot</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 font-mono tabular-nums">
              {totalBackupKb.toLocaleString('id-ID')} KB
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {overview.autoBackup.autoCount} AUTO · {overview.autoBackup.manualCount} MANUAL · DB aktif {activeDbKb.toLocaleString('id-ID')} KB
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Checkpoint Pengaturan</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 font-mono tabular-nums">
              {snapshots.length} tersimpan
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Tanpa API key / token · Siap export &amp; pulihkan
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: PENGATURAN & BACKUP ALL DATABASE (.db) ==================== */}
      {sectionTab === 'db' && (
        <div className="space-y-4">
          {/* Cakupan All Database */}
          {tbl && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900">
                  Cakupan Backup All Database (Seluruh Data &amp; Pengaturan dalam 1 Snapshot Utuh)
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Ukuran database aktif: {activeDbKb.toLocaleString('id-ID')} KB
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                <span>
                  <strong className="text-slate-900">{tbl.customers.toLocaleString('id-ID')}</strong> Pelanggan ({tbl.customerGroups} kelompok)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.invoices.toLocaleString('id-ID')}</strong> Tagihan
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.tripayTransactions.toLocaleString('id-ID')}</strong> Tripay
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.manualPayments.toLocaleString('id-ID')}</strong> Manual
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.expenses.toLocaleString('id-ID')}</strong> Pengeluaran
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.journals.toLocaleString('id-ID')}</strong> Jurnal ({tbl.coaAccounts} COA)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.users}</strong> Pengguna
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.auditLogs.toLocaleString('id-ID')}</strong> Log Audit
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900">{tbl.appSettings}</strong> Pengaturan Sistem
                </span>
              </div>
            </div>
          )}

          {/* Pengaturan & Otomatisasi Backup All Database Langsung di Tab Utama */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pengaturan &amp; Otomatisasi Backup All Database
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur jadwal auto-backup seluruh database dan penghapusan otomatis snapshot AUTO lama agar disk VPS tetap aman.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={autoForm.autoBackupEnabled}
                  onChange={(e) => setAutoForm((p) => ({ ...p, autoBackupEnabled: e.target.checked }))}
                />
                Aktifkan Auto-Backup All Database
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Interval Auto-Backup</label>
                <select
                  value={autoForm.autoBackupIntervalHours}
                  onChange={(e) =>
                    setAutoForm((p) => ({ ...p, autoBackupIntervalHours: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value={6}>Setiap 6 Jam</option>
                  <option value={12}>Setiap 12 Jam</option>
                  <option value={24}>Setiap 24 Jam (Harian)</option>
                  <option value={48}>Setiap 2 Hari</option>
                  <option value={72}>Setiap 3 Hari</option>
                  <option value={168}>Setiap 7 Hari (Mingguan)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hapus Otomatis Backup AUTO Lebih Dari
                </label>
                <select
                  value={autoForm.autoBackupRetentionDays}
                  onChange={(e) =>
                    setAutoForm((p) => ({ ...p, autoBackupRetentionDays: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value={7}>7 Hari</option>
                  <option value={14}>14 Hari (Direkomendasikan)</option>
                  <option value={30}>30 Hari</option>
                  <option value={60}>60 Hari</option>
                  <option value={90}>90 Hari</option>
                  <option value={0}>Jangan Hapus Otomatis</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Minimal Snapshot AUTO Selalu Dijaga
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={autoForm.autoBackupKeepMinCount}
                  onChange={(e) =>
                    setAutoForm((p) => ({ ...p, autoBackupKeepMinCount: Number(e.target.value) || 3 }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white tabular-nums"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="text-slate-500">Jadwal Auto-Backup Berikutnya</div>
                <div className="font-medium text-slate-900 tabular-nums">
                  {overview?.autoBackup.nextDueAt ? formatDateTimeID(overview.autoBackup.nextDueAt) : 'Nonaktif'}
                </div>
              </div>
            </div>

            {/* Sub-bagian Backup Otomatis ke Grup / Chat Telegram */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    Backup Otomatis ke Grup / Chat Telegram (.db.gz)
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Kirim salinan database terkompresi langsung ke grup atau chat Telegram Anda setiap kali Auto-Backup berjalan.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={autoForm.telegramBackupEnabled}
                    onChange={(e) => setAutoForm((p) => ({ ...p, telegramBackupEnabled: e.target.checked }))}
                  />
                  Kirim Otomatis ke Telegram Tiap Auto-Backup
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chat ID Grup / Tujuan Backup
                  </label>
                  <input
                    type="text"
                    value={autoForm.telegramBackupChatId}
                    onChange={(e) => setAutoForm((p) => ({ ...p, telegramBackupChatId: e.target.value }))}
                    placeholder="Contoh: -1001234567890 (kosong = Chat ID bot utama)"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Topic Thread ID Grup (Opsional)
                  </label>
                  <input
                    type="text"
                    value={autoForm.telegramBackupTopicId}
                    onChange={(e) => setAutoForm((p) => ({ ...p, telegramBackupTopicId: e.target.value }))}
                    placeholder="Kosongkan jika grup biasa tanpa Topic"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
                <div className="flex justify-start sm:justify-end">
                  <button
                    type="button"
                    disabled={sendingTelegramBackup}
                    onClick={handleSendTelegramBackupNow}
                    className="px-3.5 py-2 text-xs font-medium border border-slate-200 bg-slate-50 text-slate-800 rounded-lg hover:bg-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingTelegramBackup ? 'Mengirim ke Telegram...' : 'Kirim Backup ke Telegram Sekarang'}
                  </button>
                </div>
              </div>

              {/* Pemilih Chat / Grup Telegram Terdeteksi */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-700">
                    Deteksi Grup / Chat ID Telegram (ketik <span className="font-mono">/myid</span> di grup backup lalu klik Cek)
                  </span>
                  <button
                    type="button"
                    disabled={loadingTgChats}
                    onClick={loadDetectedTelegramChats}
                    className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 bg-white text-slate-700 rounded-md hover:bg-slate-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingTgChats ? 'animate-spin' : ''}`} />
                    {loadingTgChats ? 'Memeriksa...' : 'Cek Grup Terbaru'}
                  </button>
                </div>

                {tgChats?.detectedChats && tgChats.detectedChats.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tgChats.detectedChats.map((c) => {
                      const active = autoForm.telegramBackupChatId.trim() === c.chatId;
                      return (
                        <button
                          key={c.chatId}
                          type="button"
                          onClick={() =>
                            setAutoForm((p) => ({
                              ...p,
                              telegramBackupChatId: c.chatId,
                              telegramBackupTopicId: c.topicThreadId || '',
                            }))
                          }
                          className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span className="font-medium">
                            {c.groupTitle
                              ? c.groupTitle
                              : c.isGroup
                                ? 'Grup Telegram'
                                : c.username
                                  ? `@${c.username}`
                                  : 'Chat Pribadi'}
                          </span>
                          <span className="font-mono opacity-80">{c.chatId}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    Belum ada grup baru terdeteksi. Buka grup backup Telegram Anda, ketik <span className="font-mono">/myid</span>, lalu klik <strong>Cek Grup Terbaru</strong>.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                <span>
                  Bot Telegram:{' '}
                  <strong className="text-slate-700">
                    {overview?.telegramBot.hasToken
                      ? overview.telegramBot.botUsername
                        ? `@${overview.telegramBot.botUsername}`
                        : 'Token tersedia'
                      : 'Belum diisi (atur di Integrasi → Bot Telegram)'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Perkiraan file kirim: <strong className="text-slate-700">~{estimatedCompressedBackupKb} KB</strong> (.db.gz)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Terakhir terkirim:{' '}
                  <strong className="text-slate-700">
                    {overview?.telegramBackup?.lastSentAt
                      ? formatDateTimeID(overview.telegramBackup.lastSentAt)
                      : 'Belum pernah'}
                  </strong>
                </span>
                {overview?.telegramBackup?.lastError && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-rose-700 font-medium">
                      Error terakhir: {overview.telegramBackup.lastError}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <span className="text-[11px] text-slate-500">
                Snapshot MANUAL tidak pernah dihapus otomatis oleh aturan retensi.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={runningAutoNow}
                  onClick={handleRunAutoBackupNow}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {runningAutoNow ? 'Menjalankan...' : 'Jalankan Siklus Auto-Backup'}
                </button>
                <button
                  type="button"
                  disabled={savingAuto}
                  onClick={(e) => handleSaveAutomation(e, true)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingAuto ? 'Menyimpan...' : 'Simpan Pengaturan Backup'}
                </button>
              </div>
            </div>
          </div>

          {/* Daftar Snapshot & Pemulihan All Database */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Daftar Snapshot &amp; Pemulihan (Restore) All Database
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Snapshot SQLite utuh (<span className="font-mono">VACUUM INTO</span>) · Total{' '}
                  <span className="tabular-nums">{backups.length}</span> snapshot ({totalBackupKb.toLocaleString('id-ID')} KB)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pruning}
                  onClick={handlePruneAutoBackups}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  title="Hapus snapshot AUTO yang melewati batas retensi hari"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {pruning ? 'Membersihkan...' : 'Bersihkan AUTO Lama'}
                </button>
                <label className="px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload &amp; Restore .db / .gz
                  <input type="file" accept=".db,.sqlite,.sqlite3,.gz" onChange={handleUploadBackupForRestore} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={handleCreateDbBackup}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  Backup All Database Sekarang
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2.5 px-4 font-medium">Nama File</th>
                    <th className="py-2.5 px-4 font-medium">Tipe</th>
                    <th className="py-2.5 px-4 font-medium">Dibuat Oleh</th>
                    <th className="py-2.5 px-4 text-right font-medium">Ukuran</th>
                    <th className="py-2.5 px-4 font-medium">Waktu</th>
                    <th className="py-2.5 px-4 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedBackups.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Belum ada snapshot backup tersimpan. Klik &ldquo;Backup All Database Sekarang&rdquo; untuk memulai.
                      </td>
                    </tr>
                  ) : (
                    pagedBackups.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono text-slate-900">{b.filename}</td>
                        <td className="py-2.5 px-4 text-slate-700 font-medium">
                          {b.backup_type === 'AUTO' ? 'Otomatis' : 'Manual'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{b.created_by_name || 'Sistem Otomatis'}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {Math.round(b.size_bytes / 1024)} KB
                        </td>
                        <td className="py-2.5 px-4 tabular-nums text-slate-600">{formatDateTimeID(b.created_at)}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-3">
                            <button
                              type="button"
                              onClick={() => handleDownloadBackup(b.filename)}
                              className="text-slate-900 hover:underline inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Unduh
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                triggerRestoreDb({ filename: b.filename, label: `Snapshot "${b.filename}"` })
                              }
                              className="text-amber-700 hover:underline inline-flex items-center gap-1 font-medium"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerDeleteDb(b.filename)}
                              className="text-rose-700 hover:underline inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              total={backups.length}
              page={backupPage}
              pageSize={backupPageSize}
              onPageChange={setBackupPage}
              onPageSizeChange={setBackupPageSize}
            />
          </div>
        </div>
      )}

      {/* ==================== TAB 2: OTOMATISASI SISTEM LAINNYA ==================== */}
      {sectionTab === 'automation' && (
        <form onSubmit={(e) => handleSaveAutomation(e, false)} className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">1. Otomatisasi Tagihan &amp; Keamanan Sesi</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Penandaan tagihan melewati jatuh tempo dan batas sesi idle otomatis pengguna.
                </p>
              </div>
              <button
                type="button"
                disabled={runningOverdue}
                onClick={handleRunOverdueSyncNow}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                {runningOverdue ? 'Menyinkronkan...' : 'Cek Terlambat Sekarang'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Auto-Tandai Tagihan Terlambat</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {overview?.overdueSync.lastRunAt
                      ? `Terakhir jalan: ${formatDateTimeID(overview.overdueSync.lastRunAt)} · ${overview.overdueSync.lastUpdatedCount} tagihan`
                      : 'Mengubah status Belum dibayar → Terlambat saat melewati jatuh tempo'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={autoForm.autoOverdueSyncIntervalMinutes}
                    onChange={(e) =>
                      setAutoForm((p) => ({ ...p, autoOverdueSyncIntervalMinutes: Number(e.target.value) }))
                    }
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value={15}>Tiap 15 menit</option>
                    <option value={30}>Tiap 30 menit</option>
                    <option value={60}>Tiap 1 jam</option>
                    <option value={180}>Tiap 3 jam</option>
                    <option value={360}>Tiap 6 jam</option>
                    <option value={1440}>Tiap 24 jam</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoForm.autoOverdueSyncEnabled}
                      onChange={(e) =>
                        setAutoForm((p) => ({ ...p, autoOverdueSyncEnabled: e.target.checked }))
                      }
                    />
                    Aktif
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Auto-Logout Sesi Tidak Aktif</div>
                  <div className="text-[11px] text-slate-500">
                    Keluar otomatis bila tidak ada aktivitas keyboard/mouse (0 = nonaktif).
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={autoForm.sessionTimeoutMinutes}
                    onChange={(e) =>
                      setAutoForm((p) => ({ ...p, sessionTimeoutMinutes: Number(e.target.value) }))
                    }
                    className="w-20 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-right tabular-nums"
                  />
                  <span className="text-xs text-slate-600">menit</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">2. Kontrol Otomatisasi Integrasi &amp; Bot</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Aktifkan atau jeda worker otomatis latar belakang dari satu tempat tanpa mengubah API key atau token.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">Auto-Polling Tripay</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoForm.tripayPollingEnabled}
                      onChange={(e) =>
                        setAutoForm((p) => ({ ...p, tripayPollingEnabled: e.target.checked }))
                      }
                    />
                    Aktif
                  </label>
                </div>
                <div className="text-[11px] text-slate-500">
                  Mode: <strong className="text-slate-700">{overview?.tripayPolling.env || '-'}</strong> · API Key:{' '}
                  <strong className="text-slate-700">
                    {overview?.tripayPolling.hasApiKey ? 'Tersedia' : 'Belum Diset'}
                  </strong>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-600 shrink-0">Interval (menit):</label>
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={autoForm.tripayPollingMinutes}
                    onChange={(e) =>
                      setAutoForm((p) => ({ ...p, tripayPollingMinutes: Number(e.target.value) || 5 }))
                    }
                    className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-md tabular-nums"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">Bot Telegram Pembukuan</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoForm.telegramEnabled}
                      onChange={(e) => setAutoForm((p) => ({ ...p, telegramEnabled: e.target.checked }))}
                    />
                    Aktif
                  </label>
                </div>
                <div className="text-[11px] text-slate-500">
                  Status:{' '}
                  <strong className="text-slate-700">
                    {overview?.telegramBot.pollingRunning
                      ? `Berjalan (@${overview.telegramBot.botUsername || 'bot'})`
                      : 'Berhenti'}
                  </strong>
                </div>
                <div className="text-[11px] text-slate-500">
                  Token: {overview?.telegramBot.hasToken ? 'Tersedia' : 'Belum Diset'}
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">Asisten &amp; Input AI</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoForm.aiEnabled}
                      onChange={(e) => setAutoForm((p) => ({ ...p, aiEnabled: e.target.checked }))}
                    />
                    Aktif
                  </label>
                </div>
                <div className="text-[11px] text-slate-500">
                  Provider: <strong className="text-slate-700">{overview?.aiAssistant.provider || 'GEMINI'}</strong> ·{' '}
                  {overview?.aiAssistant.model || '-'}
                </div>
                <div className="text-[11px] text-slate-500">
                  Kunci Server:{' '}
                  {overview?.aiAssistant.geminiConfigured || overview?.aiAssistant.hasOpenaiKey
                    ? 'Terdeteksi'
                    : 'Belum Diset'}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Jadwal otomatis tetap berjalan akurat meski server VPS atau PM2 di-restart.
            </span>
            <button
              type="submit"
              disabled={savingAuto}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {savingAuto ? 'Menyimpan...' : 'Simpan Pengaturan Otomatisasi'}
            </button>
          </div>
        </form>
      )}

      {/* ==================== TAB 3: BACKUP & PULIHKAN PENGATURAN ==================== */}
      {sectionTab === 'settings_backup' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Backup &amp; Pemulihan (Restore) File Pengaturan (.json)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                  Ekspor atau pulihkan konfigurasi tampilan, logo, tata letak dashboard, visibilitas/nama menu, jadwal auto-backup, serta preferensi non-rahasia Tripay, AI, dan Bot Telegram. Kunci API &amp; kata sandi tidak pernah disertakan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload &amp; Pulihkan (.json)
                  <input type="file" accept=".json,application/json" onChange={handleUploadSettingsJson} className="hidden" />
                </label>
                <button
                  type="button"
                  disabled={exportingSettings}
                  onClick={handleExportSettingsJson}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  {exportingSettings ? 'Mengekspor...' : 'Download Backup Pengaturan (.json)'}
                </button>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <strong>Keamanan Terjaga:</strong> File JSON pengaturan hanya menyimpan tema, identitas, jadwal otomatisasi, serta ID chat/model non-rahasia. Token Bot Telegram, API Key Tripay, API Key Gemini/OpenAI, dan akun pengguna tetap aman tersimpan terpisah di server.
              </div>
            </div>
          </div>

          {/* Checkpoint Pengaturan di Server */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Checkpoint Pengaturan di Server ({snapshots.length}/10)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Simpan titik pemulihan sebelum mengubah pengaturan. Sistem juga otomatis membuat checkpoint sebelum setiap proses restore.
                </p>
              </div>
              <form onSubmit={handleCreateSnapshot} className="flex items-center gap-2">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="Label checkpoint (mis. Sebelum ubah tema)"
                  className="w-60 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={creatingSnap}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <History className="w-3.5 h-3.5" />
                  {creatingSnap ? 'Menyimpan...' : 'Simpan Checkpoint'}
                </button>
              </form>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2.5 px-4 font-medium">Label Checkpoint</th>
                    <th className="py-2.5 px-4 font-medium">Jenis</th>
                    <th className="py-2.5 px-4 font-medium">Identitas Tersimpan</th>
                    <th className="py-2.5 px-4 font-medium">Dibuat Oleh</th>
                    <th className="py-2.5 px-4 font-medium">Waktu</th>
                    <th className="py-2.5 px-4 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Belum ada checkpoint pengaturan tersimpan. Buat checkpoint di atas sebelum bereksperimen dengan pengaturan baru.
                      </td>
                    </tr>
                  ) : (
                    snapshots.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{s.label}</td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {s.snapshot_type === 'PRE_RESTORE' ? 'Otomatis Sebelum Restore' : 'Manual'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          {[s.app_name, s.company_name].filter(Boolean).join(' · ') || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{s.created_by}</td>
                        <td className="py-2.5 px-4 tabular-nums text-slate-600">{formatDateTimeID(s.created_at)}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-3">
                            <button
                              type="button"
                              onClick={() => setSnapActionTarget({ mode: 'restore', item: s })}
                              className="text-amber-700 hover:underline inline-flex items-center gap-1 font-medium"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Pulihkan
                            </button>
                            <button
                              type="button"
                              onClick={() => setSnapActionTarget({ mode: 'delete', item: s })}
                              className="text-rose-700 hover:underline inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: PANDUAN GRUP BOT BACKUP TELEGRAM ==================== */}
      {sectionTab === 'guide' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="border-b border-slate-100 pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Panduan Setup Grup Bot Backup Telegram &amp; Auto-Hapus 7 Hari
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-3xl">
                Backup lokal tersimpan di VPS sesuai batas retensi, sedangkan salinan terkompresi (<span className="font-mono">.db.gz</span>) dikirim otomatis ke grup Telegram khusus backup yang Anda buat.
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
              <div className="text-slate-500">Perkiraan Ukuran &amp; Jadwal Kirim</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                ~{estimatedCompressedBackupKb} KB/file · Setiap {autoForm.autoBackupIntervalHours} jam
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Langkah 1 · Ambil Chat ID Grup Backup Anda
                </h4>
                <button
                  type="button"
                  onClick={() => copyCommand('cmd_myid', '/myid')}
                  className="px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  {copiedId === 'cmd_myid' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedId === 'cmd_myid' ? 'Disalin' : 'Salin /myid'}
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Buka grup Telegram yang sudah berisi bot Joyonet Anda, lalu kirim perintah <span className="font-mono font-semibold">/myid</span>. Bot akan membalas <strong>Chat ID</strong> grup (diawali tanda minus, misalnya <span className="font-mono">-1001234567890</span>). Setelah itu kembali ke tab <strong>Backup &amp; Otomatisasi All Database</strong>, klik <strong>Cek Grup Terbaru</strong> atau tempel Chat ID tersebut pada kolom <strong>Chat ID Grup / Tujuan Backup</strong>.
              </p>
              <div className="text-[11px] text-slate-500">
                Tips: Jika ingin grup ini khusus menerima backup tanpa memproses catatan transaksi AI, cukup jangan masukkan Chat ID grup backup ke daftar Topic transaksi utama.
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900">
                Langkah 2 · Aktifkan Hapus Otomatis 7 Hari di Grup Telegram
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Aturan resmi Telegram Bot API hanya mengizinkan bot menghapus pesan di bawah 48 jam. Agar file backup lama di grup otomatis bersih setiap <strong>7 hari</strong>, aktifkan langsung fitur bawaan Telegram pada grup backup tersebut:
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 space-y-1">
                <div>1. Buka grup Telegram backup Anda.</div>
                <div>2. Ketuk nama grup di bagian atas → pilih ikon <strong>Edit / Titik Tiga (⋮)</strong>.</div>
                <div>3. Pilih <strong>Hapus Otomatis (Auto-Delete Messages)</strong> → pilih <strong>1 minggu (7 hari)</strong>.</div>
              </div>
              <p className="text-[11px] text-slate-500">
                Memisahkan grup backup dari grup transaksi memastikan riwayat pencatatan transaksi Anda tetap aman dan tidak ikut terhapus otomatis.
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Langkah 3 · Uji Kirim Backup &amp; Cara Memulihkan (.db.gz)
                </h4>
                <button
                  type="button"
                  onClick={() => setSectionTab('db')}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-200 bg-slate-50 text-slate-800 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  Buka Pengaturan Backup Telegram
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Centang <strong>Kirim Otomatis ke Telegram Tiap Auto-Backup</strong>, klik <strong>Simpan Pengaturan Backup</strong>, lalu tekan <strong>Kirim Backup ke Telegram Sekarang</strong> untuk memastikan file <span className="font-mono">.db.gz</span> langsung masuk ke grup Anda.
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Jika suatu saat perlu memulihkan data: unduh file <span className="font-mono">.db.gz</span> dari grup Telegram, lalu unggah langsung lewat tombol <strong>Upload &amp; Restore .db / .gz</strong> di Tab 1 (tidak perlu ekstrak manual).
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-1.5 bg-slate-50/70">
              <h4 className="text-xs font-semibold text-slate-900">
                Catatan Keamanan GitHub (Source Code Saja)
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Gunakan GitHub hanya untuk menyinkronkan kode aplikasi (<span className="font-mono">git push / pull</span>). Jangan pernah mengunggah file <span className="font-mono">.db</span>, folder <span className="font-mono">data/</span>, atau <span className="font-mono">.env</span> ke GitHub agar data keuangan dan token bot tetap aman.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI RESTORE DB LOKAL (SAAT STANDALONE) ==================== */}
      {localRestoreTarget && (
        <div
          onClick={() => !restoringDb && setLocalRestoreTarget(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <h3 className="text-base font-semibold text-slate-900">Konfirmasi Pemulihan All Database</h3>
              <button
                type="button"
                disabled={restoringDb}
                onClick={() => setLocalRestoreTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Anda akan memulihkan seluruh database dari <strong>{localRestoreTarget.label}</strong>. Sistem otomatis membuat backup keamanan kondisi saat ini sebelum menimpa data aktif.
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={restoringDb}
                onClick={() => setLocalRestoreTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={restoringDb}
                onClick={handleConfirmLocalRestoreDb}
                className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
              >
                {restoringDb ? 'Memulihkan...' : 'Ya, Pulihkan Database'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI HAPUS DB LOKAL (SAAT STANDALONE) ==================== */}
      {localDeleteTarget && (
        <div
          onClick={() => setLocalDeleteTarget(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold text-slate-900">Hapus Snapshot Backup?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              File <span className="font-mono font-semibold text-slate-900">{localDeleteTarget}</span> akan dihapus permanen dari penyimpanan server.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLocalDeleteTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmLocalDeleteDb}
                className="px-4 py-2 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI RESTORE PENGATURAN JSON ==================== */}
      {restoreJsonTarget && (
        <div
          onClick={() => !restoringSettings && setRestoreJsonTarget(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Pulihkan Pengaturan dari File JSON</h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">{restoreJsonTarget.fileName}</p>
              </div>
              <button
                type="button"
                disabled={restoringSettings}
                onClick={() => setRestoreJsonTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
              <div>
                Diekspor pada:{' '}
                <strong className="tabular-nums">
                  {restoreJsonTarget.bundle.exported_at
                    ? formatDateTimeID(restoreJsonTarget.bundle.exported_at)
                    : '-'}
                </strong>
              </div>
              <div>
                Oleh: <strong>{restoreJsonTarget.bundle.exported_by || '-'}</strong>
              </div>
              {restoreJsonTarget.bundle.sections?.appearance_config && (
                <div>
                  Identitas:{' '}
                  <strong>
                    {restoreJsonTarget.bundle.sections.appearance_config.app_name} ·{' '}
                    {restoreJsonTarget.bundle.sections.appearance_config.company_name}
                  </strong>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">Pilih bagian yang akan dipulihkan:</div>
              {restoreJsonTarget.bundle.sections?.appearance_config && (
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={restoreOpts.restoreAppearance}
                    onChange={(e) => setRestoreOpts((p) => ({ ...p, restoreAppearance: e.target.checked }))}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900">Identitas, Tampilan, Dashboard &amp; Menu</div>
                    <div className="text-[11px] text-slate-500">
                      Logo, warna tema, judul dashboard, visibilitas &amp; nama menu, dan batas sesi idle.
                    </div>
                  </div>
                </label>
              )}
              {restoreJsonTarget.bundle.sections?.automation && (
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={restoreOpts.restoreAutomation}
                    onChange={(e) => setRestoreOpts((p) => ({ ...p, restoreAutomation: e.target.checked }))}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900">Otomatisasi &amp; Konfigurasi Integrasi Non-Rahasia</div>
                    <div className="text-[11px] text-slate-500">
                      Jadwal auto-backup, retensi hapus otomatis, cek terlambat, interval Tripay, provider AI, dan chat/topic Telegram (tanpa API key/token).
                    </div>
                  </div>
                </label>
              )}
              {typeof restoreJsonTarget.bundle.sections?.accounting_opening_cutoff_date === 'string' && (
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={restoreOpts.restoreCutoff}
                    onChange={(e) => setRestoreOpts((p) => ({ ...p, restoreCutoff: e.target.checked }))}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900">Tanggal Cutoff Saldo Awal Akuntansi</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {restoreJsonTarget.bundle.sections.accounting_opening_cutoff_date || '(Kosong)'}
                    </div>
                  </div>
                </label>
              )}
            </div>

            <div className="text-[11px] text-slate-600 bg-amber-50 border border-amber-200 rounded-lg p-2.5 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Sistem otomatis menyimpan checkpoint kondisi saat ini sebelum memulihkan agar Anda bisa membatalkan perubahan kapan saja.
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={restoringSettings}
                onClick={() => setRestoreJsonTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  restoringSettings ||
                  (!restoreOpts.restoreAppearance && !restoreOpts.restoreAutomation && !restoreOpts.restoreCutoff)
                }
                onClick={handleConfirmRestoreSettingsJson}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {restoringSettings ? 'Memulihkan...' : 'Pulihkan Pengaturan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI CHECKPOINT ==================== */}
      {snapActionTarget && (
        <div
          onClick={() => !restoringSettings && setSnapActionTarget(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold text-slate-900">
              {snapActionTarget.mode === 'restore' ? 'Pulihkan Checkpoint Pengaturan?' : 'Hapus Checkpoint Pengaturan?'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {snapActionTarget.mode === 'restore'
                ? `Seluruh tampilan, tema, menu, dan jadwal otomatisasi akan dikembalikan ke checkpoint "${snapActionTarget.item.label}". Checkpoint pengaman kondisi saat ini akan dibuat otomatis terlebih dahulu.`
                : `Checkpoint "${snapActionTarget.item.label}" akan dihapus dari daftar checkpoint server.`}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={restoringSettings}
                onClick={() => setSnapActionTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={restoringSettings}
                onClick={handleConfirmSnapshotAction}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${
                  snapActionTarget.mode === 'restore'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {restoringSettings
                  ? 'Memproses...'
                  : snapActionTarget.mode === 'restore'
                    ? 'Ya, Pulihkan'
                    : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
