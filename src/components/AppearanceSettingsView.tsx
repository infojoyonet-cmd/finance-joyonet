import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Clock,
  DatabaseBackup,
  FileJson,
  ImagePlus,
  LayoutGrid,
  ListChecks,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Type,
} from 'lucide-react';
import { AppearanceConfig, DEFAULT_APPEARANCE_CONFIG, apiFetch, getJakartaTodayYmd } from '../lib/api.ts';
import {
  FONT_FAMILY_OPTIONS,
  TABLE_THEME_PRESETS,
  TAILWIND_THEME_PACKS,
  TailwindThemePack,
  buildCustomGradientCss,
  getContrastTextHex,
  isLightGradient,
  mergeAppearanceConfig,
  normalizeHex,
  resolveFontSizePx,
} from '../lib/theme.ts';
import BackupAutomationPanel from './BackupAutomationPanel.tsx';

interface AppearanceSettingsViewProps {
  appearance: AppearanceConfig;
  onUpdated: (cfg: AppearanceConfig) => void;
  canManageBackups?: boolean;
  onOpenBackupCenter?: () => void;
}

type EditorTab = 'theme' | 'identity' | 'dashboard' | 'features' | 'backup';

const SIDEBAR_SWATCHES: Array<{ value: AppearanceConfig['sidebar_theme']; label: string; color: string }> = [
  { value: 'slate', label: 'Slate 900', color: '#0f172a' },
  { value: 'navy', label: 'Indigo 950', color: '#1e1b4b' },
  { value: 'emerald', label: 'Emerald 950', color: '#022c22' },
  { value: 'light', label: 'Putih Bersih', color: '#ffffff' },
];

const ACCENT_SWATCHES: Array<{ value: AppearanceConfig['accent_color']; label: string; color: string }> = [
  { value: 'blue', label: 'Blue 600', color: '#2563eb' },
  { value: 'emerald', label: 'Emerald 600', color: '#059669' },
  { value: 'indigo', label: 'Indigo 600', color: '#4f46e5' },
  { value: 'teal', label: 'Teal 600', color: '#0d9488' },
  { value: 'rose', label: 'Rose 600', color: '#e11d48' },
];

const HEADER_SWATCHES: Array<{ value: AppearanceConfig['header_theme']; label: string; color: string }> = [
  { value: 'sky', label: 'Sky 50', color: '#f0f9ff' },
  { value: 'indigo', label: 'Indigo 50', color: '#eef2ff' },
  { value: 'emerald', label: 'Emerald 50', color: '#ecfdf5' },
  { value: 'teal', label: 'Teal 50', color: '#f0fdfa' },
  { value: 'amber', label: 'Amber 50', color: '#fffbeb' },
  { value: 'rose', label: 'Rose 50', color: '#fff1f2' },
  { value: 'slate', label: 'Slate 100', color: '#f1f5f9' },
  { value: 'white', label: 'White', color: '#ffffff' },
];

const MAIN_BG_SWATCHES: Array<{ value: AppearanceConfig['main_bg_theme']; label: string; color: string }> = [
  { value: 'slate', label: 'Slate Soft', color: '#f2f4f7' },
  { value: 'warm', label: 'Stone Hangat', color: '#f6f4ef' },
  { value: 'cool', label: 'Sky Sejuk', color: '#eef3f8' },
  { value: 'white', label: 'White', color: '#ffffff' },
];

const BORDER_COLOR_PRESETS: Array<{ label: string; value: string; color: string }> = [
  { label: 'Slate 200', value: '#e2e8f0', color: '#e2e8f0' },
  { label: 'Slate 300', value: '#cbd5e1', color: '#cbd5e1' },
  { label: 'Sky 200', value: '#bae6fd', color: '#bae6fd' },
  { label: 'Indigo 200', value: '#c7d2fe', color: '#c7d2fe' },
  { label: 'Emerald 200', value: '#a7f3d0', color: '#a7f3d0' },
  { label: 'Amber 200', value: '#fde68a', color: '#fde68a' },
];

const GRADIENT_PRESETS: Array<{
  name: string;
  angle: number;
  use_via: boolean;
  from: string;
  via: string;
  to: string;
}> = [
  { name: 'Langit', angle: 135, use_via: true, from: '#eff6ff', via: '#f8fafc', to: '#ecfdf5' },
  { name: 'Indigo', angle: 135, use_via: true, from: '#e0f2fe', via: '#eef2ff', to: '#f8fafc' },
  { name: 'Hangat', angle: 135, use_via: false, from: '#fefce8', via: '#fafaf9', to: '#fff7ed' },
  { name: 'Navy', angle: 135, use_via: true, from: '#0f172a', via: '#1e293b', to: '#1e1b4b' },
  { name: 'Zamrud', angle: 150, use_via: false, from: '#064e3b', via: '#0f766e', to: '#0f172a' },
];

function CompactColorPicker({
  value,
  fallback,
  onChange,
  label,
}: {
  value: string;
  fallback: string;
  onChange: (hex: string) => void;
  label: string;
}) {
  const safeHex = normalizeHex(value, fallback);
  const [draft, setDraft] = useState(safeHex.toUpperCase());

  useEffect(() => {
    setDraft(safeHex.toUpperCase());
  }, [safeHex]);

  return (
    <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-1">
      <input
        type="color"
        aria-label={label}
        title={label}
        value={safeHex}
        onChange={(e) => {
          const next = normalizeHex(e.target.value, fallback);
          setDraft(next.toUpperCase());
          onChange(next);
        }}
        className="w-5 h-5 p-0 border-0 rounded bg-transparent cursor-pointer shrink-0"
      />
      <input
        type="text"
        value={draft}
        maxLength={7}
        aria-label={`Kode hex ${label}`}
        onChange={(e) => {
          const raw = e.target.value.trim();
          setDraft(raw.toUpperCase());
          if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
            onChange(raw.toLowerCase());
          }
        }}
        onBlur={() => setDraft(safeHex.toUpperCase())}
        className="w-[66px] bg-transparent text-[11px] font-mono text-slate-700 focus:outline-none"
      />
    </div>
  );
}

const DASHBOARD_SECTION_LABELS: Array<{ key: keyof AppearanceConfig['dashboard_sections']; label: string; desc: string }> = [
  { key: 'kpi_cards', label: '4 Kartu KPI Utama', desc: 'Pelanggan, Tagihan Bulan Ini, Arus Masuk/Keluar, Laba/Rugi & Kas' },
  { key: 'cash_breakdown', label: 'Strip Rincian Status & Kas/Bank', desc: 'Pelanggan aktif/isolir/berhenti, rasio lunas, saldo per akun kas' },
  { key: 'chart_daily_revenue', label: 'Grafik Pendapatan Harian', desc: 'Grafik area arus penerimaan bersih 30 hari terakhir' },
  { key: 'chart_monthly_pnl', label: 'Grafik Laba/Rugi Bulanan', desc: 'Perbandingan batang Pendapatan, Pengeluaran, dan Laba/Rugi' },
  { key: 'chart_payment_methods', label: 'Grafik Metode Pembayaran', desc: 'Breakdown nominal bersih per kanal Tripay & Manual' },
  { key: 'chart_ar_aging', label: 'Grafik Pelunasan & Umur Piutang', desc: 'Diagram lingkaran rasio pelunasan & batang umur piutang aktif' },
  { key: 'chart_customer_growth', label: 'Grafik Pertumbuhan Pelanggan', desc: 'Kurva pelanggan baru per bulan berdasarkan tanggal berlangganan' },
  { key: 'table_alerts', label: 'Panel Peringatan Selisih', desc: 'Transaksi Tripay yang butuh verifikasi atau selisih biaya' },
  { key: 'table_latest_payments', label: 'Tabel Pembayaran Terbaru', desc: 'Ringkasan gabungan pembayaran Tripay & Manual terbaru' },
  { key: 'table_unpaid_invoices', label: 'Tabel Tagihan Belum Lunas', desc: 'Daftar piutang jatuh tempo terdekat' },
  { key: 'table_latest_expenses', label: 'Tabel Pengeluaran Terbaru', desc: 'Catatan biaya operasional dan pembelian aset terbaru' },
  { key: 'table_latest_tripay', label: 'Tabel Transaksi Tripay Terbaru', desc: 'Monitoring status Tripay dan status rekonsiliasi terkini' },
];

const EDITABLE_FEATURE_MENUS: Array<{ key: string; defaultLabel: string; group: string }> = [
  { key: 'dashboard', defaultLabel: 'Dashboard', group: 'Utama' },
  { key: 'customers', defaultLabel: 'Pelanggan & Kelompok', group: 'Utama' },
  { key: 'invoices', defaultLabel: 'Tagihan BayarInternet', group: 'Utama' },
  { key: 'transactions', defaultLabel: 'Transaksi', group: 'Utama' },
  { key: 'tripay', defaultLabel: 'Integrasi & Settlement', group: 'Pembayaran & Tripay' },
  { key: 'reconciliation', defaultLabel: 'Rekonsiliasi Tripay', group: 'Pembayaran & Tripay' },
  { key: 'manual-payments', defaultLabel: 'Verifikasi Manual', group: 'Pembayaran & Tripay' },
  { key: 'expenses', defaultLabel: 'Pengeluaran & Aset', group: 'Akuntansi & Biaya' },
  { key: 'accounting', defaultLabel: 'COA & Jurnal Umum', group: 'Akuntansi & Biaya' },
  { key: 'reports', defaultLabel: 'Laporan Keuangan', group: 'Akuntansi & Biaya' },
  { key: 'ai', defaultLabel: 'Analisis AI', group: 'Analisis & Tata Kelola' },
  { key: 'users', defaultLabel: 'Pengguna & Hak Akses', group: 'Analisis & Tata Kelola' },
  { key: 'audit', defaultLabel: 'Audit Trail & Backup', group: 'Analisis & Tata Kelola' },
  { key: 'backups', defaultLabel: 'Backup & Otomatisasi', group: 'Analisis & Tata Kelola' },
  { key: 'qa', defaultLabel: 'Pengujian Sistem', group: 'Analisis & Tata Kelola' },
];

const LOCKED_VISIBILITY_KEYS = new Set(['dashboard', 'users', 'appearance']);

export default function AppearanceSettingsView({
  appearance,
  onUpdated,
  canManageBackups = false,
  onOpenBackupCenter,
}: AppearanceSettingsViewProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('theme');
  const [form, setForm] = useState<AppearanceConfig>(() => mergeAppearanceConfig(appearance));
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setForm(mergeAppearanceConfig(appearance));
  }, [appearance]);

  const submitAppearance = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok?: boolean; config?: AppearanceConfig } & Partial<AppearanceConfig>>('/api/branding', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const updated = mergeAppearanceConfig((res.config || res) as AppearanceConfig);
      setForm(updated);
      onUpdated(updated);
      setNotice({ type: 'success', text: 'Pengaturan tampilan, tema Tailwind, font, garis tepi & menu berhasil disimpan.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Gagal menyimpan pengaturan tampilan.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAppearance();
  };

  const handleReset = async () => {
    setResetting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok?: boolean; config?: AppearanceConfig } & Partial<AppearanceConfig>>('/api/branding/reset', {
        method: 'POST',
      });
      const resetCfg = mergeAppearanceConfig((res.config || DEFAULT_APPEARANCE_CONFIG) as AppearanceConfig);
      setForm(resetCfg);
      onUpdated(resetCfg);
      setConfirmReset(false);
      setNotice({ type: 'success', text: 'Tampilan & konfigurasi seluruh fitur berhasil dikembalikan ke bawaan awal.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Gagal mereset pengaturan tampilan.' });
    } finally {
      setResetting(false);
    }
  };

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setNotice({ type: 'error', text: 'Format logo harus PNG, JPG, atau WebP.' });
      e.target.value = '';
      return;
    }
    if (file.size > 500 * 1024) {
      setNotice({ type: 'error', text: 'Ukuran file logo maksimal 500 KB.' });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, company_logo_data_url: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleSection = (key: keyof AppearanceConfig['dashboard_sections']) => {
    setForm((prev) => ({
      ...prev,
      dashboard_sections: {
        ...prev.dashboard_sections,
        [key]: !prev.dashboard_sections[key],
      },
    }));
  };

  const applyDashboardPreset = (preset: 'all' | 'compact') => {
    if (preset === 'all') {
      setForm((prev) => ({
        ...prev,
        dashboard_sections: { ...DEFAULT_APPEARANCE_CONFIG.dashboard_sections },
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        dashboard_sections: {
          kpi_cards: true,
          cash_breakdown: true,
          chart_daily_revenue: true,
          chart_monthly_pnl: true,
          chart_payment_methods: false,
          chart_ar_aging: false,
          chart_customer_growth: false,
          table_alerts: true,
          table_latest_payments: true,
          table_unpaid_invoices: false,
          table_latest_expenses: false,
          table_latest_tripay: false,
        },
      }));
    }
  };

  const customColors = form.custom_colors || DEFAULT_APPEARANCE_CONFIG.custom_colors!;
  const customGradient = form.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient!;
  const gradientCss = customGradient.enabled ? buildCustomGradientCss(customGradient) : '';

  const updateCustomColor = (key: keyof NonNullable<AppearanceConfig['custom_colors']>, hex: string) => {
    setForm((prev) => ({
      ...prev,
      custom_colors: {
        ...(prev.custom_colors || DEFAULT_APPEARANCE_CONFIG.custom_colors!),
        [key]: hex,
      },
      ...(key === 'sidebar_bg' ? { sidebar_theme: 'custom' } : {}),
      ...(key === 'header_bg' ? { header_theme: 'custom' } : {}),
      ...(key === 'accent_color' ? { accent_color: 'custom' } : {}),
      ...(key === 'main_bg' ? { main_bg_theme: 'custom' } : {}),
      ...(key === 'card_bg' ? { card_surface_style: 'custom' } : {}),
    }));
  };

  const updateGradient = (patch: Partial<NonNullable<AppearanceConfig['custom_gradient']>>) => {
    setForm((prev) => ({
      ...prev,
      custom_gradient: {
        ...(prev.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient!),
        ...patch,
      },
    }));
  };

  const toggleGradientTarget = (target: keyof NonNullable<AppearanceConfig['custom_gradient']>['targets']) => {
    setForm((prev) => {
      const cur = prev.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient!;
      return {
        ...prev,
        custom_gradient: {
          ...cur,
          targets: {
            ...cur.targets,
            [target]: !cur.targets[target],
          },
        },
      };
    });
  };

  const applyTailwindPack = (pack: TailwindThemePack) => {
    setForm((prev) => ({
      ...prev,
      ...pack.patch,
      custom_colors: {
        ...(prev.custom_colors || DEFAULT_APPEARANCE_CONFIG.custom_colors!),
        ...(pack.patch.custom_colors || {}),
      },
      custom_gradient: pack.patch.custom_gradient
        ? {
            ...(prev.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient!),
            ...pack.patch.custom_gradient,
          }
        : prev.custom_gradient,
    }));
  };

  const fontSizePx = resolveFontSizePx(form);
  const currentFontOpt =
    FONT_FAMILY_OPTIONS.find((f) => f.value === (form.font_family || 'dm-sans')) || FONT_FAMILY_OPTIONS[0];

  const resolvedSidebarHex =
    SIDEBAR_SWATCHES.find((s) => s.value === form.sidebar_theme)?.color || customColors.sidebar_bg;
  const resolvedHeaderHex =
    HEADER_SWATCHES.find((h) => h.value === (form.header_theme || 'sky'))?.color || customColors.header_bg;
  const resolvedMainHex =
    MAIN_BG_SWATCHES.find((m) => m.value === (form.main_bg_theme || 'slate'))?.color || customColors.main_bg;
  const resolvedAccentHex =
    ACCENT_SWATCHES.find((a) => a.value === form.accent_color)?.color || customColors.accent_color;

  const previewIsDark = form.color_mode === 'dark';
  const previewSidebarStyle: React.CSSProperties =
    !previewIsDark && customGradient.enabled && customGradient.targets.sidebar
      ? { backgroundImage: gradientCss, color: isLightGradient(customGradient) ? '#0f172a' : '#ffffff' }
      : {
          backgroundColor: previewIsDark ? '#0f172a' : resolvedSidebarHex,
          color: previewIsDark ? '#f8fafc' : getContrastTextHex(resolvedSidebarHex),
        };

  const previewHeaderStyle: React.CSSProperties =
    !previewIsDark && customGradient.enabled && customGradient.targets.header
      ? { backgroundImage: gradientCss, color: isLightGradient(customGradient) ? '#0f172a' : '#ffffff' }
      : {
          backgroundColor: previewIsDark ? '#0f172a' : resolvedHeaderHex,
          color: previewIsDark ? '#f8fafc' : getContrastTextHex(resolvedHeaderHex),
        };

  const previewMainStyle: React.CSSProperties =
    !previewIsDark && customGradient.enabled && customGradient.targets.main_bg
      ? { backgroundImage: gradientCss }
      : { backgroundColor: previewIsDark ? '#0b1120' : resolvedMainHex };

  const previewBorderStyle = form.card_border_style || 'solid';
  const previewBorderWidth =
    previewBorderStyle === 'none'
      ? '0px'
      : form.card_border_width === 'thick'
      ? '2px'
      : form.card_border_width === 'medium'
      ? '1.5px'
      : '1px';
  const previewBorderColor =
    previewIsDark
      ? '#334155'
      : (form.card_border_color || 'auto') === 'auto'
      ? '#e2e8f0'
      : normalizeHex(form.card_border_color, '#e2e8f0');
  const previewRowOdd = previewIsDark ? '#0f172a' : normalizeHex(form.table_row_odd_bg, '#ffffff');
  const previewRowEven = previewIsDark
    ? form.table_zebra === false
      ? '#0f172a'
      : '#141e31'
    : form.table_zebra === false
    ? previewRowOdd
    : normalizeHex(form.table_row_even_bg, '#f3f4f6');
  const previewDividerColor = previewIsDark ? '#283548' : normalizeHex(form.table_divider_color, '#e5e7eb');

  const previewCardStyle: React.CSSProperties = {
    ...(previewIsDark
      ? { backgroundColor: '#111827', color: '#f1f5f9' }
      : customGradient.enabled && customGradient.targets.cards
      ? { backgroundImage: gradientCss, color: isLightGradient(customGradient) ? '#0f172a' : '#ffffff' }
      : form.card_surface_style === 'custom'
      ? { backgroundColor: customColors.card_bg, color: getContrastTextHex(customColors.card_bg) }
      : form.card_surface_style === 'gradient'
      ? { backgroundImage: 'linear-gradient(155deg, #ffffff 0%, #f0f9ff 100%)', color: '#0f172a' }
      : form.card_surface_style === 'soft'
      ? { backgroundColor: '#f7fbff', color: '#0f172a' }
      : { backgroundColor: '#ffffff', color: '#0f172a' }),
    borderStyle: previewBorderStyle,
    borderWidth: previewBorderWidth,
    borderColor: previewBorderColor,
    fontFamily: currentFontOpt.css,
  };

  return (
    <div className="space-y-3.5">
      {/* Header Ringkas bernuansa Tailwind */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              Pengaturan Tampilan, Nuansa Tailwind &amp; Fitur
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              Atur tema warna, gradasi, font, garis tepi container, dashboard, dan visibilitas menu.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab !== 'backup' && (
            <button
              type="button"
              disabled={saving}
              onClick={submitAppearance}
              className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          )}
          {canManageBackups && (
            <>
              <button
                type="button"
                onClick={async () => {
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
                    setNotice({ type: 'success', text: 'Cadangan pengaturan (.json) berhasil diunduh.' });
                  } catch (err: any) {
                    setNotice({ type: 'error', text: err.message || 'Gagal mengekspor pengaturan.' });
                  }
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <FileJson className="w-3.5 h-3.5 text-sky-600" />
                Export JSON
              </button>
              {onOpenBackupCenter && (
                <button
                  type="button"
                  onClick={onOpenBackupCenter}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <DatabaseBackup className="w-3.5 h-3.5 text-emerald-600" />
                  Backup
                </button>
              )}
            </>
          )}
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
              <span className="text-[11px] text-rose-800 font-medium">Reset default?</span>
              <button
                type="button"
                disabled={resetting}
                onClick={handleReset}
                className="px-2 py-0.5 text-[11px] font-medium bg-rose-600 text-white rounded hover:bg-rose-700 disabled:opacity-50"
              >
                {resetting ? '...' : 'Ya'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-1.5 py-0.5 text-[11px] text-slate-600 hover:text-slate-900"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Sub-Navigasi Tab Ringkas */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-fit">
        {[
          { key: 'theme' as EditorTab, label: 'Tema & Gaya', icon: Palette },
          { key: 'identity' as EditorTab, label: 'Identitas', icon: Building2 },
          { key: 'dashboard' as EditorTab, label: 'Dashboard', icon: LayoutGrid },
          { key: 'features' as EditorTab, label: 'Menu & Sesi', icon: ListChecks },
          ...(canManageBackups
            ? [{ key: 'backup' as EditorTab, label: 'Backup', icon: DatabaseBackup }]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
                active ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {notice.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {activeTab === 'backup' && canManageBackups ? (
        <BackupAutomationPanel />
      ) : (
        <form onSubmit={handleSave} className="space-y-3.5">
          {/* TAB 1: TEMA & GAYA GLOBAL (RINGKAS & NUANSA TAILWIND) */}
          {activeTab === 'theme' && (
            <div className="space-y-3.5">
              {/* Bar 1: Live Mini-Preview + Mode + Paket Nuansa Tailwind */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
                  {/* Live Mini-Preview */}
                  <div className="xl:col-span-5 rounded-xl border border-slate-200 overflow-hidden flex min-h-[92px]">
                    <div style={previewSidebarStyle} className="w-28 p-2 flex flex-col justify-between gap-1.5 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {form.company_logo_data_url ? (
                          <img src={form.company_logo_data_url} alt="Logo" className="w-4 h-4 rounded object-contain bg-white shrink-0" />
                        ) : (
                          <div className="w-4 h-4 rounded bg-white/20 flex items-center justify-center text-[8px] font-bold shrink-0">
                            ISP
                          </div>
                        )}
                        <span className="text-[10px] font-semibold truncate">{form.app_name || 'Joyonet'}</span>
                      </div>
                      <div
                        style={{ backgroundColor: resolvedAccentHex, color: getContrastTextHex(resolvedAccentHex) }}
                        className="px-1.5 py-0.5 rounded text-[9px] font-medium truncate"
                      >
                        Menu Aktif
                      </div>
                      <div className="text-[8px] opacity-75 truncate">{currentFontOpt.label}</div>
                    </div>

                    <div style={previewMainStyle} className="flex-1 flex flex-col min-w-0">
                      <div
                        style={previewHeaderStyle}
                        className="h-7 border-b border-black/10 px-2.5 flex items-center justify-between text-[10px] font-semibold"
                      >
                        <span className="truncate">Header Atas</span>
                        <span className="text-[9px] opacity-75 font-mono">{fontSizePx}px</span>
                      </div>
                      <div className="flex-1 p-2 flex items-center">
                        <div
                          style={previewCardStyle}
                          className={`w-full overflow-hidden text-[10px] ${
                            form.card_radius === 'sharp'
                              ? 'rounded'
                              : form.card_radius === 'medium'
                              ? 'rounded-lg'
                              : 'rounded-xl'
                          }`}
                        >
                          <div className="px-2.5 py-1 flex items-center justify-between gap-1.5 border-b border-black/10">
                            <span className="font-semibold">Kotak Container</span>
                            <span className="text-[9px] opacity-75">
                              {previewBorderStyle === 'none' ? 'No Border' : `${previewBorderWidth} ${previewBorderStyle}`}
                            </span>
                          </div>
                          <div
                            style={{
                              backgroundColor: previewIsDark ? '#1e293b' : '#f8fafc',
                              color: previewIsDark ? '#cbd5e1' : '#64748b',
                              borderBottom: `1px solid ${previewDividerColor}`,
                            }}
                            className="px-2.5 py-0.5 flex items-center justify-between text-[8px] font-semibold uppercase tracking-wide"
                          >
                            <span>Header Kolom (Tetap Netral)</span>
                            <span>Nominal</span>
                          </div>
                          <div
                            style={{
                              backgroundColor: previewRowOdd,
                              color: previewIsDark ? '#e2e8f0' : getContrastTextHex(previewRowOdd),
                              borderBottom: `1px solid ${previewDividerColor}`,
                            }}
                            className="px-2.5 py-0.5 flex items-center justify-between text-[9px]"
                          >
                            <span>Baris 1 (Ganjil)</span>
                            <span className="font-mono">Rp 150.000</span>
                          </div>
                          <div
                            style={{
                              backgroundColor: previewRowEven,
                              color: previewIsDark ? '#e2e8f0' : getContrastTextHex(previewRowEven),
                            }}
                            className="px-2.5 py-0.5 flex items-center justify-between text-[9px]"
                          >
                            <span>Baris 2 (Genap)</span>
                            <span className="font-mono">Rp 250.000</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Paket Nuansa Tailwind 1-Klik + Mode Terang/Gelap */}
                  <div className="xl:col-span-7 flex flex-col justify-between gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-slate-900">Paket Nuansa Tailwind (1-Klik)</span>
                        <span className="text-[11px] text-slate-500 ml-2">Pilih preset cepat lalu sesuaikan bila perlu</span>
                      </div>
                      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, color_mode: 'light' })}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-all ${
                            (form.color_mode || 'light') === 'light'
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Sun className="w-3 h-3 text-amber-400" />
                          Terang
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, color_mode: 'dark' })}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-all ${
                            form.color_mode === 'dark'
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Moon className="w-3 h-3" />
                          Gelap
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {TAILWIND_THEME_PACKS.map((pack) => (
                        <button
                          key={pack.id}
                          type="button"
                          onClick={() => applyTailwindPack(pack)}
                          className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-400 text-left transition-all flex items-center gap-2"
                        >
                          <div className="flex items-center -space-x-1 shrink-0">
                            {pack.dots.map((dot, idx) => (
                              <span
                                key={idx}
                                style={{ backgroundColor: dot }}
                                className="w-3.5 h-3.5 rounded-full border border-white ring-1 ring-slate-300/70"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-900 truncate">{pack.label}</div>
                            <div className="text-[10px] text-slate-500 truncate">{pack.desc}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bar 2: Matriks Warna & Garis Tepi (Grid 2 Kolom Ringkas) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-900">Warna Komponen &amp; Garis Tepi Container</span>
                  <span className="text-[11px] text-slate-500">Klik bulatan preset Tailwind atau pilih warna hex sendiri</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {/* 1. Sidebar */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">Sidebar Menu</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {SIDEBAR_SWATCHES.map((sw) => {
                        const active = form.sidebar_theme === sw.value;
                        return (
                          <button
                            key={sw.value}
                            type="button"
                            title={sw.label}
                            onClick={() => setForm({ ...form, sidebar_theme: sw.value })}
                            style={{ backgroundColor: sw.color }}
                            className={`w-6 h-6 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-slate-900 ring-offset-1 scale-105 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                          />
                        );
                      })}
                      <CompactColorPicker
                        label="Warna Sidebar Custom"
                        value={customColors.sidebar_bg}
                        fallback="#0f172a"
                        onChange={(hex) => updateCustomColor('sidebar_bg', hex)}
                      />
                    </div>
                  </div>

                  {/* 2. Aksen Navigasi */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">Aksen Menu Aktif</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ACCENT_SWATCHES.map((sw) => {
                        const active = form.accent_color === sw.value;
                        return (
                          <button
                            key={sw.value}
                            type="button"
                            title={sw.label}
                            onClick={() => setForm({ ...form, accent_color: sw.value })}
                            style={{ backgroundColor: sw.color }}
                            className={`w-6 h-6 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-slate-900 ring-offset-1 scale-105 border-white'
                                : 'border-black/15 hover:scale-105'
                            }`}
                          />
                        );
                      })}
                      <CompactColorPicker
                        label="Warna Aksen Custom"
                        value={customColors.accent_color}
                        fallback="#2563eb"
                        onChange={(hex) => updateCustomColor('accent_color', hex)}
                      />
                    </div>
                  </div>

                  {/* 3. Header Atas */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">Header Atas</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {HEADER_SWATCHES.map((sw) => {
                        const active = (form.header_theme || 'sky') === sw.value;
                        return (
                          <button
                            key={sw.value}
                            type="button"
                            title={sw.label}
                            onClick={() => setForm({ ...form, header_theme: sw.value })}
                            style={{ backgroundColor: sw.color }}
                            className={`w-5 h-5 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-slate-900 ring-offset-1 scale-110 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                          />
                        );
                      })}
                      <CompactColorPicker
                        label="Warna Header Custom"
                        value={customColors.header_bg}
                        fallback="#f0f9ff"
                        onChange={(hex) => updateCustomColor('header_bg', hex)}
                      />
                    </div>
                  </div>

                  {/* 4. Latar Belakang Utama */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">Latar Area Konten</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {MAIN_BG_SWATCHES.map((sw) => {
                        const active = (form.main_bg_theme || 'slate') === sw.value;
                        return (
                          <button
                            key={sw.value}
                            type="button"
                            title={sw.label}
                            onClick={() => setForm({ ...form, main_bg_theme: sw.value })}
                            style={{ backgroundColor: sw.color }}
                            className={`w-6 h-6 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-slate-900 ring-offset-1 scale-105 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                          />
                        );
                      })}
                      <CompactColorPicker
                        label="Warna Latar Konten Custom"
                        value={customColors.main_bg}
                        fallback="#f2f4f7"
                        onChange={(hex) => updateCustomColor('main_bg', hex)}
                      />
                    </div>
                  </div>

                  {/* 5. Kotak Kontainer / Kartu */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">Isi Kotak Container</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { value: 'standard' as const, label: 'Polos' },
                        { value: 'soft' as const, label: 'Soft' },
                        { value: 'gradient' as const, label: 'Gradasi' },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setForm({ ...form, card_surface_style: opt.value })}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
                            (form.card_surface_style || 'standard') === opt.value
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <CompactColorPicker
                        label="Warna Kotak Container"
                        value={customColors.card_bg}
                        fallback="#ffffff"
                        onChange={(hex) => updateCustomColor('card_bg', hex)}
                      />
                    </div>
                  </div>

                  {/* 6. Garis Tepi Container (BARU) */}
                  <div className="p-2.5 rounded-lg border border-slate-200/90 bg-slate-50/50 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-800">Garis Tepi Container</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { label: 'Tanpa', style: 'none' as const, width: 'thin' as const },
                          { label: 'Tipis 1px', style: 'solid' as const, width: 'thin' as const },
                          { label: 'Sedang', style: 'solid' as const, width: 'medium' as const },
                          { label: 'Tegas 2px', style: 'solid' as const, width: 'thick' as const },
                          { label: 'Putus²', style: 'dashed' as const, width: form.card_border_width || 'thin' },
                        ].map((opt) => {
                          const curStyle = form.card_border_style || 'solid';
                          const curWidth = form.card_border_width || 'thin';
                          const active =
                            opt.style === 'none'
                              ? curStyle === 'none'
                              : opt.style === 'dashed'
                              ? curStyle === 'dashed'
                              : curStyle === 'solid' && curWidth === opt.width;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  card_border_style: opt.style,
                                  card_border_width: opt.width,
                                })
                              }
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                                active
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">Warna Garis Tepi:</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, card_border_color: 'auto' })}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                            (form.card_border_color || 'auto') === 'auto'
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          Auto
                        </button>
                        {BORDER_COLOR_PRESETS.map((b) => (
                          <button
                            key={b.value}
                            type="button"
                            title={b.label}
                            onClick={() => setForm({ ...form, card_border_color: b.value })}
                            style={{ backgroundColor: b.color }}
                            className={`w-5 h-5 rounded-full border transition-transform ${
                              (form.card_border_color || 'auto').toLowerCase() === b.value
                                ? 'ring-2 ring-slate-900 ring-offset-1 scale-110 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                          />
                        ))}
                        <CompactColorPicker
                          label="Warna Garis Tepi Custom"
                          value={
                            (form.card_border_color || 'auto') === 'auto'
                              ? '#cbd5e1'
                              : form.card_border_color!
                          }
                          fallback="#cbd5e1"
                          onChange={(hex) =>
                            setForm({
                              ...form,
                              card_border_color: hex,
                              card_border_style:
                                form.card_border_style === 'none' ? 'solid' : form.card_border_style || 'solid',
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bar 3: Pembuat Gradasi Custom (Ringkas) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900">Gradasi Custom Admin</span>
                    <span className="text-[11px] text-slate-500 hidden sm:inline">
                      · Racik 2–3 warna, sudut &amp; target penerapan
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {GRADIENT_PRESETS.map((p) => {
                      const bgCss = p.use_via
                        ? `linear-gradient(${p.angle}deg, ${p.from} 0%, ${p.via} 50%, ${p.to} 100%)`
                        : `linear-gradient(${p.angle}deg, ${p.from} 0%, ${p.to} 100%)`;
                      return (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() =>
                            updateGradient({
                              enabled: true,
                              angle: p.angle,
                              use_via: p.use_via,
                              from_color: p.from,
                              via_color: p.via,
                              to_color: p.to,
                            })
                          }
                          className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-white text-[11px] font-medium text-slate-700 inline-flex items-center gap-1.5"
                        >
                          <span style={{ backgroundImage: bgCss }} className="w-3.5 h-3 rounded-sm border border-black/15" />
                          {p.name}
                        </button>
                      );
                    })}
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 cursor-pointer ml-1">
                      <input
                        type="checkbox"
                        checked={Boolean(customGradient.enabled)}
                        onChange={(e) => updateGradient({ enabled: e.target.checked })}
                        className="rounded border-slate-300"
                      />
                      Aktif
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                  {/* Warna From / Via / To */}
                  <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-500">Awal</span>
                      <CompactColorPicker
                        label="Warna Awal Gradasi"
                        value={customGradient.from_color}
                        fallback="#eff6ff"
                        onChange={(hex) => updateGradient({ from_color: hex, enabled: true })}
                      />
                    </div>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(customGradient.use_via)}
                        onChange={(e) => updateGradient({ use_via: e.target.checked, enabled: true })}
                        className="rounded border-slate-300"
                      />
                      Tengah
                    </label>
                    {customGradient.use_via && (
                      <CompactColorPicker
                        label="Warna Tengah Gradasi"
                        value={customGradient.via_color}
                        fallback="#f8fafc"
                        onChange={(hex) => updateGradient({ via_color: hex, enabled: true })}
                      />
                    )}
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-500">Akhir</span>
                      <CompactColorPicker
                        label="Warna Akhir Gradasi"
                        value={customGradient.to_color}
                        fallback="#ecfdf5"
                        onChange={(hex) => updateGradient({ to_color: hex, enabled: true })}
                      />
                    </div>
                    <button
                      type="button"
                      title="Tukar Warna Awal & Akhir"
                      onClick={() =>
                        updateGradient({
                          from_color: customGradient.to_color,
                          to_color: customGradient.from_color,
                        })
                      }
                      className="p-1.5 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Sudut & Preview Strip */}
                  <div className="lg:col-span-3 flex items-center gap-2">
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Sudut</span>
                        <span className="font-mono font-semibold text-slate-800">{customGradient.angle}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={5}
                        value={customGradient.angle}
                        onChange={(e) => updateGradient({ angle: Number(e.target.value), enabled: true })}
                        className="w-full accent-slate-900 cursor-pointer"
                      />
                    </div>
                    <div
                      style={{
                        backgroundImage: buildCustomGradientCss(customGradient),
                        color: isLightGradient(customGradient) ? '#0f172a' : '#ffffff',
                      }}
                      className="w-20 h-8 rounded-lg border border-black/10 flex items-center justify-center text-[10px] font-medium shrink-0"
                    >
                      {isLightGradient(customGradient) ? 'Terang' : 'Gelap'}
                    </div>
                  </div>

                  {/* Target Penerapan */}
                  <div className="lg:col-span-4 flex flex-wrap items-center gap-1.5 lg:justify-end">
                    {[
                      { key: 'main_bg' as const, label: 'Latar' },
                      { key: 'header' as const, label: 'Header' },
                      { key: 'sidebar' as const, label: 'Sidebar' },
                      { key: 'cards' as const, label: 'Kartu' },
                    ].map((tgt) => {
                      const checked = Boolean(customGradient.targets[tgt.key]);
                      return (
                        <button
                          key={tgt.key}
                          type="button"
                          onClick={() => toggleGradientTarget(tgt.key)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                            checked
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tgt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bar 4: Tipografi (Jenis & Ukuran Font), Sudut & Tabel */}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  {/* Jenis Font */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5 flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-slate-500" />
                      Jenis Font Aplikasi
                    </label>
                    <select
                      value={form.font_family || 'dm-sans'}
                      onChange={(e) => setForm({ ...form, font_family: e.target.value as any })}
                      style={{ fontFamily: currentFontOpt.css }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                    >
                      {FONT_FAMILY_OPTIONS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label} — {f.desc}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Ukuran Font */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-slate-700">Ukuran Font Global</label>
                      <span className="text-xs font-mono font-semibold text-slate-900">{fontSizePx}px</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={12}
                        max={20}
                        step={1}
                        value={fontSizePx}
                        onChange={(e) => {
                          const px = Number(e.target.value);
                          setForm({
                            ...form,
                            font_size_px: px,
                            font_scale: px <= 14 ? 'compact' : px >= 17 ? 'large' : 'normal',
                          });
                        }}
                        className="flex-1 accent-slate-900 cursor-pointer"
                      />
                      <div className="flex items-center gap-1 shrink-0">
                        {[13, 15, 17].map((px) => (
                          <button
                            key={px}
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                font_size_px: px,
                                font_scale: px <= 14 ? 'compact' : px >= 17 ? 'large' : 'normal',
                              })
                            }
                            className={`px-1.5 py-1 rounded border text-[11px] font-mono ${
                              fontSizePx === px
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {px}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Sudut & Bayangan Kartu */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Sudut &amp; Bayangan Kartu</label>
                    <div className="flex items-center gap-1.5">
                      {[
                        ['sharp', 'Tegas'],
                        ['medium', 'Sedang'],
                        ['rounded', 'Bulat'],
                      ].map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setForm({ ...form, card_radius: k as any })}
                          className={`flex-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium ${
                            (form.card_radius || 'rounded') === k
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setForm({ ...form, card_shadow: form.card_shadow === 'soft' ? 'flat' : 'soft' })
                        }
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                          form.card_shadow === 'soft'
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {form.card_shadow === 'soft' ? 'Shadow' : 'Datar'}
                      </button>
                    </div>
                  </div>

                  {/* Kepadatan & Zebra Tabel */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Tabel Data</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, table_density: 'comfortable' })}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium ${
                          form.table_density === 'comfortable'
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        Lega
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, table_density: 'compact' })}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium ${
                          form.table_density === 'compact'
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        Padat
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, table_zebra: !form.table_zebra })}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium ${
                          form.table_zebra
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {form.table_zebra ? 'Zebra' : 'Polos'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Warna Baris 1, Baris 2 & Pemisah Baris (Global Semua Fitur) */}
                <div className="mt-4 pt-3.5 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        Zebra Striping &amp; Garis Pemisah Baris (Semua Fitur)
                      </span>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, table_zebra: !form.table_zebra })}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                          form.table_zebra
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        {form.table_zebra ? 'Zebra: Aktif' : 'Zebra: Nonaktif (Klik untuk Aktifkan)'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {TABLE_THEME_PRESETS.map((preset) => {
                        const active =
                          Boolean(form.table_zebra) &&
                          normalizeHex(form.table_row_odd_bg, '#ffffff') === preset.odd &&
                          normalizeHex(form.table_row_even_bg, '#f3f4f6') === preset.even &&
                          normalizeHex(form.table_divider_color, '#e5e7eb') === preset.divider;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                table_zebra: true,
                                table_row_odd_bg: preset.odd,
                                table_row_even_bg: preset.even,
                                table_divider_color: preset.divider,
                              })
                            }
                            className={`px-2 py-1 rounded-lg border text-[11px] inline-flex items-center gap-1.5 transition-all ${
                              active
                                ? 'border-slate-900 bg-slate-900 text-white font-medium'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-white'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-sm border"
                              style={{ backgroundColor: preset.even, borderColor: preset.divider }}
                            />
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!form.table_zebra && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
                      Zebra Striping sedang <strong>nonaktif (Polos)</strong> sehingga baris data tidak selang-seling. Mengubah warna baris ganjil/genap atau memilih preset akan mengaktifkannya otomatis.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-slate-700">Baris Ganjil (1, 3, 5…)</span>
                        {normalizeHex(form.table_row_odd_bg, '#ffffff') !== '#ffffff' ? (
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, table_zebra: true, table_row_odd_bg: '#ffffff' })}
                            className="text-[10px] font-medium text-blue-600 hover:underline whitespace-nowrap"
                          >
                            Reset #FFFFFF
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">Default #FFFFFF</span>
                        )}
                      </div>
                      <CompactColorPicker
                        label="Warna Baris Ganjil (1, 3, 5…)"
                        value={form.table_row_odd_bg || '#ffffff'}
                        fallback="#ffffff"
                        onChange={(hex) => setForm({ ...form, table_zebra: true, table_row_odd_bg: hex })}
                      />
                    </div>

                    <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-slate-700">Baris Genap (2, 4, 6…)</span>
                        {normalizeHex(form.table_row_even_bg, '#f3f4f6') !== '#f3f4f6' ? (
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, table_zebra: true, table_row_even_bg: '#f3f4f6' })}
                            className="text-[10px] font-medium text-blue-600 hover:underline whitespace-nowrap"
                          >
                            Reset #F3F4F6
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">Default #F3F4F6</span>
                        )}
                      </div>
                      <CompactColorPicker
                        label="Warna Baris Genap (2, 4, 6…)"
                        value={form.table_row_even_bg || '#f3f4f6'}
                        fallback="#f3f4f6"
                        onChange={(hex) => setForm({ ...form, table_zebra: true, table_row_even_bg: hex })}
                      />
                    </div>

                    <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-slate-700">Garis Pemisah Baris (Row Divider)</span>
                        {normalizeHex(form.table_divider_color, '#e5e7eb') !== '#e5e7eb' ? (
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, table_divider_color: '#e5e7eb' })}
                            className="text-[10px] font-medium text-blue-600 hover:underline whitespace-nowrap"
                          >
                            Reset #E5E7EB
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">Default #E5E7EB</span>
                        )}
                      </div>
                      <CompactColorPicker
                        label="Warna Garis Pemisah Baris (Row Divider)"
                        value={form.table_divider_color || '#e5e7eb'}
                        fallback="#e5e7eb"
                        onChange={(hex) => setForm({ ...form, table_divider_color: hex })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: IDENTITAS PERUSAHAAN */}
          {activeTab === 'identity' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
                {form.company_logo_data_url ? (
                  <img
                    src={form.company_logo_data_url}
                    alt="Logo ISP"
                    className="w-12 h-12 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <div className="flex-1 min-w-[180px] space-y-1">
                  <div className="text-xs font-semibold text-slate-900">Logo Perusahaan / ISP</div>
                  <div className="text-[11px] text-slate-500">PNG, JPG, WebP · Maks. 500 KB</div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <label className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {form.company_logo_data_url ? 'Ganti Logo' : 'Upload Logo'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadLogo} className="hidden" />
                    </label>
                    {form.company_logo_data_url && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, company_logo_data_url: '' })}
                        className="px-2 py-1 text-xs text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Aplikasi</label>
                  <input
                    type="text"
                    required
                    value={form.app_name}
                    onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                    placeholder="Joyonet Ledger"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Perusahaan / ISP</label>
                  <input
                    type="text"
                    required
                    value={form.company_name}
                    onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                    placeholder="Perwira Media ISP"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tagline Aplikasi</label>
                  <input
                    type="text"
                    value={form.app_tagline}
                    onChange={(e) => setForm({ ...form, app_tagline: e.target.value })}
                    placeholder="Sistem Keuangan & Akuntansi ISP"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Telepon Perusahaan</label>
                  <input
                    type="text"
                    value={form.company_phone}
                    onChange={(e) => setForm({ ...form, company_phone: e.target.value })}
                    placeholder="0812-xxxx-xxxx"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Kantor</label>
                  <input
                    type="text"
                    value={form.company_address}
                    onChange={(e) => setForm({ ...form, company_address: e.target.value })}
                    placeholder="Jl. Merdeka No. 10, Kota..."
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jatuh Tempo Default (Hari)</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    required
                    value={form.default_due_days ?? 10}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        default_due_days: Math.max(1, Math.min(60, Number(e.target.value) || 10)),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DASHBOARD UTAMA */}
          {activeTab === 'dashboard' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="border-b border-slate-100 pb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-slate-900">Judul, Kolom &amp; Blok Dashboard</h3>
                  <p className="text-[11px] text-slate-500">Pilih kartu, grafik, dan tabel yang tampil di halaman Dashboard.</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyDashboardPreset('all')}
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                  >
                    Semua (12)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDashboardPreset('compact')}
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                  >
                    Mode Ringkas
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Judul Header Dashboard</label>
                  <input
                    type="text"
                    required
                    value={form.dashboard_title}
                    onChange={(e) => setForm({ ...form, dashboard_title: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subjudul Dashboard</label>
                  <input
                    type="text"
                    value={form.dashboard_subtitle}
                    onChange={(e) => setForm({ ...form, dashboard_subtitle: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kolom Grafik</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[2, 1].map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setForm({ ...form, chart_columns: col as 1 | 2 })}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                          form.chart_columns === col
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {col} Kolom
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {DASHBOARD_SECTION_LABELS.map((sec) => {
                  const checked = Boolean(form.dashboard_sections[sec.key]);
                  return (
                    <label
                      key={sec.key}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        checked ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSection(sec.key)}
                        className="mt-0.5 rounded border-slate-300 text-slate-900"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900">{sec.label}</div>
                        <div className="text-[11px] text-slate-500 leading-snug">{sec.desc}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: MENU, SESI & PREFERENSI FITUR */}
          {activeTab === 'features' && (
            <div className="space-y-3.5">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900">Keamanan Sesi &amp; Auto-Logout</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      ({(form.feature_prefs?.auto_logout_minutes ?? 30) <= 0
                        ? 'Nonaktif'
                        : `${form.feature_prefs?.auto_logout_minutes ?? 30} menit`})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { value: 0, label: 'Off' },
                      { value: 5, label: '5m' },
                      { value: 15, label: '15m' },
                      { value: 30, label: '30m' },
                      { value: 60, label: '60m' },
                      { value: 120, label: '2j' },
                    ].map((preset) => {
                      const active = (form.feature_prefs?.auto_logout_minutes ?? 30) === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              feature_prefs: { ...form.feature_prefs, auto_logout_minutes: preset.value },
                            })
                          }
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium ${
                            active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={form.feature_prefs?.auto_logout_minutes ?? 30}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        const clamped = !Number.isFinite(val) || val <= 0 ? 0 : Math.min(1440, Math.round(val));
                        setForm({
                          ...form,
                          feature_prefs: { ...form.feature_prefs, auto_logout_minutes: clamped },
                        });
                      }}
                      className="w-16 px-2 py-1 text-xs border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">Baris Tabel Default</label>
                    <select
                      value={form.feature_prefs?.default_page_size || 25}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          feature_prefs: {
                            ...form.feature_prefs,
                            default_page_size: Number(e.target.value) as 10 | 25 | 50 | 100,
                          },
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value={10}>10 baris / halaman</option>
                      <option value={25}>25 baris / halaman</option>
                      <option value={50}>50 baris / halaman</option>
                      <option value={100}>100 baris / halaman</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">Default Jurnal Umum</label>
                    <select
                      value={form.feature_prefs?.journal_default_view || 'compact'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          feature_prefs: {
                            ...form.feature_prefs,
                            journal_default_view: e.target.value as 'compact' | 'expanded',
                          },
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="compact">Ringkas (1 baris)</option>
                      <option value="expanded">Terbuka (detail akun)</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.feature_prefs?.reports_hide_zero_default ?? true)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          feature_prefs: { ...form.feature_prefs, reports_hide_zero_default: e.target.checked },
                        })
                      }
                    />
                    <span className="text-xs font-medium text-slate-800">Laporan sembunyikan Rp 0</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.feature_prefs?.hide_onboarding_guide)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          feature_prefs: { ...form.feature_prefs, hide_onboarding_guide: e.target.checked },
                        })
                      }
                    />
                    <span className="text-xs font-medium text-slate-800">Sembunyikan panduan awal</span>
                  </label>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <h3 className="text-xs sm:text-sm font-semibold text-slate-900">Label &amp; Visibilitas Menu Sidebar</h3>
                    <p className="text-[11px] text-slate-500">Ubah nama menu atau sembunyikan modul yang tidak digunakan.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        nav_labels: {},
                        nav_visibility: { ...DEFAULT_APPEARANCE_CONFIG.nav_visibility },
                      })
                    }
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                  >
                    Reset Label &amp; Menu
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-1.5 px-2 font-medium">Kelompok</th>
                        <th className="py-1.5 px-2 font-medium">Nama Bawaan</th>
                        <th className="py-1.5 px-2 font-medium">Nama Kustom</th>
                        <th className="py-1.5 px-2 font-medium text-center">Tampil</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {EDITABLE_FEATURE_MENUS.map((item) => {
                        const isLocked = LOCKED_VISIBILITY_KEYS.has(item.key);
                        const isVisible = isLocked ? true : form.nav_visibility?.[item.key] !== false;
                        const customLabel = form.nav_labels?.[item.key] ?? '';
                        return (
                          <tr key={item.key}>
                            <td className="py-1.5 px-2 text-slate-500 whitespace-nowrap">{item.group}</td>
                            <td className="py-1.5 px-2 font-medium text-slate-900 whitespace-nowrap">{item.defaultLabel}</td>
                            <td className="py-1 px-2">
                              <input
                                type="text"
                                value={customLabel}
                                placeholder={item.defaultLabel}
                                onChange={(e) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    nav_labels: { ...prev.nav_labels, [item.key]: e.target.value },
                                  }))
                                }
                                className="w-full max-w-xs px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              {isLocked ? (
                                <span className="text-[11px] text-slate-400">Wajib</span>
                              ) : (
                                <input
                                  type="checkbox"
                                  checked={isVisible}
                                  onChange={(e) =>
                                    setForm((prev) => ({
                                      ...prev,
                                      nav_visibility: { ...prev.nav_visibility, [item.key]: e.target.checked },
                                    }))
                                  }
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              Perubahan berlaku langsung di seluruh aplikasi setelah disimpan.
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2 shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Tampilan'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
