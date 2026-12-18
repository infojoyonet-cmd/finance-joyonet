import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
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
} from 'lucide-react';
import { AppearanceConfig, DEFAULT_APPEARANCE_CONFIG, apiFetch, getJakartaTodayYmd } from '../lib/api.ts';
import BackupAutomationPanel from './BackupAutomationPanel.tsx';

interface AppearanceSettingsViewProps {
  appearance: AppearanceConfig;
  onUpdated: (cfg: AppearanceConfig) => void;
  canManageBackups?: boolean;
  onOpenBackupCenter?: () => void;
}

type EditorTab = 'identity' | 'theme' | 'dashboard' | 'features' | 'backup';

const SIDEBAR_THEMES: Array<{ value: AppearanceConfig['sidebar_theme']; label: string; swatch: string }> = [
  { value: 'slate', label: 'Slate Gelap', swatch: 'bg-slate-900 text-white' },
  { value: 'navy', label: 'Biru Navy', swatch: 'bg-indigo-950 text-white' },
  { value: 'emerald', label: 'Hijau Zamrud', swatch: 'bg-emerald-950 text-white' },
  { value: 'light', label: 'Terang Minimalis', swatch: 'bg-white text-slate-900 border border-slate-300' },
];

const ACCENT_COLORS: Array<{ value: AppearanceConfig['accent_color']; label: string; dot: string }> = [
  { value: 'blue', label: 'Biru Korporat', dot: 'bg-blue-600' },
  { value: 'emerald', label: 'Hijau Finansial', dot: 'bg-emerald-600' },
  { value: 'indigo', label: 'Indigo Modern', dot: 'bg-indigo-600' },
  { value: 'teal', label: 'Teal Ledger', dot: 'bg-teal-600' },
  { value: 'rose', label: 'Merah Marun', dot: 'bg-rose-600' },
];

const HEADER_THEMES: Array<{ value: AppearanceConfig['header_theme']; label: string; swatch: string }> = [
  { value: 'sky', label: 'Biru Lembut', swatch: 'bg-sky-50 border-sky-200 text-sky-900' },
  { value: 'indigo', label: 'Indigo Lembut', swatch: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
  { value: 'emerald', label: 'Hijau Lembut', swatch: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
  { value: 'teal', label: 'Teal Lembut', swatch: 'bg-teal-50 border-teal-200 text-teal-900' },
  { value: 'amber', label: 'Krem Hangat', swatch: 'bg-amber-50 border-amber-200 text-amber-900' },
  { value: 'rose', label: 'Mawar Lembut', swatch: 'bg-rose-50 border-rose-200 text-rose-900' },
  { value: 'slate', label: 'Abu Lembut', swatch: 'bg-slate-100 border-slate-200 text-slate-900' },
  { value: 'white', label: 'Putih Bersih', swatch: 'bg-white border-slate-200 text-slate-900' },
];

const MAIN_BG_THEMES: Array<{ value: AppearanceConfig['main_bg_theme']; label: string; swatch: string }> = [
  { value: 'slate', label: 'Abu Slate Lembut (Rekomendasi)', swatch: 'bg-[#f2f4f7] border-slate-300' },
  { value: 'warm', label: 'Krem Hangat (Anti-Silau)', swatch: 'bg-[#f6f4ef] border-stone-300' },
  { value: 'cool', label: 'Biru Kabut Sejuk', swatch: 'bg-[#eef3f8] border-sky-200' },
  { value: 'white', label: 'Putih Bersih', swatch: 'bg-white border-slate-200' },
];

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
  const [form, setForm] = useState<AppearanceConfig>(appearance);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setForm(appearance);
  }, [appearance]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok?: boolean; config?: AppearanceConfig } & Partial<AppearanceConfig>>('/api/branding', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const updated = (res.config || res) as AppearanceConfig;
      setForm(updated);
      onUpdated(updated);
      setNotice({ type: 'success', text: 'Seluruh pengaturan tampilan, tema, menu & preferensi fitur berhasil disimpan.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Gagal menyimpan pengaturan tampilan.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok?: boolean; config?: AppearanceConfig } & Partial<AppearanceConfig>>('/api/branding/reset', {
        method: 'POST',
      });
      const resetCfg = (res.config || DEFAULT_APPEARANCE_CONFIG) as AppearanceConfig;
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

  const previewSidebarBg =
    SIDEBAR_THEMES.find((t) => t.value === form.sidebar_theme)?.swatch || 'bg-slate-900 text-white';
  const previewHeaderBg =
    HEADER_THEMES.find((h) => h.value === (form.header_theme || 'sky'))?.swatch || 'bg-sky-50 border-sky-200 text-sky-900';
  const previewMainBg =
    MAIN_BG_THEMES.find((m) => m.value === (form.main_bg_theme || 'slate'))?.swatch || 'bg-slate-50';

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Editor Tampilan &amp; Tata Letak Semua Fitur</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sesuaikan identitas perusahaan, tema warna global, skala teks, gaya tabel/kartu, tata letak dashboard, hingga label &amp; visibilitas menu semua fitur.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
                    setNotice({
                      type: 'success',
                      text: 'Cadangan pengaturan (.json) berhasil diunduh.',
                    });
                  } catch (err: any) {
                    setNotice({ type: 'error', text: err.message || 'Gagal mengekspor pengaturan.' });
                  }
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileJson className="w-3.5 h-3.5" />
                Export Pengaturan (.json)
              </button>
              {onOpenBackupCenter && (
                <button
                  type="button"
                  onClick={onOpenBackupCenter}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  Pulihkan &amp; Otomatisasi
                </button>
              )}
            </>
          )}
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Semua ke Default
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
              <span className="text-xs text-rose-800 font-medium">Kembalikan semua setelan awal?</span>
              <button
                type="button"
                disabled={resetting}
                onClick={handleReset}
                className="px-2.5 py-1 text-xs font-medium bg-rose-600 text-white rounded hover:bg-rose-700 disabled:opacity-50"
              >
                {resetting ? 'Mereset...' : 'Ya, Reset'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Sub-Navigasi Tab Rapi */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl w-full sm:w-fit">
        {[
          { key: 'theme' as EditorTab, label: 'Tema & Gaya Global', icon: Palette },
          { key: 'identity' as EditorTab, label: 'Identitas Perusahaan', icon: Building2 },
          { key: 'dashboard' as EditorTab, label: 'Dashboard Utama', icon: LayoutGrid },
          { key: 'features' as EditorTab, label: 'Menu & Pengaturan Fitur', icon: ListChecks },
          ...(canManageBackups
            ? [{ key: 'backup' as EditorTab, label: 'Backup & Otomatisasi', icon: DatabaseBackup }]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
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
          className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-2 ${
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
      <form onSubmit={handleSave} className="space-y-6">
        {/* TAB 1: IDENTITAS & KUITANSI */}
        {activeTab === 'identity' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">Identitas Aplikasi &amp; Logo Perusahaan</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ditampilkan pada sidebar, halaman login, dan judul browser.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              {form.company_logo_data_url ? (
                <img
                  src={form.company_logo_data_url}
                  alt="Logo ISP"
                  className="w-14 h-14 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Building2 className="w-6 h-6" />
                </div>
              )}
              <div className="flex-1 min-w-[180px] space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Logo Perusahaan / ISP</div>
                <div className="text-[11px] text-slate-500">PNG, JPG, atau WebP · Maks. 500 KB</div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <label className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {form.company_logo_data_url ? 'Ganti Logo' : 'Upload Logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadLogo} className="hidden" />
                  </label>
                  {form.company_logo_data_url && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, company_logo_data_url: '' })}
                      className="px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Aplikasi</label>
                <input
                  type="text"
                  required
                  value={form.app_name}
                  onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                  placeholder="Joyonet Ledger"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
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
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tagline Aplikasi</label>
              <input
                type="text"
                value={form.app_tagline}
                onChange={(e) => setForm({ ...form, app_tagline: e.target.value })}
                placeholder="Sistem Keuangan & Akuntansi ISP"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Telepon Perusahaan</label>
                <input
                  type="text"
                  value={form.company_phone}
                  onChange={(e) => setForm({ ...form, company_phone: e.target.value })}
                  placeholder="0812-xxxx-xxxx"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Kantor</label>
                <input
                  type="text"
                  value={form.company_address}
                  onChange={(e) => setForm({ ...form, company_address: e.target.value })}
                  placeholder="Jl. Merdeka No. 10, Kota..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: TEMA & GAYA GLOBAL */}
        {activeTab === 'theme' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">Tema Global, Skala Teks &amp; Gaya Tabel/Kartu (Semua Menu)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Berlaku langsung untuk seluruh modul dan halaman di aplikasi.
              </p>
            </div>

            {/* Live mini-preview */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="flex h-24">
                <div className={`w-32 p-2.5 flex flex-col justify-between ${previewSidebarBg}`}>
                  <div className="flex items-center gap-1.5">
                    {form.company_logo_data_url ? (
                      <img src={form.company_logo_data_url} alt="Preview Logo" className="w-5 h-5 rounded object-contain bg-white" />
                    ) : (
                      <div className="w-5 h-5 rounded bg-white/20 flex items-center justify-center text-[9px] font-bold">
                        ISP
                      </div>
                    )}
                    <span className="text-[10px] font-semibold truncate">{form.app_name || 'Joyonet Ledger'}</span>
                  </div>
                  <div className="text-[9px] opacity-75 truncate">{form.company_name || 'Perusahaan'}</div>
                </div>
                <div className={`flex-1 flex flex-col ${previewMainBg}`}>
                  <div className={`h-8 border-b px-3 flex items-center justify-between text-[10px] font-semibold ${previewHeaderBg}`}>
                    <span>Pratinjau Header Atas</span>
                    <span className="text-[9px] opacity-75">Keluar</span>
                  </div>
                  <div className="flex-1 p-2.5 flex flex-wrap items-center gap-3 text-[10px] text-slate-600">
                    <span>Mode: {(form.color_mode || 'light') === 'dark' ? 'Gelap' : 'Terang'}</span>
                    <span>·</span>
                    <span>
                      Kotak:{' '}
                      {form.card_surface_style === 'gradient'
                        ? 'Gradasi'
                        : form.card_surface_style === 'standard'
                        ? 'Polos Standar'
                        : 'Warna Soft'}
                    </span>
                    <span>·</span>
                    <span>Tabel: {form.table_density === 'compact' ? 'Padat' : 'Lega'} ({form.table_zebra ? 'Zebra' : 'Polos'})</span>
                    <span>·</span>
                    <span>Teks: {form.font_scale === 'compact' ? 'Ringkas' : form.font_scale === 'large' ? 'Nyaman' : 'Standar'}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">Mode Tampilan Website</label>
                <p className="text-[11px] text-slate-500 mb-2">
                  Berlaku untuk seluruh halaman, tabel, modal, dan form di aplikasi. Bisa juga diubah cepat lewat ikon di header atas.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, color_mode: 'light' })}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-all ${
                      (form.color_mode || 'light') === 'light'
                        ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Sun className="w-4 h-4 text-amber-400" />
                    Mode Terang
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, color_mode: 'dark' })}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-all ${
                      form.color_mode === 'dark'
                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Moon className="w-4 h-4" />
                    Mode Gelap
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                  Gaya Warna Kotak Kontainer
                </label>
                <p className="text-[11px] text-slate-500 mb-2">
                  Beri nuansa warna soft atau gradasi lembut di semua container box, atau kembalikan ke polos tanpa warna kapan saja.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      value: 'standard' as const,
                      label: 'Polos Standar',
                      desc: 'Tanpa warna',
                      swatch: 'bg-white border-slate-300',
                    },
                    {
                      value: 'soft' as const,
                      label: 'Warna Soft',
                      desc: 'Pastel lembut',
                      swatch: 'bg-sky-50 border-sky-300',
                    },
                    {
                      value: 'gradient' as const,
                      label: 'Gradasi Lembut',
                      desc: 'Gradasi ramah mata',
                      swatch: 'bg-gradient-to-br from-white via-sky-50 to-emerald-50 border-indigo-300',
                    },
                  ].map((opt) => {
                    const active = (form.card_surface_style || 'soft') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setForm({ ...form, card_surface_style: opt.value })}
                        className={`p-2 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-slate-900 ring-2 ring-slate-900/20 bg-white'
                            : 'border-slate-200 bg-white/80 hover:border-slate-300'
                        }`}
                      >
                        <div className={`h-5 rounded-md border mb-1.5 ${opt.swatch}`} />
                        <div className="text-[11px] font-semibold text-slate-900 leading-tight">{opt.label}</div>
                        <div className="text-[10px] text-slate-500 leading-tight">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">Tema Warna Sidebar</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SIDEBAR_THEMES.map((theme) => (
                    <button
                      key={theme.value}
                      type="button"
                      onClick={() => setForm({ ...form, sidebar_theme: theme.value })}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        form.sidebar_theme === theme.value
                          ? 'border-slate-900 ring-2 ring-slate-900/20'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className={`h-6 rounded-md mb-1.5 flex items-center px-2 text-[10px] font-medium ${theme.swatch}`}>
                        Menu
                      </div>
                      <div className="text-[11px] font-medium text-slate-900">{theme.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">Warna Aksen Navigasi Aktif</label>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_COLORS.map((acc) => (
                    <button
                      key={acc.value}
                      type="button"
                      onClick={() => setForm({ ...form, accent_color: acc.value })}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                        form.accent_color === acc.value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${acc.dot} border border-white/60`} />
                      {acc.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">Warna Menu Bar Atas (Header)</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {HEADER_THEMES.map((hdr) => (
                  <button
                    key={hdr.value}
                    type="button"
                    onClick={() => setForm({ ...form, header_theme: hdr.value })}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      (form.header_theme || 'sky') === hdr.value
                        ? 'border-slate-900 ring-2 ring-slate-900/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className={`h-5 rounded-md border mb-1.5 flex items-center px-1.5 text-[9px] font-medium ${hdr.swatch}`}>
                      Bar Atas
                    </div>
                    <div className="text-[11px] font-medium text-slate-900 truncate">{hdr.label}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">Warna Latar Area Konten</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {MAIN_BG_THEMES.map((bg) => (
                  <button
                    key={bg.value}
                    type="button"
                    onClick={() => setForm({ ...form, main_bg_theme: bg.value })}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      (form.main_bg_theme || 'slate') === bg.value
                        ? 'border-slate-900 ring-2 ring-slate-900/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className={`h-6 rounded-md border mb-1.5 ${bg.swatch}`} />
                    <div className="text-xs font-medium text-slate-900">{bg.label}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Ukuran Font Global</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    ['compact', 'Ringkas'],
                    ['normal', 'Standar'],
                    ['large', 'Nyaman'],
                  ].map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setForm({ ...form, font_scale: k as any })}
                      className={`px-2 py-2 rounded-lg border text-xs font-medium ${
                        (form.font_scale || 'normal') === k
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Sudut &amp; Bayangan Kartu</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    ['sharp', 'Tegas'],
                    ['medium', 'Sedang'],
                    ['rounded', 'Bulat'],
                  ].map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setForm({ ...form, card_radius: k as any })}
                      className={`px-2 py-2 rounded-lg border text-xs font-medium ${
                        (form.card_radius || 'rounded') === k
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Kepadatan &amp; Baris Tabel</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, table_density: 'comfortable' })}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-medium ${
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
                    className={`px-2.5 py-2 rounded-lg border text-xs font-medium ${
                      form.table_density === 'compact'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Padat
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Efek Kartu &amp; Zebra</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, table_zebra: !form.table_zebra })}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium ${
                      form.table_zebra
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Zebra: {form.table_zebra ? 'Aktif' : 'Polos'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, card_shadow: form.card_shadow === 'soft' ? 'flat' : 'soft' })
                    }
                    className={`px-2 py-2 rounded-lg border text-xs font-medium ${
                      form.card_shadow === 'soft'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Bayangan: {form.card_shadow === 'soft' ? 'Halus' : 'Datar'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: DASHBOARD UTAMA */}
        {activeTab === 'dashboard' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Judul, Kolom &amp; Blok Informasi Dashboard Utama</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Edit judul utama dashboard serta pilih kartu, grafik, dan tabel mana saja yang ingin ditampilkan.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyDashboardPreset('all')}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Tampilkan Semua (12)
                </button>
                <button
                  type="button"
                  onClick={() => applyDashboardPreset('compact')}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Mode Ringkas (Esensial)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Judul Header Dashboard</label>
                <input
                  type="text"
                  required
                  value={form.dashboard_title}
                  onChange={(e) => setForm({ ...form, dashboard_title: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subjudul / Keterangan Dashboard</label>
                <input
                  type="text"
                  value={form.dashboard_subtitle}
                  onChange={(e) => setForm({ ...form, dashboard_subtitle: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kolom Grafik Dashboard</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, chart_columns: 2 })}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium ${
                      form.chart_columns === 2
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    2 Kolom
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, chart_columns: 1 })}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium ${
                      form.chart_columns === 1
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    1 Kolom
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {DASHBOARD_SECTION_LABELS.map((sec) => {
                const checked = Boolean(form.dashboard_sections[sec.key]);
                return (
                  <label
                    key={sec.key}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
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
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{sec.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: EDITOR MENU, SESI & TAMPILAN SEMUA FITUR */}
        {activeTab === 'features' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Keamanan Sesi &amp; Auto-Logout Otomatis</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Otomatis mengeluarkan akun jika tidak ada aktivitas (klik, ketik, gulir layar) selama durasi tertentu. Berlaku untuk semua pengguna.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1 tabular-nums">
                  {(form.feature_prefs?.auto_logout_minutes ?? 30) <= 0
                    ? 'Status: Nonaktif'
                    : `Aktif: ${form.feature_prefs?.auto_logout_minutes ?? 30} menit`}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-7 space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">Pilihan Cepat Durasi Auto-Logout</label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { value: 0, label: 'Nonaktif' },
                      { value: 5, label: '5 Menit' },
                      { value: 15, label: '15 Menit' },
                      { value: 30, label: '30 Menit' },
                      { value: 60, label: '60 Menit' },
                      { value: 120, label: '2 Jam' },
                    ].map((preset) => {
                      const currentVal = form.feature_prefs?.auto_logout_minutes ?? 30;
                      const active = currentVal === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              feature_prefs: {
                                ...form.feature_prefs,
                                auto_logout_minutes: preset.value,
                              },
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Atur Manual (Menit, 0 = Nonaktif, maks. 1440)
                  </label>
                  <div className="flex items-center gap-2">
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
                          feature_prefs: {
                            ...form.feature_prefs,
                            auto_logout_minutes: clamped,
                          },
                        });
                      }}
                      className="w-32 px-3 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
                    />
                    <span className="text-xs text-slate-500">menit tanpa aktivitas</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-semibold text-slate-900">Preferensi Tampilan per Halaman &amp; Daftar Data</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur jumlah baris default di tabel semua fitur, mode tampilan awal jurnal, filter laporan, dan panduan awal dashboard.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Baris Tabel Default (Semua Menu)</label>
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
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value={10}>10 baris / halaman</option>
                    <option value={25}>25 baris / halaman</option>
                    <option value={50}>50 baris / halaman</option>
                    <option value={100}>100 baris / halaman</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tampilan Default Jurnal Umum</label>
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
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="compact">Ringkas (1 baris per jurnal)</option>
                    <option value="expanded">Terbuka (tampilkan baris akun)</option>
                  </select>
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.feature_prefs?.reports_hide_zero_default ?? true)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        feature_prefs: {
                          ...form.feature_prefs,
                          reports_hide_zero_default: e.target.checked,
                        },
                      })
                    }
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">Laporan Sembunyikan Rp 0</div>
                    <div className="text-[11px] text-slate-500">Sembunyikan akun tanpa saldo di laporan</div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.feature_prefs?.hide_onboarding_guide)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        feature_prefs: {
                          ...form.feature_prefs,
                          hide_onboarding_guide: e.target.checked,
                        },
                      })
                    }
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">Sembunyikan Panduan Awal</div>
                    <div className="text-[11px] text-slate-500">Hilangkan banner 4 langkah setup di Dashboard</div>
                  </div>
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Edit Nama Menu &amp; Tampilkan/Sembunyikan Setiap Fitur</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ubah teks label menu sidebar/judul halaman atau sembunyikan menu fitur yang tidak dipakai tim Anda.
                  </p>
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
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Reset Label &amp; Menu
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2 px-2 font-medium">Kelompok</th>
                      <th className="py-2 px-2 font-medium">Nama Bawaan Fitur</th>
                      <th className="py-2 px-2 font-medium">Nama Tampilan Kustom</th>
                      <th className="py-2 px-2 font-medium text-center">Tampil di Sidebar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {EDITABLE_FEATURE_MENUS.map((item) => {
                      const isLocked = LOCKED_VISIBILITY_KEYS.has(item.key);
                      const isVisible = isLocked ? true : form.nav_visibility?.[item.key] !== false;
                      const customLabel = form.nav_labels?.[item.key] ?? '';
                      return (
                        <tr key={item.key}>
                          <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{item.group}</td>
                          <td className="py-2 px-2 font-medium text-slate-900 whitespace-nowrap">{item.defaultLabel}</td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={customLabel}
                              placeholder={item.defaultLabel}
                              onChange={(e) =>
                                setForm((prev) => ({
                                  ...prev,
                                  nav_labels: {
                                    ...prev.nav_labels,
                                    [item.key]: e.target.value,
                                  },
                                }))
                              }
                              className="w-full max-w-xs px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            {isLocked ? (
                              <span className="text-[11px] text-slate-400">Wajib Tampil</span>
                            ) : (
                              <input
                                type="checkbox"
                                checked={isVisible}
                                onChange={(e) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    nav_visibility: {
                                      ...prev.nav_visibility,
                                      [item.key]: e.target.checked,
                                    },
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

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Perubahan berlaku segera di seluruh tampilan aplikasi setelah disimpan.
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2 shrink-0"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan Perubahan...' : 'Simpan Pengaturan Tampilan'}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
