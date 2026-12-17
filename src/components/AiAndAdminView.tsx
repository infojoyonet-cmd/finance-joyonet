import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DatabaseBackup,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  History,
  KeyRound,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportReportPdfPrint,
  exportToCsv,
  exportToExcel,
  formatDateTimeID,
  formatRp,
  getJakartaCurrentMonthYm,
  getJakartaTodayYmd,
  getSessionToken,
} from '../lib/api.ts';
import AiTransactionInputModal from './AiTransactionInputModal.tsx';
import PaginationBar from './PaginationBar.tsx';
import RowActionsMenu from './RowActionsMenu.tsx';

interface AiAndAdminViewProps {
  initialSubTab?: 'ai' | 'users' | 'audit' | 'qa';
  userPermissions: Record<string, boolean>;
  userRole: string;
  currentUserId?: number;
  appearance?: AppearanceConfig;
  onNavigate?: (
    tab: string,
    ctx?: { subTab?: string; statusFilter?: string; reportType?: string; search?: string },
  ) => void;
}

const ANALYSIS_PRESETS = [
  'Analisis Keuangan Menyeluruh & Laba/Rugi Bulanan',
  'Deteksi Selisih Tripay, Transaksi Ganda & Belum Cocok',
  'Analisis Efisiensi Metode Pembayaran & Biaya Gateway',
  'Analisis Kelompok Pelanggan & Rekomendasi Pengendalian Biaya',
];

const PERMISSION_LABELS: Record<string, { label: string; group: string }> = {
  view_dashboard: { label: 'Lihat Dashboard Utama', group: 'Utama' },
  manage_customers: { label: 'Kelola Pelanggan & Kelompok', group: 'Utama' },
  manage_invoices: { label: 'Upload & Kelola Tagihan', group: 'Utama' },
  manage_tripay: { label: 'Konfigurasi & Sync API Tripay', group: 'Pembayaran & Tripay' },
  reconcile_payments: { label: 'Rekonsiliasi & Settlement Tripay', group: 'Pembayaran & Tripay' },
  record_manual_cash: { label: 'Catat Pembayaran Tunai', group: 'Pembayaran & Tripay' },
  record_manual_bank: { label: 'Catat Transfer Bank Manual', group: 'Pembayaran & Tripay' },
  verify_manual_payments: { label: 'Verifikasi Pembayaran Manual', group: 'Pembayaran & Tripay' },
  manage_payment_methods: { label: 'Kelola Metode & COA Pembayaran', group: 'Pembayaran & Tripay' },
  manage_expenses: { label: 'Kelola Pengeluaran, Hutang & Aset', group: 'Akuntansi & Biaya' },
  manage_coa: { label: 'Kelola COA & Tutup Buku', group: 'Akuntansi & Biaya' },
  create_manual_journal: { label: 'Buat & Koreksi Jurnal Umum', group: 'Akuntansi & Biaya' },
  view_reports: { label: 'Lihat & Export Laporan Keuangan', group: 'Akuntansi & Biaya' },
  view_ai: { label: 'Lihat Riwayat Analisis AI', group: 'Analisis & Tata Kelola' },
  run_ai: { label: 'Jalankan & Hapus Analisis AI', group: 'Analisis & Tata Kelola' },
  manage_ai_config: { label: 'Atur Provider & Model AI', group: 'Analisis & Tata Kelola' },
  manage_users: { label: 'Kelola Pengguna & Hak Akses', group: 'Analisis & Tata Kelola' },
  view_audit_logs: { label: 'Lihat & Export Audit Trail', group: 'Analisis & Tata Kelola' },
  manage_backups: { label: 'Buat, Hapus & Restore Backup', group: 'Analisis & Tata Kelola' },
  manage_appearance: { label: 'Ubah Tampilan & Branding', group: 'Analisis & Tata Kelola' },
};

const ROLE_LEVELS: Record<string, number> = {
  KASIR: 1,
  ADMIN_KEUANGAN: 2,
  OWNER: 3,
  SUPERADMIN: 4,
};

const ROLE_OPTIONS = [
  { value: 'SUPERADMIN', label: 'SUPERADMIN' },
  { value: 'OWNER', label: 'OWNER' },
  { value: 'ADMIN_KEUANGAN', label: 'ADMIN KEUANGAN' },
  { value: 'KASIR', label: 'KASIR' },
] as const;

function getRoleLevel(role?: string): number {
  return ROLE_LEVELS[String(role || '')] ?? 0;
}

function canManageTargetUser(actorRole: string, target: { id?: number; role?: string }, currentUserId?: number): boolean {
  if (!target || target.id === currentUserId) return false;
  return getRoleLevel(actorRole) > getRoleLevel(target.role);
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-800">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAiMarkdown({ text }: { text: string }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
      {lines.map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={i} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="text-xs font-bold text-slate-900 pt-2">
              {renderInlineBold(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="text-sm font-bold text-slate-900 pt-2 border-b border-slate-100 pb-1">
              {renderInlineBold(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h3 key={i} className="text-sm font-bold text-slate-900 pt-2">
              {renderInlineBold(line.slice(2))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(line.trim())) {
          return (
            <div key={i} className="flex items-start gap-2 pl-2">
              <span className="text-slate-400 mt-0.5">•</span>
              <span className="flex-1">{renderInlineBold(line.trim().replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        const numMatch = line.trim().match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-2">
              <span className="font-semibold text-slate-700 shrink-0">{numMatch[1]}</span>
              <span className="flex-1">{renderInlineBold(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export default function AiAndAdminView({
  initialSubTab = 'ai',
  userPermissions,
  userRole,
  currentUserId,
  appearance,
  onNavigate,
}: AiAndAdminViewProps) {
  const [subTab, setSubTab] = useState<'ai' | 'users' | 'audit' | 'qa'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const canViewAi = userRole === 'SUPERADMIN' || userPermissions.view_ai;
  const canRunAi = userRole === 'SUPERADMIN' || userPermissions.run_ai;
  const canManageAi = userRole === 'SUPERADMIN' || userPermissions.manage_ai_config;
  const canManageUsers = userRole === 'SUPERADMIN' || userPermissions.manage_users;
  const canViewAudit = userRole === 'SUPERADMIN' || userPermissions.view_audit_logs;
  const canManageBackups = userRole === 'SUPERADMIN' || userPermissions.manage_backups;
  const isSuper = userRole === 'SUPERADMIN';
  const subordinateRoleOptions = useMemo(
    () => ROLE_OPTIONS.filter((r) => getRoleLevel(r.value) < getRoleLevel(userRole)),
    [userRole],
  );
  const defaultSubordinateRole: string = subordinateRoleOptions[0]?.value || 'KASIR';

  // AI state
  const [aiConfig, setAiConfig] = useState<any>(null);
  const [aiAnalyses, setAiAnalyses] = useState<any[]>([]);
  const [aiProvider, setAiProvider] = useState<'GEMINI' | 'OPENAI'>('GEMINI');
  const [aiModel, setAiModel] = useState('gemini-4-hydrogen');
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiMaxTokens, setAiMaxTokens] = useState(2000);
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [showAiConfigModal, setShowAiConfigModal] = useState(false);
  const [analysisType, setAnalysisType] = useState(ANALYSIS_PRESETS[0]);
  const [analysisPeriod, setAnalysisPeriod] = useState(() => getJakartaCurrentMonthYm());
  const [customQuestion, setCustomQuestion] = useState('');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiSearch, setAiSearch] = useState('');
  const [aiPage, setAiPage] = useState(1);
  const [aiPageSize, setAiPageSize] = useState(5);
  const [showAiEntryModal, setShowAiEntryModal] = useState(false);
  const [showRunAnalysisPanel, setShowRunAnalysisPanel] = useState(false);

  // AI & Telegram Entry Logs state
  const [aiEntryLogs, setAiEntryLogs] = useState<any[]>([]);
  const [aiLogSearch, setAiLogSearch] = useState('');
  const [aiLogSourceFilter, setAiLogSourceFilter] = useState<'ALL' | 'WEB_AI' | 'TELEGRAM'>('ALL');
  const [aiLogPage, setAiLogPage] = useState(1);
  const [aiLogPageSize, setAiLogPageSize] = useState(10);

  // Telegram Bot state
  const [showTelegramSettings, setShowTelegramSettings] = useState(false);
  const [tgConfig, setTgConfig] = useState<any>(null);
  const [tgActorUsers, setTgActorUsers] = useState<any[]>([]);
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgBotTokenInput, setTgBotTokenInput] = useState('');
  const [tgAllowedIdsInput, setTgAllowedIdsInput] = useState('');
  const [tgActorUserId, setTgActorUserId] = useState('');
  const [tgIncomeTopicId, setTgIncomeTopicId] = useState('');
  const [tgExpenseTopicId, setTgExpenseTopicId] = useState('');
  const [tgTopicStrict, setTgTopicStrict] = useState(true);
  const [tgLogs, setTgLogs] = useState<any[]>([]);
  const [tgPendingChats, setTgPendingChats] = useState<any[]>([]);
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);

  const canUseAiEntry =
    isSuper ||
    Boolean(
      userPermissions.manage_expenses || userPermissions.record_manual_cash || userPermissions.record_manual_bank,
    );

  // Users state
  const [users, setUsers] = useState<any[]>([]);
  const [roleDefaults, setRoleDefaults] = useState<any>({});
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [showUserModal, setShowUserModal] = useState(false);
  const [userForm, setUserForm] = useState({
    username: '',
    email: '',
    full_name: '',
    password: '',
    role: defaultSubordinateRole,
  });
  const [editingUser, setEditingUser] = useState<any>(null);
  const [editUserForm, setEditUserForm] = useState({
    full_name: '',
    email: '',
    role: 'ADMIN_KEUANGAN',
    password: '',
  });
  const [permModalUser, setPermModalUser] = useState<any>(null);
  const [permDraft, setPermDraft] = useState<Record<string, boolean>>({});
  const [confirmDeactivateUser, setConfirmDeactivateUser] = useState<any>(null);
  const [showOwnPwModal, setShowOwnPwModal] = useState(false);
  const [ownPwForm, setOwnPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  // Audit & Backups
  const [auditTab, setAuditTab] = useState<'logs' | 'backups'>(canViewAudit ? 'logs' : 'backups');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('ALL');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [auditEntityFilter, setAuditEntityFilter] = useState('ALL');
  const [auditStartDate, setAuditStartDate] = useState('');
  const [auditEndDate, setAuditEndDate] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));
  const [auditDetailItem, setAuditDetailItem] = useState<any>(null);

  const [backups, setBackups] = useState<any[]>([]);
  const [backupPage, setBackupPage] = useState(1);
  const [backupPageSize, setBackupPageSize] = useState(10);
  const [restoreTarget, setRestoreTarget] = useState<{ filename?: string; fileBase64?: string; label: string } | null>(
    null,
  );
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  // QA Runner
  const [qaResult, setQaResult] = useState<any>(null);
  const [qaLoading, setQaLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowAiConfigModal(false);
      setShowUserModal(false);
      setEditingUser(null);
      setPermModalUser(null);
      setConfirmDeactivateUser(null);
      setShowOwnPwModal(false);
      setAuditDetailItem(null);
      setRestoreTarget(null);
      setDeleteBackupTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadData = async () => {
    try {
      if (canViewAi) {
        const [cfg, hist] = await Promise.all([apiFetch('/api/ai/config'), apiFetch('/api/ai/analyses')]);
        setAiConfig(cfg);
        setAiProvider(cfg.provider);
        setAiModel(cfg.model);
        setAiEnabled(cfg.enabled);
        setAiMaxTokens(cfg.maxTokens);
        setAiAnalyses(hist);
      }
      if (canViewAi || canUseAiEntry) {
        try {
          const entryLogsRes = await apiFetch('/api/ai/entry-logs');
          setAiEntryLogs(Array.isArray(entryLogsRes) ? entryLogsRes : []);
        } catch {
          setAiEntryLogs([]);
        }
      }
      if (canManageAi) {
        const [tgRes, tgLogRes] = await Promise.all([apiFetch('/api/telegram/config'), apiFetch('/api/telegram/logs')]);
        setTgConfig(tgRes.config);
        setTgActorUsers(tgRes.actorUsers || []);
        setTgEnabled(Boolean(tgRes.config?.enabled));
        setTgAllowedIdsInput((tgRes.config?.allowedChatIds || []).join(', '));
        setTgActorUserId(tgRes.config?.actorUserId ? String(tgRes.config.actorUserId) : '');
        setTgIncomeTopicId(tgRes.config?.incomeTopicId || '');
        setTgExpenseTopicId(tgRes.config?.expenseTopicId || '');
        setTgTopicStrict(tgRes.config?.topicStrict !== false);
        setTgLogs(tgLogRes.logs || []);
        setTgPendingChats(tgLogRes.pendingChats || []);
      }
      if (canManageUsers) {
        const [uRes, rRes] = await Promise.all([apiFetch('/api/users'), apiFetch('/api/users/role-defaults')]);
        setUsers(uRes);
        setRoleDefaults(rRes);
      }
      if (canViewAudit) {
        const params = new URLSearchParams();
        if (auditStartDate) params.set('startDate', auditStartDate);
        if (auditEndDate) params.set('endDate', auditEndDate);
        const aRes = await apiFetch(`/api/audit-logs${params.toString() ? `?${params.toString()}` : ''}`);
        setAuditLogs(aRes);
      }
      if (canManageBackups) {
        const bRes = await apiFetch('/api/backups');
        setBackups(bRes);
      }
      if (isSuper) {
        try {
          const latestQa = await apiFetch('/api/qa/latest');
          if (latestQa) setQaResult(latestQa);
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    loadData();
  }, [auditStartDate, auditEndDate]);

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/ai/config', {
        method: 'POST',
        body: JSON.stringify({
          enabled: aiEnabled,
          provider: aiProvider,
          model: aiModel,
          maxTokens: Number(aiMaxTokens),
          openaiApiKey: openaiKeyInput || undefined,
        }),
      });
      setAiConfig(res.config);
      setOpenaiKeyInput('');
      setShowAiConfigModal(false);
      setFeedback({ type: 'ok', text: 'Pengaturan Integrasi AI berhasil disimpan.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRunAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiRunning(true);
    setFeedback(null);
    try {
      await apiFetch('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({
          analysisType,
          periodMonth: analysisPeriod,
          customQuestion,
        }),
      });
      setCustomQuestion('');
      setAiPage(1);
      setFeedback({ type: 'ok', text: 'Analisis AI selesai dan tersimpan dengan referensi data sumber.' });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setAiRunning(false);
    }
  };

  const handleDeleteAiAnalysis = async (id: number) => {
    try {
      await apiFetch(`/api/ai/analyses/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Riwayat analisis AI #${id} dihapus.` });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSaveTelegramConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/telegram/config', {
        method: 'POST',
        body: JSON.stringify({
          enabled: tgEnabled,
          botToken: tgBotTokenInput.trim() || undefined,
          allowedChatIds: tgAllowedIdsInput,
          actorUserId: tgActorUserId ? Number(tgActorUserId) : null,
          incomeTopicId: tgIncomeTopicId.trim(),
          expenseTopicId: tgExpenseTopicId.trim(),
          topicStrict: tgTopicStrict,
        }),
      });
      setTgConfig(res.config);
      setTgBotTokenInput('');
      setTgAllowedIdsInput((res.config?.allowedChatIds || []).join(', '));
      setTgIncomeTopicId(res.config?.incomeTopicId || '');
      setTgExpenseTopicId(res.config?.expenseTopicId || '');
      setTgTopicStrict(res.config?.topicStrict !== false);
      setFeedback({
        type: 'ok',
        text: tgEnabled
          ? 'Konfigurasi Bot Telegram disimpan dan polling bot diaktifkan.'
          : 'Konfigurasi Bot Telegram disimpan (status nonaktif).',
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setTgSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTgTesting(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/telegram/test', {
        method: 'POST',
        body: JSON.stringify({ botToken: tgBotTokenInput.trim() || undefined }),
      });
      setFeedback({
        type: 'ok',
        text: `Terhubung ke Bot Telegram @${res.bot?.username || '-'} (${res.bot?.firstName || 'OK'}).`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setTgTesting(false);
    }
  };

  const handleAllowTelegramChat = async (chatId: string) => {
    try {
      const res = await apiFetch('/api/telegram/allow-chat', {
        method: 'POST',
        body: JSON.stringify({ chatId }),
      });
      setTgAllowedIdsInput((res.allowedChatIds || []).join(', '));
      setFeedback({ type: 'ok', text: `Chat ID ${chatId} ditambahkan ke daftar izin Bot Telegram.` });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRefreshTelegramLogs = async () => {
    try {
      const promises: Promise<any>[] = [apiFetch('/api/telegram/config'), apiFetch('/api/telegram/logs')];
      if (canViewAi || canUseAiEntry) {
        promises.push(apiFetch('/api/ai/entry-logs'));
      }
      const [tgRes, tgLogRes, entryLogsRes] = await Promise.all(promises);
      setTgConfig(tgRes.config);
      setTgIncomeTopicId(tgRes.config?.incomeTopicId || '');
      setTgExpenseTopicId(tgRes.config?.expenseTopicId || '');
      setTgTopicStrict(tgRes.config?.topicStrict !== false);
      setTgLogs(tgLogRes.logs || []);
      setTgPendingChats(tgLogRes.pendingChats || []);
      if (Array.isArray(entryLogsRes)) {
        setAiEntryLogs(entryLogsRes);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      });
      setShowUserModal(false);
      setUserForm({ username: '', email: '', full_name: '', password: '', role: defaultSubordinateRole });
      setFeedback({ type: 'ok', text: 'Pengguna baru berhasil ditambahkan.' });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      await apiFetch(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: editUserForm.full_name,
          email: editUserForm.email,
          role: editUserForm.role,
          password: editUserForm.password.trim() ? editUserForm.password.trim() : undefined,
        }),
      });
      setEditingUser(null);
      setFeedback({ type: 'ok', text: `Profil pengguna @${editingUser.username} berhasil diperbarui.` });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSavePermissions = async () => {
    if (!permModalUser) return;
    try {
      await apiFetch(`/api/users/${permModalUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: permDraft }),
      });
      setPermModalUser(null);
      setFeedback({ type: 'ok', text: `Hak akses untuk @${permModalUser.username} berhasil diperbarui.` });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleToggleUserActive = async (u: any) => {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      setConfirmDeactivateUser(null);
      setFeedback({
        type: 'ok',
        text: `Akun @${u.username} berhasil ${u.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ownPwForm.newPassword !== ownPwForm.confirmPassword) {
      setFeedback({ type: 'err', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: ownPwForm.currentPassword,
          newPassword: ownPwForm.newPassword,
        }),
      });
      setShowOwnPwModal(false);
      setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setFeedback({ type: 'ok', text: res.message || 'Kata sandi Anda berhasil diubah.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleCreateBackup = async () => {
    try {
      await apiFetch('/api/backups', { method: 'POST' });
      setFeedback({ type: 'ok', text: 'Backup database relasional berhasil dibuat.' });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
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
      setFeedback({ type: 'err', text: err.message });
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
      setRestoreTarget({ fileBase64, label: `File upload "${file.name}" (${Math.round(file.size / 1024)} KB)` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ ok: boolean; safetyBackup?: string; message?: string }>('/api/backups/restore', {
        method: 'POST',
        body: JSON.stringify({
          filename: restoreTarget.filename,
          fileBase64: restoreTarget.fileBase64,
        }),
      });
      setRestoreTarget(null);
      setFeedback({
        type: 'ok',
        text:
          res.message ||
          `Database berhasil dipulihkan!${res.safetyBackup ? ` Cadangan pengaman disimpan sebagai ${res.safetyBackup}.` : ''}`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmDeleteBackup = async () => {
    if (!deleteBackupTarget) return;
    try {
      await apiFetch(`/api/backups/${encodeURIComponent(deleteBackupTarget)}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Snapshot backup ${deleteBackupTarget} berhasil dihapus.` });
      setDeleteBackupTarget(null);
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRunQa = async () => {
    setQaLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/qa/run', { method: 'POST' });
      setQaResult(res);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setQaLoading(false);
    }
  };

  // Derived filtered AI analyses
  const filteredAiAnalyses = useMemo(() => {
    const q = aiSearch.trim().toLowerCase();
    if (!q) return aiAnalyses;
    return aiAnalyses.filter(
      (a) =>
        String(a.analysis_type || '').toLowerCase().includes(q) ||
        String(a.result_markdown || '').toLowerCase().includes(q) ||
        String(a.prompt_summary || '').toLowerCase().includes(q),
    );
  }, [aiAnalyses, aiSearch]);
  const pagedAiAnalyses = useMemo(
    () => filteredAiAnalyses.slice((aiPage - 1) * aiPageSize, aiPage * aiPageSize),
    [filteredAiAnalyses, aiPage, aiPageSize],
  );

  // Derived filtered AI & Telegram transaction entry logs
  const filteredAiEntryLogs = useMemo(() => {
    const q = aiLogSearch.trim().toLowerCase();
    return aiEntryLogs.filter((l) => {
      if (aiLogSourceFilter !== 'ALL' && l.source_channel !== aiLogSourceFilter) return false;
      if (!q) return true;
      const hay = [
        l.description,
        l.input_summary,
        l.ref_number,
        l.journal_number,
        l.actor_username,
        l.telegram_username,
        l.topic_label,
        l.entry_type,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [aiEntryLogs, aiLogSearch, aiLogSourceFilter]);
  const pagedAiEntryLogs = useMemo(
    () => filteredAiEntryLogs.slice((aiLogPage - 1) * aiLogPageSize, aiLogPage * aiLogPageSize),
    [filteredAiEntryLogs, aiLogPage, aiLogPageSize],
  );

  // Derived filtered users
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        String(u.full_name || '').toLowerCase().includes(q) ||
        String(u.username || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userRoleFilter]);

  // Derived Audit options + filtered rows
  const auditFilterOptions = useMemo(() => {
    const usersSet = new Set<string>();
    const actionsSet = new Set<string>();
    const entitiesSet = new Set<string>();
    for (const a of auditLogs) {
      if (a.username) usersSet.add(a.username);
      if (a.action) actionsSet.add(a.action);
      if (a.entity_type) entitiesSet.add(a.entity_type);
    }
    return {
      users: Array.from(usersSet).sort(),
      actions: Array.from(actionsSet).sort(),
      entities: Array.from(entitiesSet).sort(),
    };
  }, [auditLogs]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((a) => {
      if (auditUserFilter !== 'ALL' && a.username !== auditUserFilter) return false;
      if (auditActionFilter !== 'ALL' && a.action !== auditActionFilter) return false;
      if (auditEntityFilter !== 'ALL' && a.entity_type !== auditEntityFilter) return false;
      if (!q) return true;
      return (
        String(a.username || '').toLowerCase().includes(q) ||
        String(a.action || '').toLowerCase().includes(q) ||
        String(a.summary || '').toLowerCase().includes(q) ||
        String(a.entity_type || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditUserFilter, auditActionFilter, auditEntityFilter]);

  const pagedAudit = useMemo(
    () => filteredAudit.slice((auditPage - 1) * auditPageSize, auditPage * auditPageSize),
    [filteredAudit, auditPage, auditPageSize],
  );

  const pagedBackups = useMemo(
    () => backups.slice((backupPage - 1) * backupPageSize, backupPage * backupPageSize),
    [backups, backupPage, backupPageSize],
  );

  const totalBackupKb = useMemo(
    () => Math.round(backups.reduce((s, b) => s + Number(b.size_bytes || 0), 0) / 1024),
    [backups],
  );

  const permissionGroups = useMemo(() => {
    const keys = Object.keys(roleDefaults[permModalUser?.role] || PERMISSION_LABELS);
    const groups = new Map<string, Array<{ key: string; label: string }>>();
    for (const k of keys) {
      const meta = PERMISSION_LABELS[k] || { label: k, group: 'Lainnya' };
      const list = groups.get(meta.group) || [];
      list.push({ key: k, label: meta.label });
      groups.set(meta.group, list);
    }
    return Array.from(groups.entries());
  }, [roleDefaults, permModalUser]);

  const headerMeta: Record<'ai' | 'users' | 'audit' | 'qa', { title: string; subtitle: string }> = {
    ai: {
      title: 'Analisis Keuangan AI (Read-Only)',
      subtitle: 'Analisa Laba/Rugi, efisiensi kanal Tripay, piutang menunggak & hutang vendor berbasis data aktual buku besar',
    },
    users: {
      title: 'Manajemen Pengguna & Hak Akses',
      subtitle: 'Kelola akun pengguna, reset kata sandi, ubah role, dan atur matriks izin per modul',
    },
    audit: {
      title: 'Audit Trail & Backup Database',
      subtitle: 'Pantau histori aktivitas lengkap beserta detail perubahan, export log, serta snapshot & pemulihan database',
    },
    qa: {
      title: `Pengujian Sistem Akuntansi Terisolasi (${qaResult?.total || 20} Kriteria)`,
      subtitle: 'Menguji alur Tripay, double-entry, hutang vendor, aset tetap, dan kunci periode di database terisolasi',
    },
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">{headerMeta[subTab].title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headerMeta[subTab].subtitle}</p>
        </div>

        {subTab === 'ai' && (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                aiConfig?.enabled
                  ? aiConfig?.provider === 'GEMINI' && !aiConfig?.geminiConfigured
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              {aiConfig?.enabled
                ? `${aiConfig?.provider || 'GEMINI'} · ${aiConfig?.model || '-'}`
                : 'AI Nonaktif'}
            </span>
            {canUseAiEntry && (
              <button
                type="button"
                onClick={() => setShowAiEntryModal(true)}
                className="px-3.5 py-1.5 text-xs font-medium bg-sky-600 text-white rounded-lg hover:bg-sky-700 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Input Transaksi AI
              </button>
            )}
            {canManageAi && (
              <button
                type="button"
                onClick={() => setShowAiConfigModal(true)}
                className="px-3.5 py-1.5 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Pengaturan Provider AI
              </button>
            )}
          </div>
        )}

        {subTab === 'users' && canManageUsers && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOwnPwModal(true)}
              className="px-3.5 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Ganti Sandi Saya
            </button>
            {subordinateRoleOptions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setUserForm({ username: '', email: '', full_name: '', password: '', role: defaultSubordinateRole });
                  setShowUserModal(true);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Pengguna
              </button>
            )}
          </div>
        )}

        {subTab === 'audit' && (canViewAudit || canManageBackups) && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {canViewAudit && (
              <button
                type="button"
                onClick={() => setAuditTab('logs')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                  auditTab === 'logs' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Log Audit ({auditLogs.length})
              </button>
            )}
            {canManageBackups && (
              <button
                type="button"
                onClick={() => setAuditTab('backups')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                  auditTab === 'backups' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <DatabaseBackup className="w-3.5 h-3.5" />
                Backup & Restore ({backups.length})
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="underline font-medium">
            Tutup
          </button>
        </div>
      )}

      {/* ==================== SUBTAB 1: AI INTEGRATION ==================== */}
      {subTab === 'ai' && canViewAi && (
        <div className="space-y-5">
          {/* Collapsible Panel: Jalankan Analisis Keuangan Baru */}
          <div className="bg-white border-2 border-violet-400 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-violet-50/85 border-b border-violet-200">
              <div>
                <h3 className="text-sm font-bold text-violet-950">Jalankan Analisis Keuangan Baru</h3>
                <p className="text-xs text-violet-800/80 mt-0.5">
                  AI membaca Laba/Rugi, Arus Kas, kanal Tripay, piutang menunggak &amp; hutang vendor tanpa mengubah saldo apa pun.
                </p>
              </div>
              {canRunAi ? (
                <button
                  type="button"
                  onClick={() => setShowRunAnalysisPanel((v) => !v)}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {showRunAnalysisPanel ? 'Tutup Form Analisis' : 'Buat Analisis Baru'}
                  {showRunAnalysisPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              ) : (
                <span className="text-xs text-slate-500">Mode baca histori analisis AI</span>
              )}
            </div>

            {canRunAi && showRunAnalysisPanel && (
              <form onSubmit={handleRunAi} className="p-5 border-t border-slate-200 space-y-3 bg-white">
                {aiConfig?.provider === 'GEMINI' && !aiConfig?.geminiConfigured && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800">
                    Kunci Gemini server belum terdeteksi. Hubungi Superadmin atau gunakan provider OpenAI di Pengaturan Provider AI.
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Fokus Analisis</label>
                    <select
                      value={analysisType}
                      onChange={(e) => setAnalysisType(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {ANALYSIS_PRESETS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Periode Bulan</label>
                    <input
                      type="month"
                      value={analysisPeriod}
                      onChange={(e) => setAnalysisPeriod(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-4 flex items-end">
                    <button
                      type="submit"
                      disabled={aiRunning || !aiConfig?.enabled}
                      className="w-full py-2 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {aiRunning ? 'Menganalisis Data...' : 'Jalankan Analisis AI'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pertanyaan Tambahan (Opsional)</label>
                  <textarea
                    rows={2}
                    value={customQuestion}
                    onChange={(e) => setCustomQuestion(e.target.value)}
                    placeholder="Contoh: Metode pembayaran mana yang paling hemat biaya merchant bulan ini?"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </form>
            )}
          </div>

          {/* Full-width Histori Hasil Analisis Keuangan AI */}
          <div className="bg-white border-2 border-indigo-400 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-indigo-200">
              <h3 className="text-sm font-bold text-indigo-950">
                Histori Hasil Analisis Keuangan AI ({filteredAiAnalyses.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={aiSearch}
                  onChange={(e) => {
                    setAiSearch(e.target.value);
                    setAiPage(1);
                  }}
                  placeholder="Cari fokus atau isi analisis..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            {pagedAiAnalyses.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                {aiAnalyses.length === 0
                  ? 'Belum ada analisis AI dijalankan. Klik "Buat Analisis Baru" di atas untuk memulai.'
                  : 'Tidak ada histori analisis yang cocok dengan pencarian.'}
              </div>
            ) : (
              <div className="space-y-4">
                {pagedAiAnalyses.map((a) => (
                  <div key={a.id} className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-100 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 text-sm">{a.analysis_type}</div>
                        <div className="text-slate-500 font-mono text-[11px] mt-0.5">
                          {a.provider} · {a.model} · {a.tokens_used} token · {formatDateTimeID(a.created_at)}
                          {a.created_by_name ? ` · oleh ${a.created_by_name}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => exportReportPdfPrint()}
                          className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" />
                          Cetak
                        </button>
                        {canRunAi && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAiAnalysis(a.id)}
                            className="px-2.5 py-1 text-[11px] font-medium border border-rose-200 rounded-lg text-rose-700 hover:bg-rose-50 flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    <FormattedAiMarkdown text={a.result_markdown} />

                    {onNavigate && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
                        <span className="text-slate-400 font-medium mr-1">Tindak Lanjut:</span>
                        <button
                          type="button"
                          onClick={() => onNavigate('reconciliation')}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                        >
                          Buka Rekonsiliasi Tripay
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('invoices', { statusFilter: 'Terlambat' })}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                        >
                          Buka Tagihan Terlambat
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('expenses')}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                        >
                          Buka Pengeluaran & Hutang
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('reports', { subTab: 'reports', reportType: 'income-statement' })}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                        >
                          Buka Laporan Laba Rugi
                        </button>
                      </div>
                    )}

                    <details className="text-xs text-slate-500 pt-1">
                      <summary className="cursor-pointer font-medium text-slate-700">
                        Lihat Data Sumber Terlampir (Audit Trail AI)
                      </summary>
                      <pre className="mt-2 bg-slate-50 p-3 rounded border border-slate-200 overflow-x-auto font-mono text-[11px] max-h-64">
                        {a.source_metrics_json}
                      </pre>
                    </details>
                  </div>
                ))}
              </div>
            )}

            <PaginationBar
              total={filteredAiAnalyses.length}
              page={aiPage}
              pageSize={aiPageSize}
              onPageChange={setAiPage}
              onPageSizeChange={setAiPageSize}
            />
          </div>
        </div>
      )}

      {/* ==================== LOG INPUT TRANSAKSI VIA AI & BOT TELEGRAM ==================== */}
      {subTab === 'ai' && (canViewAi || canUseAiEntry) && (
        <div className="bg-white border-2 border-teal-400 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-200 pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-teal-950 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-600" />
                Log Input Transaksi via AI &amp; Bot Telegram ({filteredAiEntryLogs.length})
              </h3>
              <p className="text-xs text-teal-800/80 mt-0.5">
                Riwayat seluruh transaksi pemasukan, pengeluaran &amp; pembayaran pelanggan yang dicatat lewat AI Web atau Bot Telegram. Klik <strong>View Jurnal</strong> untuk langsung membuka jurnalnya.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={aiLogSourceFilter}
                onChange={(e) => {
                  setAiLogSourceFilter(e.target.value as 'ALL' | 'WEB_AI' | 'TELEGRAM');
                  setAiLogPage(1);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
              >
                <option value="ALL">Semua Sumber</option>
                <option value="WEB_AI">Input AI Web</option>
                <option value="TELEGRAM">Bot Telegram</option>
              </select>
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={aiLogSearch}
                  onChange={(e) => {
                    setAiLogSearch(e.target.value);
                    setAiLogPage(1);
                  }}
                  placeholder="Cari keterangan, ref, jurnal..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={handleRefreshTelegramLogs}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Waktu</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Sumber</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Jenis</th>
                  <th className="py-2.5 px-3 font-semibold min-w-[260px]">Input &amp; Keterangan</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Nominal</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Referensi &amp; Jurnal</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedAiEntryLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                      Belum ada riwayat transaksi yang diinput via AI Web maupun Bot Telegram.
                    </td>
                  </tr>
                ) : (
                  pagedAiEntryLogs.map((log) => {
                    const effectiveStatus =
                      log.entry_type === 'PEMBAYARAN_PELANGGAN' && log.manual_verification_status
                        ? log.manual_verification_status
                        : log.status;
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-3 tabular-nums text-slate-500 whitespace-nowrap align-top">
                          <div>{formatDateTimeID(log.created_at)}</div>
                          <div className="text-[11px] text-slate-400">Tgl Tx: {log.tx_date || '-'}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          {log.source_channel === 'TELEGRAM' ? (
                            <div>
                              <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 font-semibold text-[11px]">
                                Bot Telegram
                              </span>
                              <div className="text-[11px] text-slate-500 mt-1">
                                {log.telegram_username ? `@${log.telegram_username}` : log.telegram_chat_id || '-'}
                                {log.topic_label ? ` · ${log.topic_label}` : ''}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]">
                                Input AI Web
                              </span>
                              <div className="text-[11px] text-slate-500 mt-1">
                                oleh {log.actor_username || '-'}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                              log.entry_type === 'PENGELUARAN'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : log.entry_type === 'PEMASUKAN_UMUM'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                            }`}
                          >
                            {log.entry_type === 'PENGELUARAN'
                              ? 'Pengeluaran'
                              : log.entry_type === 'PEMASUKAN_UMUM'
                              ? 'Pemasukan Umum'
                              : 'Bayar Tagihan'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 align-top">
                          <div className="font-medium text-slate-900">{log.description}</div>
                          {log.input_summary && (
                            <div className="text-[11px] text-slate-500 mt-0.5 whitespace-normal break-words">
                              Prompt: “{log.input_summary}”
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap align-top">
                          {formatRp(log.amount)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap align-top">
                          <div className="text-slate-700">{log.ref_number || '-'}</div>
                          {log.journal_number && (
                            <div className="text-indigo-700 font-semibold mt-0.5">{log.journal_number}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                              effectiveStatus === 'TERJURNAL' || effectiveStatus === 'TERVERIFIKASI'
                                ? 'bg-emerald-50 text-emerald-700'
                                : effectiveStatus === 'MENUNGGU_VERIFIKASI'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {effectiveStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {log.journal_number && onNavigate ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('accounting', {
                                    subTab: 'journals',
                                    search: log.journal_number,
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md hover:bg-indigo-100 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                View Jurnal
                              </button>
                            ) : log.entry_type === 'PEMBAYARAN_PELANGGAN' &&
                              log.ref_number &&
                              effectiveStatus !== 'DITOLAK' &&
                              onNavigate ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('manual-payments', {
                                    search: log.ref_number,
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-md hover:bg-amber-100 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                View Antrian
                              </button>
                            ) : null}
                            {onNavigate &&
                              effectiveStatus !== 'DIBATALKAN' &&
                              effectiveStatus !== 'DITOLAK' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const q = log.ref_number || log.description || '';
                                    if (log.entry_type === 'PENGELUARAN') {
                                      onNavigate('expenses', { subTab: 'expenses', search: q });
                                    } else if (log.entry_type === 'PEMASUKAN_UMUM') {
                                      onNavigate('expenses', { subTab: 'incomes', search: q });
                                    } else {
                                      onNavigate('manual-payments', { search: q });
                                    }
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-medium bg-sky-50 text-sky-800 border border-sky-200 rounded-md hover:bg-sky-100 inline-flex items-center gap-1"
                                  title="Buka transaksi ini untuk diedit"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Edit
                                </button>
                              )}
                            {!log.journal_number &&
                              !(
                                log.entry_type === 'PEMBAYARAN_PELANGGAN' &&
                                log.ref_number &&
                                effectiveStatus !== 'DITOLAK'
                              ) &&
                              (effectiveStatus === 'DIBATALKAN' || effectiveStatus === 'DITOLAK') && (
                                <span className="text-[11px] text-slate-400">-</span>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            total={filteredAiEntryLogs.length}
            page={aiLogPage}
            pageSize={aiLogPageSize}
            onPageChange={setAiLogPage}
            onPageSizeChange={setAiLogPageSize}
          />
        </div>
      )}

      {/* ==================== BOT TELEGRAM INPUT PEMASUKAN & PENGELUARAN ==================== */}
      {subTab === 'ai' && canManageAi && (
        <div className="bg-white border-2 border-sky-400 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-200 pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-sky-950 flex items-center gap-2">
                <Send className="w-4 h-4 text-sky-600" />
                Bot Telegram Pembukuan (Input Pemasukan &amp; Pengeluaran)
              </h3>
              <p className="text-xs text-sky-800/80 mt-0.5">
                Pantau seluruh aktivitas bot di bawah ini. Pengaturan token, whitelist ID &amp; topic disembunyikan agar tampilan tetap ringkas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`px-2.5 py-1 rounded-md font-medium ${
                  tgConfig?.pollingRunning
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tgConfig?.pollingRunning
                  ? `Bot Aktif${tgConfig?.botUsername ? ` (@${tgConfig.botUsername})` : ''}`
                  : 'Bot Nonaktif'}
              </span>
              {tgConfig?.incomeTopicId && (
                <span className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[11px]">
                  Pemasukan: #{tgConfig.incomeTopicId}
                </span>
              )}
              {tgConfig?.expenseTopicId && (
                <span className="px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-mono text-[11px]">
                  Pengeluaran: #{tgConfig.expenseTopicId}
                </span>
              )}
              <button
                type="button"
                onClick={handleRefreshTelegramLogs}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setShowTelegramSettings((v) => !v)}
                className={`px-3 py-1 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
                  showTelegramSettings
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                {showTelegramSettings ? 'Tutup Pengaturan Telegram' : 'Pengaturan Telegram'}
                {showTelegramSettings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {tgConfig?.lastPollError && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Peringatan Polling Telegram: {tgConfig.lastPollError}
            </div>
          )}

          {/* Collapsible Telegram Settings Form */}
          {showTelegramSettings && (
            <form
              onSubmit={handleSaveTelegramConfig}
              className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="text-xs font-semibold text-slate-800">Konfigurasi Bot Telegram &amp; Topic Grup</div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tgEnabled}
                    onChange={(e) => setTgEnabled(e.target.checked)}
                  />
                  <span>Aktifkan Bot Telegram (Long Polling Otomatis)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bot Token (@BotFather){' '}
                    {tgConfig?.hasToken ? (
                      <span className="font-mono text-emerald-700 font-normal">
                        ({tgConfig.maskedToken} · {tgConfig.tokenSource})
                      </span>
                    ) : null}
                  </label>
                  <input
                    type="password"
                    value={tgBotTokenInput}
                    onChange={(e) => setTgBotTokenInput(e.target.value)}
                    placeholder="123456789:ABCdef... (kosongkan jika tetap)"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chat ID / User ID Diizinkan (pisahkan koma)
                  </label>
                  <input
                    type="text"
                    value={tgAllowedIdsInput}
                    onChange={(e) => setTgAllowedIdsInput(e.target.value)}
                    placeholder="Contoh: 123456789, -100987654321"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Akun Pencatat Default (Audit &amp; Izin Bot)
                  </label>
                  <select
                    value={tgActorUserId}
                    onChange={(e) => setTgActorUserId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Otomatis (Superadmin Pertama Aktif)</option>
                    {tgActorUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} (@{u.username} · {u.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-emerald-800 mb-1">
                    Thread ID Topic Pemasukan (<code className="px-1 bg-emerald-50 rounded">bot_pemasukan</code>)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={tgIncomeTopicId}
                    onChange={(e) => setTgIncomeTopicId(e.target.value)}
                    placeholder="Otomatis via /set_pemasukan"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-rose-800 mb-1">
                    Thread ID Topic Pengeluaran (<code className="px-1 bg-rose-50 rounded">bot_pengeluaran</code>)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={tgExpenseTopicId}
                    onChange={(e) => setTgExpenseTopicId(e.target.value)}
                    placeholder="Otomatis via /set_pengeluaran"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={tgTopicStrict}
                    onChange={(e) => setTgTopicStrict(e.target.checked)}
                  />
                  <span>Abaikan pesan grup di luar 2 topic di atas (Mode Topic Ketat)</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-slate-500">
                  Kirim <code className="px-1 bg-white border border-slate-200 rounded">/start</code> /{' '}
                  <code className="px-1 bg-white border border-slate-200 rounded">/myid</code> untuk lihat ID, atau{' '}
                  <code className="px-1 bg-white border border-slate-200 rounded">/set_pemasukan</code> &amp;{' '}
                  <code className="px-1 bg-white border border-slate-200 rounded">/set_pengeluaran</code> di masing-masing topic.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={tgTesting}
                    onClick={handleTestTelegram}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    {tgTesting ? 'Menguji...' : 'Uji Koneksi Bot'}
                  </button>
                  <button
                    type="submit"
                    disabled={tgSaving}
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {tgSaving ? 'Menyimpan...' : 'Simpan Pengaturan Telegram'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {tgPendingChats.length > 0 && (
            <div className="border border-amber-200 bg-amber-50/70 rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                Chat ID Terbaru yang Mencoba Menghubungi Bot (Belum Diizinkan)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {tgPendingChats.map((c) => (
                  <div
                    key={c.chat_id}
                    className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-900">{c.chat_id}</span>{' '}
                      {c.telegram_username && (
                        <span className="text-slate-600">(@{c.telegram_username})</span>
                      )}
                      <span className="text-[11px] text-slate-400 ml-2">
                        {formatDateTimeID(c.last_seen)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAllowTelegramChat(String(c.chat_id))}
                      className="px-2.5 py-1 text-[11px] font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap shrink-0"
                    >
                      + Izinkan
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Full-width Expanded Log Aktivitas Bot Telegram */}
          <div>
            <div className="text-xs font-semibold text-slate-800 mb-2">
              Log Aktivitas Bot Telegram ({tgLogs.length})
            </div>
            <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Waktu</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[160px]">Chat / User</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[130px]">Topic</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Aksi</th>
                    <th className="py-2.5 px-3 font-semibold min-w-[320px]">Pesan &amp; Detail</th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Jurnal / View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tgLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Belum ada aktivitas pesan bot Telegram.
                      </td>
                    </tr>
                  ) : (
                    tgLogs.map((log) => {
                      const manMatch = String(log.detail || '').match(/\bMAN-\d{6,}-\d+\b/i);
                      return (
                        <tr key={log.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-3 tabular-nums text-slate-500 whitespace-nowrap align-top">
                            {formatDateTimeID(log.created_at)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap align-top">
                            <div className="font-mono text-slate-800">{log.chat_id}</div>
                            {log.telegram_username && (
                              <div className="text-[11px] text-slate-500">@{log.telegram_username}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap align-top">
                            {log.topic_label ? (
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-medium font-mono ${
                                  log.topic_label === 'bot_pemasukan'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : log.topic_label === 'bot_pengeluaran'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {log.topic_label}
                              </span>
                            ) : log.topic_thread_id ? (
                              <span className="font-mono text-[11px] text-slate-500">
                                #{log.topic_thread_id}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap align-top">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                log.status === 'OK'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : log.status === 'BLOCKED'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {log.action_taken}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 align-top">
                            <div className="whitespace-normal break-words leading-relaxed font-medium text-slate-800">
                              {log.message_text || '-'}
                            </div>
                            {log.detail && (
                              <div className="text-[11px] text-slate-500 whitespace-normal break-words mt-0.5">
                                {log.detail}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap align-top">
                            {log.journal_number && onNavigate ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('accounting', {
                                    subTab: 'journals',
                                    search: log.journal_number,
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md hover:bg-indigo-100 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                View Jurnal
                              </button>
                            ) : manMatch && onNavigate ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('manual-payments', {
                                    search: manMatch[0],
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-md hover:bg-amber-100 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                View Antrian
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 2: PENGGUNA & HAK AKSES ==================== */}
      {subTab === 'users' && canManageUsers && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama, username, email..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <select
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Role</option>
                <option value="SUPERADMIN">SUPERADMIN</option>
                <option value="OWNER">OWNER</option>
                <option value="ADMIN_KEUANGAN">ADMIN KEUANGAN</option>
                <option value="KASIR">KASIR</option>
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Menampilkan <strong className="text-slate-800">{filteredUsers.length}</strong> dari {users.length} akun
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600">
            Hanya akun dengan level <strong className="text-slate-800">di bawah role Anda</strong> yang dapat diedit, dinonaktifkan, dan diubah hak aksesnya. Akun Superadmin (bagi role di bawahnya) dan akun yang berada di 1 level yang sama terkunci otomatis.
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-4 font-medium">Pengguna</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Izin Aktif</th>
                  <th className="py-2.5 px-4 font-medium">Login Terakhir</th>
                  <th className="py-2.5 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const enabledCount = Object.values(u.permissions || {}).filter(Boolean).length;
                  const totalPermCount = Object.keys(u.permissions || {}).length;
                  const canManageTarget = canManageTargetUser(userRole, u, currentUserId);
                  const lockLabel =
                    u.id === currentUserId
                      ? 'Akun Anda (Edit via Profil)'
                      : u.role === 'SUPERADMIN' && userRole !== 'SUPERADMIN'
                        ? 'Superadmin (Terkunci)'
                        : getRoleLevel(u.role) > getRoleLevel(userRole)
                          ? 'Level Lebih Tinggi (Terkunci)'
                          : '1 Level (Terkunci)';
                  return (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {u.full_name}{' '}
                          <span className="font-mono text-[11px] font-normal text-slate-500">@{u.username}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-medium text-[11px]">
                          {u.role.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {u.role === 'SUPERADMIN' ? 'Akses Penuh' : `${enabledCount} / ${totalPermCount} izin`}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-slate-500">
                        {formatDateTimeID(u.last_login_at)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManageTarget ? (
                          <div className="inline-flex items-center justify-end">
                            <RowActionsMenu
                              triggerLabel="Kelola"
                              triggerTitle={`Kelola akun ${u.full_name}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Edit Profil / Sandi',
                                  icon: <Edit3 className="w-3.5 h-3.5" />,
                                  onClick: () => {
                                    setEditingUser(u);
                                    setEditUserForm({
                                      full_name: u.full_name,
                                      email: u.email,
                                      role: u.role,
                                      password: '',
                                    });
                                  },
                                },
                                {
                                  key: 'perms',
                                  label: 'Atur Hak Akses',
                                  icon: <Shield className="w-3.5 h-3.5" />,
                                  tone: 'primary',
                                  onClick: () => {
                                    setPermModalUser(u);
                                    setPermDraft({ ...(u.permissions || {}) });
                                  },
                                },
                                {
                                  key: 'toggle',
                                  label: u.is_active ? 'Nonaktifkan Akun' : 'Aktifkan Akun',
                                  icon: u.is_active ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />,
                                  tone: u.is_active ? 'danger' : 'success',
                                  onClick: () =>
                                    u.is_active ? setConfirmDeactivateUser(u) : handleToggleUserActive(u),
                                },
                              ]}
                            />
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">{lockLabel}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 3: AUDIT TRAIL & BACKUP ==================== */}
      {subTab === 'audit' && (
        <div className="space-y-5">
          {auditTab === 'logs' && canViewAudit && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Log Aktivitas Audit ({filteredAudit.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      exportToExcel(
                        filteredAudit.map((a) => ({
                          Waktu: formatDateTimeID(a.created_at),
                          Pengguna: a.username,
                          Aksi: a.action,
                          Entitas: a.entity_type,
                          ID: a.entity_id || '',
                          Ringkasan: a.summary,
                          IP: a.ip_address || '',
                        })),
                        `audit-trail-${getJakartaTodayYmd()}.xlsx`,
                        'AuditTrail',
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    Export Excel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportToCsv(
                        filteredAudit.map((a) => ({
                          Waktu: formatDateTimeID(a.created_at),
                          Pengguna: a.username,
                          Aksi: a.action,
                          Entitas: a.entity_type,
                          ID: a.entity_id || '',
                          Ringkasan: a.summary,
                          IP: a.ip_address || '',
                        })),
                        `audit-trail-${getJakartaTodayYmd()}.csv`,
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </div>

              {/* Filter bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="relative lg:col-span-2">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => {
                      setAuditSearch(e.target.value);
                      setAuditPage(1);
                    }}
                    placeholder="Cari ringkasan, pengguna, aksi..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                </div>
                <select
                  value={auditUserFilter}
                  onChange={(e) => {
                    setAuditUserFilter(e.target.value);
                    setAuditPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Pengguna</option>
                  {auditFilterOptions.users.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <select
                  value={auditActionFilter}
                  onChange={(e) => {
                    setAuditActionFilter(e.target.value);
                    setAuditPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Aksi</option>
                  {auditFilterOptions.actions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={auditStartDate}
                  onChange={(e) => {
                    setAuditStartDate(e.target.value);
                    setAuditPage(1);
                  }}
                  title="Dari tanggal"
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={auditEndDate}
                    onChange={(e) => {
                      setAuditEndDate(e.target.value);
                      setAuditPage(1);
                    }}
                    title="Sampai tanggal"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                  {(auditSearch || auditUserFilter !== 'ALL' || auditActionFilter !== 'ALL' || auditEntityFilter !== 'ALL' || auditStartDate || auditEndDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuditSearch('');
                        setAuditUserFilter('ALL');
                        setAuditActionFilter('ALL');
                        setAuditEntityFilter('ALL');
                        setAuditStartDate('');
                        setAuditEndDate('');
                        setAuditPage(1);
                      }}
                      title="Reset Filter"
                      className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-600 hover:text-slate-900 shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Waktu</th>
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Pengguna</th>
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Aksi</th>
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Entitas</th>
                      <th className="py-2.5 px-4 font-medium">Ringkasan Aktivitas</th>
                      <th className="py-2.5 px-4 text-right font-medium whitespace-nowrap">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedAudit.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          Tidak ada aktivitas audit yang cocok.
                        </td>
                      </tr>
                    ) : (
                      pagedAudit.map((a) => {
                        const hasExtra = Boolean(a.before_json || a.after_json || a.ip_address);
                        return (
                          <tr key={a.id}>
                            <td className="py-2.5 px-4 tabular-nums text-slate-500 whitespace-nowrap">
                              {formatDateTimeID(a.created_at)}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{a.username}</td>
                            <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">{a.action}</td>
                            <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                              {a.entity_type} {a.entity_id ? `#${a.entity_id}` : ''}
                            </td>
                            <td className="py-2.5 px-4 text-slate-700">{a.summary}</td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setAuditDetailItem(a)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                                  hasExtra
                                    ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                                    : 'border-slate-100 text-slate-400 hover:text-slate-600'
                                }`}
                              >
                                <Eye className="w-3 h-3" />
                                Lihat
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                total={filteredAudit.length}
                page={auditPage}
                pageSize={auditPageSize}
                onPageChange={setAuditPage}
                onPageSizeChange={setAuditPageSize}
              />
            </div>
          )}

          {auditTab === 'backups' && canManageBackups && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Backup & Pemulihan (Restore) Database Relasional
                  </h3>
                  <p className="text-xs text-slate-500">
                    Backup otomatis berjalan setiap 24 jam · Total tersimpan: {backups.length} snapshot ({totalBackupKb.toLocaleString('id-ID')} KB)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload & Restore File .db
                    <input type="file" accept=".db,.sqlite,.sqlite3" onChange={handleUploadBackupForRestore} className="hidden" />
                  </label>
                  <button
                    type="button"
                    onClick={handleCreateBackup}
                    className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <DatabaseBackup className="w-3.5 h-3.5" />
                    Buat Backup Sekarang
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
                        <td colSpan={6} className="py-6 text-center text-slate-400">
                          Belum ada snapshot backup tersimpan.
                        </td>
                      </tr>
                    ) : (
                      pagedBackups.map((b) => (
                        <tr key={b.id}>
                          <td className="py-2.5 px-4 font-mono">{b.filename}</td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                b.backup_type === 'AUTO' ? 'bg-slate-100 text-slate-700' : 'bg-sky-50 text-sky-800'
                              }`}
                            >
                              {b.backup_type}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{b.created_by_name || 'Sistem Otomatis'}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {Math.round(b.size_bytes / 1024)} KB
                          </td>
                          <td className="py-2.5 px-4 tabular-nums">{formatDateTimeID(b.created_at)}</td>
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
                                  setRestoreTarget({ filename: b.filename, label: `Snapshot "${b.filename}"` })
                                }
                                className="text-amber-700 hover:underline inline-flex items-center gap-1 font-medium"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteBackupTarget(b.filename)}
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
          )}
        </div>
      )}

      {/* ==================== SUBTAB 4: PENGUJIAN WAJIB (KHUSUS SUPERADMIN) ==================== */}
      {subTab === 'qa' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {!isSuper ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Akses fitur pengujian sistem terbatas hanya untuk akun Superadmin.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Suite Pengujian Terisolasi ({qaResult?.total || 20} Kriteria Akuntansi & Kontrol)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Menguji logika Tripay, deduplikasi, pembayaran sebagian/berlebih, double-entry, hutang vendor (2101), aset tetap, neraca, laba rugi, arus kas, kunci periode & audit trail tanpa menyentuh database produksi.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {qaResult && (
                    <button
                      type="button"
                      onClick={() =>
                        exportToExcel(
                          (qaResult.results || []).map((r: any) => ({
                            No: r.id,
                            'Kriteria Uji': r.name,
                            Status: r.passed ? 'LULUS' : 'GAGAL',
                            'Detail Hasil': r.detail,
                          })),
                          `hasil-pengujian-sistem-${getJakartaTodayYmd()}.xlsx`,
                          'HasilUjiSistem',
                        )
                      }
                      className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                      Export Hasil
                    </button>
                  )}
                  <button
                    onClick={handleRunQa}
                    disabled={qaLoading}
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {qaLoading ? 'Menjalankan Pengujian...' : 'Jalankan Pengujian Wajib'}
                  </button>
                </div>
              </div>

              {qaResult && (
                <div className="space-y-3">
                  <div
                    className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                      qaResult.allPassed
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    <span className="font-semibold">
                      Hasil Pengujian: {qaResult.passedCount} / {qaResult.total} Lulus
                    </span>
                    {qaResult.ranAt && (
                      <span className="text-[11px] font-mono">
                        Terakhir dijalankan: {formatDateTimeID(qaResult.ranAt)}
                        {qaResult.ranBy ? ` oleh @${qaResult.ranBy}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(qaResult.results || []).map((r: any) => (
                      <div key={r.id} className="p-3 flex items-start gap-3 text-xs">
                        {r.passed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-medium text-slate-900">
                            {r.id}. {r.name}
                          </div>
                          <div className="text-slate-600 mt-0.5">{r.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== MODAL PENGATURAN PROVIDER AI ==================== */}
      {showAiConfigModal && canManageAi && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Pengaturan Provider AI (Read-Only)</h3>
              <button type="button" onClick={() => setShowAiConfigModal(false)} className="text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAiConfig} className="space-y-3">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />
                Aktifkan Modul Analisis AI
              </label>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Provider AI</label>
                <select
                  value={aiProvider}
                  onChange={(e) => {
                    const p = e.target.value as 'GEMINI' | 'OPENAI';
                    setAiProvider(p);
                    setAiModel(p === 'GEMINI' ? 'gemini-4-hydrogen' : 'gpt-4o-mini');
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="GEMINI">Google Gemini (Server Environment)</option>
                  <option value="OPENAI">OpenAI (API Key Kustom)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Model</label>
                <select
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {aiProvider === 'GEMINI' ? (
                    <>
                      <option value="gemini-4-hydrogen">gemini-4-hydrogen (Cepat)</option>
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Stabil &amp; Ringan)</option>
                      <option value="gemini-4-neon">gemini-4-neon (Analisis Mendalam)</option>
                    </>
                  ) : (
                    <>
                      <option value="gpt-4o-mini">gpt-4o-mini</option>
                      <option value="gpt-4o">gpt-4o</option>
                    </>
                  )}
                </select>
              </div>
              {aiProvider === 'GEMINI' ? (
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 space-y-1">
                  <div>
                    Gemini API dikonfigurasi aman melalui environment server (
                    <strong>{aiConfig?.geminiConfigured ? 'Aktif' : 'Belum diset'}</strong>).
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Di VPS, tambahkan <code className="px-1 bg-white border border-slate-200 rounded">GEMINI_API_KEY=...</code> pada file{' '}
                    <code className="px-1 bg-white border border-slate-200 rounded">.env</code> server lalu restart service.
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    OpenAI API Key {aiConfig?.hasOpenaiKey ? `(${aiConfig.maskedOpenaiKey})` : ''}
                  </label>
                  <input
                    type="password"
                    value={openaiKeyInput}
                    onChange={(e) => setOpenaiKeyInput(e.target.value)}
                    placeholder="sk-... (kosongkan jika tidak diubah)"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                  <p className="text-[11px] text-slate-500">
                    Khusus API Key OpenAI yang diawali <code className="px-1 bg-slate-100 rounded">sk-</code> (bukan key Gemini <code className="px-1 bg-slate-100 rounded">AIza...</code> / <code className="px-1 bg-slate-100 rounded">AQ...</code>).
                  </p>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Batas Token per Analisis</label>
                <input
                  type="number"
                  min={500}
                  max={8000}
                  value={aiMaxTokens}
                  onChange={(e) => setAiMaxTokens(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAiConfigModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg">
                  Simpan Pengaturan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL TAMBAH PENGGUNA ==================== */}
      {showUserModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Tambah Pengguna Baru</h3>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={userForm.full_name}
                  onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={userForm.username}
                    onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={userForm.email}
                    onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={userForm.role}
                    onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {subordinateRoleOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi (min. 8)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={userForm.password}
                    onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowUserModal(false)} className="px-4 py-2 text-xs border border-slate-200 rounded-lg">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Simpan Pengguna
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT PROFIL / ROLE / RESET SANDI ==================== */}
      {editingUser && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Edit Pengguna @{editingUser.username}</h3>
            <form onSubmit={handleSaveEditUser} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={editUserForm.full_name}
                  onChange={(e) => setEditUserForm({ ...editUserForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={editUserForm.email}
                  onChange={(e) => setEditUserForm({ ...editUserForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={editUserForm.role}
                  onChange={(e) => setEditUserForm({ ...editUserForm, role: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {subordinateRoleOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reset Kata Sandi Baru (opsional, min. 8 karakter)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={editUserForm.password}
                  onChange={(e) => setEditUserForm({ ...editUserForm, password: e.target.value })}
                  placeholder="Kosongkan jika tidak mengubah kata sandi"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 text-xs border border-slate-200 rounded-lg">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL ATUR HAK AKSES PENGGUNA ==================== */}
      {permModalUser && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Atur Hak Akses: {permModalUser.full_name} (@{permModalUser.username})
                </h3>
                <p className="text-xs text-slate-500">Role dasar: {permModalUser.role.replace('_', ' ')}</p>
              </div>
              <button
                type="button"
                onClick={() => setPermDraft({ ...(roleDefaults[permModalUser.role] || {}) })}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset ke Default Role
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {permissionGroups.map(([groupName, items]) => (
                <div key={groupName} className="border border-slate-200 rounded-lg p-3.5 space-y-2 bg-slate-50/50">
                  <div className="text-xs font-semibold text-slate-900 pb-1 border-b border-slate-200/80">
                    {groupName}
                  </div>
                  {items.map((item) => (
                    <label key={item.key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(permDraft[item.key])}
                        onChange={(e) => setPermDraft({ ...permDraft, [item.key]: e.target.checked })}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setPermModalUser(null)} className="px-4 py-2 text-xs border border-slate-200 rounded-lg">
                Batal
              </button>
              <button
                type="button"
                onClick={handleSavePermissions}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg"
              >
                Simpan Hak Akses
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL GANTI SANDI SENDIRI ==================== */}
      {showOwnPwModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Ganti Kata Sandi Saya</h3>
            <form onSubmit={handleChangeOwnPassword} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi Saat Ini</label>
                <input
                  type="password"
                  required
                  value={ownPwForm.currentPassword}
                  onChange={(e) => setOwnPwForm({ ...ownPwForm, currentPassword: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi Baru (min. 8)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={ownPwForm.newPassword}
                  onChange={(e) => setOwnPwForm({ ...ownPwForm, newPassword: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Konfirmasi Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={ownPwForm.confirmPassword}
                  onChange={(e) => setOwnPwForm({ ...ownPwForm, confirmPassword: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowOwnPwModal(false)} className="px-4 py-2 text-xs border border-slate-200 rounded-lg">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Perbarui Sandi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI NONAKTIFKAN USER ==================== */}
      {confirmDeactivateUser && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Nonaktifkan Akun Pengguna?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pengguna <strong>{confirmDeactivateUser.full_name} (@{confirmDeactivateUser.username})</strong> tidak akan bisa masuk ke sistem sampai diaktifkan kembali.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeactivateUser(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleToggleUserActive(confirmDeactivateUser)}
                className="px-4 py-2 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700"
              >
                Ya, Nonaktifkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL DETAIL AUDIT LOG ==================== */}
      {auditDetailItem && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Detail Aktivitas Audit #{auditDetailItem.id}</h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {auditDetailItem.action} · {auditDetailItem.entity_type} {auditDetailItem.entity_id ? `#${auditDetailItem.entity_id}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setAuditDetailItem(null)} className="text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div>
                <span className="text-slate-500 block">Pengguna</span>
                <strong className="text-slate-900">{auditDetailItem.username}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Waktu</span>
                <strong className="text-slate-900 tabular-nums">{formatDateTimeID(auditDetailItem.created_at)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Alamat IP</span>
                <span className="font-mono text-slate-800">{auditDetailItem.ip_address || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Ringkasan</span>
                <span className="text-slate-800">{auditDetailItem.summary}</span>
              </div>
            </div>
            {auditDetailItem.before_json && (
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1">Data Sebelum Perubahan</div>
                <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] font-mono overflow-x-auto max-h-40">
                  {auditDetailItem.before_json}
                </pre>
              </div>
            )}
            {auditDetailItem.after_json && (
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1">Data Sesudah Perubahan</div>
                <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] font-mono overflow-x-auto max-h-40">
                  {auditDetailItem.after_json}
                </pre>
              </div>
            )}
            {!auditDetailItem.before_json && !auditDetailItem.after_json && (
              <div className="text-xs text-slate-500 italic">Tidak ada lampiran JSON sebelum/sesudah untuk aksi ini.</div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI RESTORE BACKUP ==================== */}
      {restoreTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-semibold text-slate-900">Konfirmasi Pemulihan (Restore) Database</h3>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Anda akan memulihkan seluruh database dari <strong>{restoreTarget.label}</strong>. Sistem akan otomatis membuat backup keamanan kondisi saat ini sebelum menimpa data aktif.
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={handleConfirmRestore}
                className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
              >
                {restoring ? 'Memulihkan...' : 'Ya, Pulihkan Database'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL KONFIRMASI HAPUS BACKUP ==================== */}
      {deleteBackupTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Hapus Snapshot Backup?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              File <span className="font-mono font-semibold text-slate-900">{deleteBackupTarget}</span> akan dihapus permanen dari penyimpanan server.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteBackupTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBackup}
                className="px-4 py-2 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
      <AiTransactionInputModal
        open={showAiEntryModal}
        onClose={() => setShowAiEntryModal(false)}
        onSuccess={(summaryText) => {
          setFeedback({ type: 'ok', text: summaryText });
          loadData();
        }}
      />
    </div>
  );
}
