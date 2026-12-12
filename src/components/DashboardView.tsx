import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  GitCompare,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  TrendingUp,
  Unlock,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AppearanceConfig,
  DEFAULT_APPEARANCE_CONFIG,
  apiFetch,
  formatBillingPeriodID,
  formatDateID,
  formatRp,
  getJakartaCurrentMonthYm,
} from '../lib/api.ts';

interface DashboardViewProps {
  onNavigate: (
    tab: string,
    context?: {
      search?: string;
      subTab?: string;
      coaSubMode?: 'accounts' | 'opening' | 'methods';
      statusFilter?: string;
      sourceFilter?: string;
      reportType?: string;
      coaId?: string;
      period?: string;
      openModal?: boolean;
    },
  ) => void;
  appearance?: AppearanceConfig;
}

const AR_COLORS = ['#0EA5E9', '#F59E0B', '#EA580C', '#DC2626'];
const METHOD_COLORS = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#059669', '#DB2777'];
const CASH_CARD_STYLES = [
  'bg-cyan-50/75 border-cyan-200 text-cyan-950',
  'bg-blue-50/75 border-blue-200 text-blue-950',
  'bg-violet-50/75 border-violet-200 text-violet-950',
  'bg-teal-50/75 border-teal-200 text-teal-950',
  'bg-sky-50/75 border-sky-200 text-sky-950',
];

export default function DashboardView({ onNavigate, appearance = DEFAULT_APPEARANCE_CONFIG }: DashboardViewProps) {
  const currentMonth = getJakartaCurrentMonthYm();
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dashTab, setDashTab] = useState<'charts' | 'activity' | 'all'>('charts');
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('perwira_onboarding_dismissed') === '1';
    } catch {
      return false;
    }
  });

  const dismissOnboarding = () => {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem('perwira_onboarding_dismissed', '1');
    } catch {
      // ignore storage failure
    }
  };

  const loadDashboard = async (targetMonth = month) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/dashboard?month=${encodeURIComponent(targetMonth)}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard(month);
  }, [month]);

  if (loading && !data) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-24 bg-white border border-slate-200 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 bg-white border border-slate-200 rounded-xl p-5" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-72 bg-white border border-slate-200 rounded-xl" />
          <div className="h-72 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-700 flex items-center justify-between">
        <span>{error}</span>
        <button
          onClick={() => loadDashboard(month)}
          className="px-3 py-1.5 bg-white border border-red-200 rounded-lg text-xs font-medium text-red-700 hover:bg-red-100"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const cards = data?.cards || {};
  const charts = data?.charts || {};
  const tables = data?.tables || {};

  const arChartData = [
    { name: 'Belum Jatuh Tempo', value: charts.arBuckets?.current_due || 0 },
    { name: '1-30 Hari', value: charts.arBuckets?.days_1_30 || 0 },
    { name: '31-60 Hari', value: charts.arBuckets?.days_31_60 || 0 },
    { name: '> 60 Hari', value: charts.arBuckets?.days_over_60 || 0 },
  ];

  const paidRatioData = [
    { name: 'Lunas / Terbayar', value: cards.paidInvoicesMonth || 0 },
    { name: 'Belum Dibayar', value: cards.unpaidInvoicesMonth || 0 },
  ];

  const formattedMonthLabel = formatBillingPeriodID(month);
  const sec = appearance.dashboard_sections || DEFAULT_APPEARANCE_CONFIG.dashboard_sections;
  const chartGridClass = appearance.chart_columns === 1 ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 lg:grid-cols-2 gap-6';
  const showSeksi1 = sec.kpi_cards || sec.cash_breakdown;
  const showSeksi2 =
    sec.chart_daily_revenue ||
    sec.chart_monthly_pnl ||
    sec.chart_payment_methods ||
    sec.chart_ar_aging ||
    sec.chart_customer_growth;
  const showSeksi3 =
    sec.table_alerts ||
    sec.table_latest_payments ||
    sec.table_unpaid_invoices ||
    sec.table_latest_expenses ||
    sec.table_latest_tripay;

  const hasAttentionQueue =
    Number(cards.pendingManualCount || 0) > 0 ||
    Number(cards.unreconciledTripayCount || 0) > 0 ||
    Number(cards.overdueCount || 0) > 0 ||
    Number(cards.vendorPayableCount || 0) > 0;

  const onboarding = cards.onboarding || null;
  const onboardingComplete = Boolean(
    onboarding &&
      onboarding.hasCustomBranding &&
      onboarding.hasOpeningCash &&
      Number(onboarding.customerCount || 0) > 0 &&
      Number(onboarding.invoiceCount || 0) > 0,
  );
  const showOnboardingCard = Boolean(
    onboarding &&
      !onboardingDismissed &&
      !onboardingComplete &&
      !appearance?.feature_prefs?.hide_onboarding_guide,
  );

  const effectiveDashTab =
    dashTab === 'charts' && !showSeksi2 && showSeksi3
      ? 'activity'
      : dashTab === 'activity' && !showSeksi3 && showSeksi2
      ? 'charts'
      : dashTab;
  const alertItemCount = Array.isArray(tables.discrepancyAlerts) ? tables.discrepancyAlerts.length : 0;

  return (
    <div className="space-y-5">
      {/* Header, Kontrol Periode & Aksi Cepat */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
              {appearance.dashboard_title || 'Ringkasan Keuangan ISP'}
            </h2>
            <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
              <span>
                Periode: <strong className="text-slate-800">{formattedMonthLabel}</strong>
              </span>
              <span aria-hidden="true">·</span>
              {cards.isMonthLocked ? (
                <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                  <Lock className="w-3 h-3" />
                  Tutup Buku
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <Unlock className="w-3 h-3" />
                  Periode Terbuka
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Pilih Bulan Dashboard"
              value={month}
              onChange={(e) => {
                if (e.target.value) setMonth(e.target.value);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => setMonth(currentMonth)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg whitespace-nowrap"
              >
                Bulan Ini
              </button>
            )}
            <button
              type="button"
              onClick={() => loadDashboard(month)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
          </div>
        </div>

        {/* Bar Aksi Cepat & Antrian Tindakan Hari Ini */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mr-1">
              Aksi Cepat:
            </span>
            <button
              type="button"
              onClick={() => onNavigate('transactions', { subTab: 'manual', openModal: true })}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Catat Pembayaran Manual
            </button>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Tagihan Excel
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tripay')}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sinkron & Settlement Tripay
            </button>
          </div>

          {hasAttentionQueue && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {Number(cards.pendingManualCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('manual-payments')}
                  className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-medium hover:bg-amber-100 inline-flex items-center gap-1"
                >
                  <Banknote className="w-3 h-3" />
                  {cards.pendingManualCount} Verifikasi Manual
                </button>
              )}
              {Number(cards.unreconciledTripayCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('reconciliation')}
                  className="px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-sky-900 font-medium hover:bg-sky-100 inline-flex items-center gap-1"
                >
                  <GitCompare className="w-3 h-3" />
                  {cards.unreconciledTripayCount} Tripay Belum Cocok
                </button>
              )}
              {Number(cards.overdueCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('invoices', { statusFilter: 'Terlambat' })}
                  className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-900 font-medium hover:bg-rose-100 inline-flex items-center gap-1"
                >
                  <Clock className="w-3 h-3" />
                  {cards.overdueCount} Terlambat
                </button>
              )}
              {Number(cards.vendorPayableCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('expenses')}
                  className="px-2.5 py-1 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-medium hover:bg-indigo-100 inline-flex items-center gap-1"
                >
                  <Receipt className="w-3 h-3" />
                  {cards.vendorPayableCount} Hutang Vendor
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* PANDUAN AWAL PENGGUNAAN (DISMISSIBLE) */}
      {showOnboardingCard && onboarding && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-sky-950">Panduan Awal Penggunaan Sistem Keuangan</h3>
              <p className="text-xs text-sky-800 mt-0.5">
                Lengkapi langkah berikut agar pembukuan, saldo kas, dan penagihan berjalan akurat sejak hari pertama.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissOnboarding}
              className="px-2.5 py-1 text-xs font-medium text-sky-900 bg-white border border-sky-200 rounded-lg hover:bg-sky-100 inline-flex items-center gap-1 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Tutup Panduan
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              {
                done: Boolean(onboarding.hasCustomBranding),
                title: '1. Identitas & Kuitansi ISP',
                desc: 'Atur nama perusahaan, logo & jarak jatuh tempo.',
                actionLabel: 'Buka Pengaturan',
                onClick: () => onNavigate('appearance'),
              },
              {
                done: Boolean(onboarding.hasOpeningCash),
                title: '2. Saldo Awal Kas & Bank',
                desc: 'Masukkan saldo awal kas tunai & rekening bank.',
                actionLabel: 'Buka Setup Saldo Awal',
                onClick: () => onNavigate('accounting', { subTab: 'coa', coaSubMode: 'opening' }),
              },
              {
                done: Number(onboarding.customerCount || 0) > 0 && Number(onboarding.invoiceCount || 0) > 0,
                title: '3. Pelanggan & Upload Tagihan',
                desc: `Pelanggan: ${onboarding.customerCount || 0} · Tagihan: ${onboarding.invoiceCount || 0}`,
                actionLabel: Number(onboarding.customerCount || 0) === 0 ? 'Tambah Pelanggan' : 'Upload Tagihan Excel',
                onClick: () => onNavigate(Number(onboarding.customerCount || 0) === 0 ? 'customers' : 'invoices'),
              },
              {
                done: Boolean(onboarding.hasTripayKey),
                title: '4. Integrasi Tripay (Opsional)',
                desc: 'Hubungkan API Key atau siapkan impor CSV Tripay.',
                actionLabel: 'Pengaturan Tripay',
                onClick: () => onNavigate('tripay'),
              },
            ].map((step) => (
              <button
                key={step.title}
                type="button"
                onClick={step.onClick}
                className={`text-left p-3.5 rounded-lg border transition-colors flex flex-col justify-between gap-2 ${
                  step.done
                    ? 'bg-white/80 border-emerald-200 hover:border-emerald-300'
                    : 'bg-white border-sky-200 hover:border-sky-400'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-900">
                    <span>{step.title}</span>
                    {step.done && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">{step.desc}</p>
                </div>
                <span className="text-[11px] font-medium text-sky-700 inline-flex items-center gap-1">
                  {step.done ? 'Selesai · Tinjau' : step.actionLabel}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SEKSI 1: RINGKASAN UTAMA */}
      {showSeksi1 && (
      <section className="space-y-3.5">
        {sec.kpi_cards && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Kartu 1: Total Pelanggan (Biru/Sky) */}
          <button
            onClick={() => onNavigate('customers')}
            className="text-left bg-sky-50/80 border border-sky-200 rounded-xl p-4 hover:border-sky-300 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sky-900">Total Pelanggan</span>
              <span className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
                <Users className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-sky-950 tabular-nums">{cards.totalCustomers}</div>
            <div className="pt-2.5 border-t border-sky-200/70 text-[11px] flex items-center gap-2 tabular-nums">
              <span className="font-semibold text-emerald-700">{cards.activeCustomers} Aktif</span>
              <span className="text-sky-300">·</span>
              <span className="font-semibold text-amber-700">{cards.isolirCustomers} Isolir</span>
              <span className="text-sky-300">·</span>
              <span className="font-semibold text-rose-700">{cards.stoppedCustomers} Berhenti</span>
            </div>
          </button>

          {/* Kartu 2: Tagihan Bulan Ini (Indigo) */}
          <button
            onClick={() => onNavigate('invoices')}
            className="text-left bg-indigo-50/80 border border-indigo-200 rounded-xl p-4 hover:border-indigo-300 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-indigo-900">Tagihan ({formattedMonthLabel})</span>
              <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <FileText className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold text-indigo-950 font-mono tabular-nums">
              {formatRp(cards.totalBilledMonth)}
            </div>
            <div className="pt-2.5 border-t border-indigo-200/70 text-[11px] flex items-center justify-between gap-2 tabular-nums">
              <span className="text-emerald-700 font-semibold">Lunas {cards.paidCompletionPct}%</span>
              <span className="text-rose-700 font-mono font-semibold">Sisa {formatRp(cards.unpaidInvoicesMonth)}</span>
            </div>
          </button>

          {/* Kartu 3: Penerimaan & Pengeluaran (Emerald) */}
          <button
            onClick={() => onNavigate('reports')}
            className="text-left bg-emerald-50/80 border border-emerald-200 rounded-xl p-4 hover:border-emerald-300 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-900">Penerimaan ({formattedMonthLabel})</span>
              <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold text-emerald-900 font-mono tabular-nums flex items-center gap-1">
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              {formatRp(cards.totalReceiptsMonth)}
            </div>
            <div className="pt-2.5 border-t border-emerald-200/70 text-[11px] flex items-center justify-between gap-2 tabular-nums">
              <span className="text-slate-600 flex items-center gap-1">
                <ArrowDownRight className="w-3 h-3 text-rose-600" />
                Keluar:
              </span>
              <span className="font-semibold text-rose-700 font-mono">{formatRp(cards.totalExpensesMonth)}</span>
            </div>
          </button>

          {/* Kartu 4: Laba/Rugi & Saldo Kas/Bank (Teal) */}
          <button
            onClick={() => onNavigate('reports')}
            className="text-left bg-teal-50/80 border border-teal-200 rounded-xl p-4 hover:border-teal-300 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-teal-900">Laba/Rugi ({formattedMonthLabel})</span>
              <span className="w-7 h-7 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5" />
              </span>
            </div>
            <div
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                cards.profitLossMonth >= 0 ? 'text-teal-950' : 'text-rose-700'
              }`}
            >
              {formatRp(cards.profitLossMonth)}
            </div>
            <div className="pt-2.5 border-t border-teal-200/70 text-[11px] tabular-nums flex items-center justify-between gap-2">
              <span className="text-slate-600">Total Kas/Bank:</span>
              <strong className="text-teal-950 font-mono">{formatRp(cards.totalCashAndBank)}</strong>
            </div>
          </button>
        </div>
        )}

        {/* Strip Operasional Ringkas & Rekening Kas/Bank Terpadu */}
        {sec.cash_breakdown && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 grid grid-cols-3 gap-2.5">
            <button
              onClick={() => onNavigate('invoices', { statusFilter: 'Terlambat' })}
              className="bg-rose-50/80 border border-rose-200 rounded-xl p-3 text-left hover:border-rose-300 transition-colors"
            >
              <div className="text-[11px] font-medium text-rose-800 truncate">Terlambat ({cards.overdueCount || 0})</div>
              <div className="text-xs sm:text-sm font-bold text-rose-950 font-mono tabular-nums mt-1 truncate">
                {formatRp(cards.overdueAmount)}
              </div>
            </button>

            <button
              onClick={() => onNavigate('expenses')}
              className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-left hover:border-amber-300 transition-colors"
            >
              <div className="text-[11px] font-medium text-amber-800 truncate">Hutang ({cards.vendorPayableCount || 0})</div>
              <div className="text-xs sm:text-sm font-bold text-amber-950 font-mono tabular-nums mt-1 truncate">
                {formatRp(cards.vendorPayableTotal)}
              </div>
            </button>

            <button
              onClick={() => onNavigate('invoices')}
              className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 text-left hover:border-indigo-300 transition-colors"
            >
              <div className="text-[11px] font-medium text-indigo-800 truncate">Tertagih</div>
              <div className="text-xs sm:text-sm font-bold text-indigo-950 tabular-nums mt-1">
                {cards.paidCompletionPct}%{' '}
                <span className="text-[11px] font-normal text-indigo-700">({cards.paidInvoiceCountPct ?? 0}%)</span>
              </div>
            </button>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-3 flex flex-col justify-center">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 mr-1 whitespace-nowrap">
                Saldo Kas & Bank:
              </span>
              {(cards.cashBreakdown || []).map((cb: any, idx: number) => (
                <button
                  key={cb.code}
                  type="button"
                  onClick={() =>
                    cb.code === '1105'
                      ? onNavigate('tripay')
                      : onNavigate('reports', {
                          subTab: 'reports',
                          reportType: 'general-ledger',
                          coaId: cb.coaId ? String(cb.coaId) : undefined,
                        })
                  }
                  className={`${CASH_CARD_STYLES[idx % CASH_CARD_STYLES.length]} border rounded-lg px-2.5 py-1.5 text-left hover:opacity-90 transition-opacity inline-flex items-center gap-2`}
                  title={
                    cb.code === '1105'
                      ? 'Dana Tripay belum settlement — klik untuk buka Tripay'
                      : `Klik untuk lihat Buku Besar ${cb.code} — ${cb.name}`
                  }
                >
                  <span className="text-[11px] font-medium truncate max-w-[130px]">
                    {cb.name}
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums">{formatRp(cb.balance)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        )}
      </section>
      )}

      {/* TAB RINGKAS: GRAFIK vs AKTIVITAS */}
      {(showSeksi2 || showSeksi3) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {showSeksi2 && (
              <button
                type="button"
                onClick={() => setDashTab('charts')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  effectiveDashTab === 'charts'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Grafik Analisis
              </button>
            )}
            {showSeksi3 && (
              <button
                type="button"
                onClick={() => setDashTab('activity')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  effectiveDashTab === 'activity'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Aktivitas & Peringatan</span>
                {alertItemCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-amber-500 text-white rounded-full">
                    {alertItemCount}
                  </span>
                )}
              </button>
            )}
            {showSeksi2 && showSeksi3 && (
              <button
                type="button"
                onClick={() => setDashTab('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  effectiveDashTab === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tampilkan Semua
              </button>
            )}
          </div>
        </div>
      )}

      {/* SEKSI 2: GRAFIK KEUANGAN */}
      {showSeksi2 && (effectiveDashTab === 'charts' || effectiveDashTab === 'all') && (
      <section className="space-y-4">
        <div className={chartGridClass}>
          {sec.chart_daily_revenue && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-slate-900">Pendapatan Harian</h4>
              <span className="text-[11px] font-medium text-teal-700 bg-teal-50 px-2 py-0.5 rounded">30 Hari</span>
            </div>
            <div className="h-60">
              {charts.dailyRevenue?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={charts.dailyRevenue}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => formatDateID(v).slice(0, 5)} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <Tooltip formatter={(v: any) => formatRp(v)} labelFormatter={(l) => formatDateID(String(l ?? ''))} />
                    <Area type="monotone" dataKey="total" name="Penerimaan Bersih" stroke="#0D9488" strokeWidth={2} fill="#CCFBF1" />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Belum ada penerimaan tercatat dalam 30 hari terakhir.
                </div>
              )}
            </div>
          </div>
          )}

          {sec.chart_monthly_pnl && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-slate-900">Pendapatan, Pengeluaran & Laba/Rugi</h4>
              <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">Bulanan</span>
            </div>
            <div className="h-60">
              {charts.monthlySeries?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.monthlySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v / 1000000)}jt`} />
                    <Tooltip formatter={(v: any) => formatRp(v)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="revenue" name="Pendapatan" fill="#2563EB" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Pengeluaran" fill="#E11D48" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="profit" name="Laba/Rugi" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Belum ada histori jurnal bulanan.
                </div>
              )}
            </div>
          </div>
          )}

          {sec.chart_payment_methods && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-slate-900">Metode Pembayaran</h4>
              <span className="text-[11px] font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded">Dana Bersih</span>
            </div>
            <div className="h-60">
              {charts.paymentMethodComparison?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.paymentMethodComparison} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <YAxis type="category" dataKey="method_name" width={105} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: any) => formatRp(v)} />
                    <Bar dataKey="net" name="Dana Bersih" radius={[0, 4, 4, 0]}>
                      {charts.paymentMethodComparison.map((_: any, idx: number) => (
                        <Cell key={idx} fill={METHOD_COLORS[idx % METHOD_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Belum ada transaksi pembayaran terverifikasi.
                </div>
              )}
            </div>
          </div>
          )}

          {sec.chart_ar_aging && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-semibold text-slate-900">Pelunasan ({formattedMonthLabel})</h4>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paidRatioData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={70}
                    >
                      <Cell fill="#10B981" />
                      <Cell fill="#FB7185" />
                    </Pie>
                    <Tooltip formatter={(v: any) => formatRp(v)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-semibold text-slate-900">Umur Piutang</h4>
                <span className="text-[11px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded">Aktif</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={arChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                    <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <Tooltip formatter={(v: any) => formatRp(v)} />
                    <Bar dataKey="value" name="Piutang" radius={[4, 4, 0, 0]}>
                      {arChartData.map((_, idx) => (
                        <Cell key={idx} fill={AR_COLORS[idx % AR_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          )}
        </div>

        {sec.chart_customer_growth && charts.customerGrowth?.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-slate-900">Pertumbuhan Pelanggan Baru</h4>
              <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">Bulanan</span>
            </div>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={charts.customerGrowth}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Line type="monotone" dataKey="new_customers" name="Pelanggan Baru" stroke="#4F46E5" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
      )}

      {/* SEKSI 3: PEMANTAUAN OPERASIONAL & PERINGATAN */}
      {showSeksi3 && (effectiveDashTab === 'activity' || effectiveDashTab === 'all') && (
      <section className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Peringatan Selisih Keuangan & Transaksi Belum Cocok */}
          {sec.table_alerts && (
          <div className="bg-white border border-amber-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-amber-950">Peringatan Selisih & Belum Cocok</h4>
                  <p className="text-xs text-amber-800/80">Transaksi Tripay butuh verifikasi atau selisih biaya</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('reconciliation')}
                className="text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap shrink-0"
              >
                Buka Rekonsiliasi
              </button>
            </div>
            <div className="p-5">
              {tables.discrepancyAlerts?.length ? (
                <div className="divide-y divide-slate-100">
                  {tables.discrepancyAlerts.slice(0, 6).map((a: any, idx: number) => (
                    <div key={idx} className="py-2.5 flex items-start gap-2.5">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          a.severity === 'TINGGI' ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-900 truncate">{a.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{a.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-emerald-700 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Tidak ada selisih keuangan atau transaksi bermasalah saat ini.
                </div>
              )}
            </div>
          </div>
          )}

          {/* Pembayaran Terbaru */}
          {sec.table_latest_payments && (
          <div className="bg-white border border-emerald-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <CreditCard className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-emerald-950">Pembayaran Terbaru</h4>
                  <p className="text-xs text-emerald-800/80">Gabungan pembayaran Tripay & pembayaran manual</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('transactions', { subTab: 'log' })}
                className="text-xs font-semibold text-emerald-900 hover:underline whitespace-nowrap shrink-0"
              >
                Lihat Semua Log
              </button>
            </div>
            <div className="p-5">
              {tables.latestPayments?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 font-medium">Sumber / Ref</th>
                        <th className="py-2 font-medium">Pelanggan</th>
                        <th className="py-2 font-medium">Tanggal</th>
                        <th className="py-2 font-medium text-right">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tables.latestPayments.slice(0, 6).map((p: any, idx: number) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-2 font-mono text-slate-700">
                            <span className={p.source === 'Tripay' ? 'text-blue-700 font-semibold' : 'text-teal-700 font-semibold'}>
                              {p.source}
                            </span>{' '}
                            · {p.ref_code}
                          </td>
                          <td className="py-2 text-slate-900 truncate max-w-[140px]">{p.customer_name}</td>
                          <td className="py-2 text-slate-500 tabular-nums">{formatDateID(p.pay_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRp(p.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">Belum ada pembayaran tercatat.</div>
              )}
            </div>
          </div>
          )}

          {/* Tagihan Belum Lunas */}
          {sec.table_unpaid_invoices && (
          <div className="bg-white border border-rose-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-50/70 border-b border-rose-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-rose-950">Tagihan Belum Lunas</h4>
                  <p className="text-xs text-rose-800/80">Daftar piutang jatuh tempo terdekat</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('invoices')}
                className="text-xs font-semibold text-rose-900 hover:underline whitespace-nowrap shrink-0"
              >
                Kelola Tagihan
              </button>
            </div>
            <div className="p-5">
              {tables.unpaidInvoices?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 font-medium">Invoice</th>
                        <th className="py-2 font-medium">Pelanggan</th>
                        <th className="py-2 font-medium">Jatuh Tempo</th>
                        <th className="py-2 font-medium text-right">Sisa Tagihan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tables.unpaidInvoices.slice(0, 6).map((inv: any) => (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="py-2 font-mono text-slate-900">{inv.invoice_number}</td>
                          <td className="py-2 text-slate-700 truncate max-w-[140px]">{inv.customer_name_snapshot}</td>
                          <td className="py-2 text-slate-500 tabular-nums">{formatDateID(inv.due_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-rose-700 tabular-nums">
                            {formatRp(inv.remaining_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">Tidak ada tagihan tertunggak.</div>
              )}
            </div>
          </div>
          )}

          {/* Pengeluaran Terbaru */}
          {sec.table_latest_expenses && (
          <div className="bg-white border border-indigo-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-50/70 border-b border-indigo-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Receipt className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-indigo-950">Pengeluaran Terbaru</h4>
                  <p className="text-xs text-indigo-800/80">Biaya operasional dan pembelian aset tetap</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('expenses')}
                className="text-xs font-semibold text-indigo-900 hover:underline whitespace-nowrap shrink-0"
              >
                Kelola Biaya
              </button>
            </div>
            <div className="p-5">
              {tables.latestExpenses?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 font-medium">Kategori</th>
                        <th className="py-2 font-medium">Keterangan</th>
                        <th className="py-2 font-medium">Tanggal</th>
                        <th className="py-2 font-medium text-right">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tables.latestExpenses.slice(0, 6).map((e: any) => (
                        <tr key={e.id} className="hover:bg-slate-50">
                          <td className="py-2 font-medium text-slate-900">{e.category_name}</td>
                          <td className="py-2 text-slate-600 truncate max-w-[150px]">{e.description}</td>
                          <td className="py-2 text-slate-500 tabular-nums">{formatDateID(e.transaction_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-rose-700 tabular-nums">
                            {formatRp(e.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">Belum ada pengeluaran tercatat.</div>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Transaksi Tripay Terbaru */}
        {sec.table_latest_tripay && (
        <div className="bg-white border border-sky-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-sky-50/70 border-b border-sky-200 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-sky-950">Transaksi Tripay Terbaru</h4>
              <p className="text-xs text-sky-800/80">Pembacaan read-only dari merchant Tripay beserta rincian biaya merchant & dana bersih</p>
            </div>
            <button
              onClick={() => onNavigate('transactions', { subTab: 'tripay' })}
              className="text-xs font-semibold text-sky-900 hover:underline whitespace-nowrap shrink-0"
            >
              Buka Transaksi Tripay
            </button>
          </div>
          <div className="p-5">
            {tables.latestTripay?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Reference</th>
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Merchant Ref</th>
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Pelanggan</th>
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Metode</th>
                      <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Nominal</th>
                      <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Biaya Merchant</th>
                      <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Dana Bersih</th>
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Status Tripay</th>
                      <th className="px-3 py-2.5 font-medium whitespace-nowrap">Rekonsiliasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tables.latestTripay.map((t: any) => (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono text-slate-900 whitespace-nowrap">{t.reference}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{t.merchant_ref || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-900 whitespace-nowrap">{t.customer_name}</td>
                        <td className="px-3 py-2.5 font-medium text-blue-700 whitespace-nowrap">{t.payment_name}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{formatRp(t.amount)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">{formatRp(t.fee_merchant)}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatRp(t.amount_received)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className={`font-semibold ${t.status === 'PAID' ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {t.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                          {t.reconciliation_status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                Belum ada transaksi Tripay tersinkronisasi. Hubungkan API Key Tripay atau import CSV Tripay.
              </div>
            )}
          </div>
        </div>
        )}
      </section>
      )}
    </div>
  );
}
