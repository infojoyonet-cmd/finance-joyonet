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
  isDarkMode?: boolean;
}

const AR_COLORS = ['#0EA5E9', '#F59E0B', '#EA580C', '#DC2626'];
const METHOD_COLORS = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#059669', '#DB2777'];

export default function DashboardView({
  onNavigate,
  appearance = DEFAULT_APPEARANCE_CONFIG,
  isDarkMode = false,
}: DashboardViewProps) {
  const currentMonth = getJakartaCurrentMonthYm();
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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
      <div className="space-y-6 animate-pulse">
        <div className="h-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
          <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-5 text-sm text-rose-700 dark:text-rose-300 flex items-center justify-between">
        <span>{error}</span>
        <button
          onClick={() => loadDashboard(month)}
          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50"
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
  const chartGridClass =
    appearance.chart_columns === 1 ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 lg:grid-cols-2 gap-6';
  const chartGridColor = isDarkMode ? '#334155' : '#E2E8F0';
  const chartTickColor = isDarkMode ? '#cbd5e1' : '#64748b';
  const chartTooltipStyle = isDarkMode
    ? { backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc', borderRadius: '0.5rem', fontSize: '12px' }
    : { backgroundColor: '#ffffff', borderColor: '#e2e8f0', color: '#0f172a', borderRadius: '0.5rem', fontSize: '12px' };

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

  const paidPctClamped = Math.max(0, Math.min(100, Number(cards.paidCompletionPct || 0)));
  const netCashFlowMonth = Number(cards.totalReceiptsMonth || 0) - Number(cards.totalExpensesMonth || 0);
  const liquidCashReady = Number(cards.totalCashAndBank || 0) - Number(cards.clearingTripayBalance || 0);
  const activeCustomerPct =
    Number(cards.totalCustomers || 0) > 0
      ? Math.round((Number(cards.activeCustomers || 0) / Number(cards.totalCustomers || 1)) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header, Kontrol Periode & Aksi Cepat */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 tracking-tight">
              {appearance.dashboard_title || 'Ringkasan Keuangan & Operasional ISP'}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2.5">
              <span>
                Periode: <strong className="text-slate-800 dark:text-slate-200">{formattedMonthLabel}</strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              {cards.isMonthLocked ? (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                  <Lock className="w-3.5 h-3.5" />
                  Tutup Buku (Terkunci)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                  <Unlock className="w-3.5 h-3.5" />
                  Periode Terbuka
                </span>
              )}
              <span className="hidden md:inline text-slate-400 dark:text-slate-500">
                · {appearance.dashboard_subtitle || 'Data terhubung langsung ke jurnal double-entry & transaksi terverifikasi'}
              </span>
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
              className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => setMonth(currentMonth)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
              >
                Bulan Ini
              </button>
            )}
            <button
              type="button"
              onClick={() => loadDashboard(month)}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
          </div>
        </div>

        {/* Bar Aksi Cepat */}
        <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mr-1">
              Aksi Cepat:
            </span>
            <button
              type="button"
              onClick={() => onNavigate('transactions', { subTab: 'manual', openModal: true })}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Catat Pembayaran Manual
            </button>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              Upload Tagihan Excel
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tripay')}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              Sinkron &amp; Settlement Tripay
            </button>
          </div>
        </div>
      </div>

      {/* Strip Antrian Perlu Tindakan (Hanya muncul bila ada item butuh perhatian) */}
      {hasAttentionQueue && (
        <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Perlu Tindak Lanjut:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {Number(cards.pendingManualCount || 0) > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('manual-payments')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-300 font-medium hover:bg-amber-100/60 dark:hover:bg-amber-900/40 inline-flex items-center gap-1.5 tabular-nums transition-colors"
              >
                <Banknote className="w-3.5 h-3.5 text-amber-600" />
                <span>{cards.pendingManualCount} Verifikasi Manual</span>
                {Number(cards.pendingManualAmount || 0) > 0 && (
                  <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                    ({formatRp(cards.pendingManualAmount)})
                  </span>
                )}
              </button>
            )}
            {Number(cards.unreconciledTripayCount || 0) > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('reconciliation')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-300 font-medium hover:bg-sky-50 dark:hover:bg-sky-900/40 inline-flex items-center gap-1.5 tabular-nums transition-colors"
              >
                <GitCompare className="w-3.5 h-3.5 text-sky-600" />
                <span>{cards.unreconciledTripayCount} Tripay Belum Cocok</span>
                {Number(cards.unreconciledTripayNet || 0) > 0 && (
                  <span className="font-mono text-[11px] text-sky-700 dark:text-sky-400">
                    ({formatRp(cards.unreconciledTripayNet)})
                  </span>
                )}
              </button>
            )}
            {Number(cards.overdueCount || 0) > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('invoices', { statusFilter: 'Terlambat' })}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-300 font-medium hover:bg-rose-50 dark:hover:bg-rose-900/40 inline-flex items-center gap-1.5 tabular-nums transition-colors"
              >
                <Clock className="w-3.5 h-3.5 text-rose-600" />
                <span>{cards.overdueCount} Tagihan Terlambat</span>
                <span className="font-mono text-[11px] text-rose-700 dark:text-rose-400">
                  ({formatRp(cards.overdueAmount)})
                </span>
              </button>
            )}
            {Number(cards.vendorPayableCount || 0) > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('expenses')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 tabular-nums transition-colors"
              >
                <Receipt className="w-3.5 h-3.5 text-slate-500" />
                <span>{cards.vendorPayableCount} Hutang Vendor</span>
                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  ({formatRp(cards.vendorPayableTotal)})
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* PANDUAN AWAL PENGGUNAAN (DISMISSIBLE) */}
      {showOnboardingCard && onboarding && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Panduan Awal Penggunaan Sistem Keuangan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Lengkapi langkah berikut agar pembukuan, saldo kas, dan penagihan berjalan akurat sejak hari pertama.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissOnboarding}
              className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1 shrink-0"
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
                    ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50 hover:border-emerald-300'
                    : 'bg-slate-50/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                    <span>{step.title}</span>
                    {step.done && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{step.desc}</p>
                </div>
                <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                  {step.done ? 'Selesai · Tinjau' : step.actionLabel}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SEKSI 1: RINGKASAN EKSEKUTIF */}
      {showSeksi1 && (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Ringkasan Keuangan &amp; Operasional
          </h3>
          <span className="text-xs text-slate-400 dark:text-slate-500">Klik kartu untuk membuka rincian</span>
        </div>

        {sec.kpi_cards && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Kartu 1: Penagihan & Pelunasan Bulan Ini */}
          <button
            onClick={() => onNavigate('invoices')}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Penagihan ({formattedMonthLabel})
              </span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 font-mono tabular-nums">
                {formatRp(cards.totalBilledMonth)}
              </div>
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">Tingkat Pelunasan</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {cards.paidCompletionPct || 0}% ({cards.paidInvoiceCountPct ?? 0}% jml)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${paidPctClamped}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Tertagih</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono truncate">
                  {formatRp(cards.paidInvoicesMonth)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Belum Dibayar</div>
                <div className="font-semibold text-rose-700 dark:text-rose-400 font-mono truncate">
                  {formatRp(cards.unpaidInvoicesMonth)}
                </div>
              </div>
            </div>
          </button>

          {/* Kartu 2: Arus Kas & Laba Bersih */}
          <button
            onClick={() => onNavigate('reports')}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Laba/Rugi &amp; Arus Kas ({formattedMonthLabel})
              </span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  Number(cards.profitLossMonth || 0) >= 0
                    ? 'text-slate-900 dark:text-slate-50'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatRp(cards.profitLossMonth)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                Arus kas bersih bulan ini:{' '}
                <strong
                  className={`font-mono ${
                    netCashFlowMonth >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {netCashFlowMonth >= 0 ? '+' : ''}
                  {formatRp(netCashFlowMonth)}
                </strong>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-0.5">
                  <ArrowUpRight className="w-3 h-3 text-emerald-600" />
                  Uang Masuk
                </div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono truncate">
                  {formatRp(cards.totalReceiptsMonth)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400 dark:text-slate-500 inline-flex items-center gap-0.5">
                  <ArrowDownRight className="w-3 h-3 text-rose-600" />
                  Pengeluaran
                </div>
                <div className="font-semibold text-rose-700 dark:text-rose-400 font-mono truncate">
                  {formatRp(cards.totalExpensesMonth)}
                </div>
              </div>
            </div>
          </button>

          {/* Kartu 3: Likuiditas Kas & Clearing Tripay */}
          <button
            onClick={() => onNavigate('reports', { reportType: 'cash-bank' })}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Likuiditas Kas &amp; Bank
              </span>
              <span className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 font-mono tabular-nums">
                {formatRp(cards.totalCashAndBank)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Akumulasi saldo aktif per hari ini
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Kas &amp; Bank Riil</div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 font-mono truncate">
                  {formatRp(liquidCashReady)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Clearing Tripay</div>
                <div className="font-semibold text-sky-700 dark:text-sky-400 font-mono truncate">
                  {formatRp(cards.clearingTripayBalance)}
                </div>
              </div>
            </div>
          </button>

          {/* Kartu 4: Basis Pelanggan */}
          <button
            onClick={() => onNavigate('customers')}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Pelanggan
              </span>
              <span className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                  {cards.totalCustomers}
                </span>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {activeCustomerPct}% Aktif
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Status layanan terdaftar
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Aktif</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">{cards.activeCustomers}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Isolir</div>
                <div className="font-semibold text-amber-700 dark:text-amber-400">{cards.isolirCustomers}</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Berhenti</div>
                <div className="font-semibold text-rose-700 dark:text-rose-400">{cards.stoppedCustomers}</div>
              </div>
            </div>
          </button>
        </div>
        )}

        {/* Baris 2: Rincian Saldo per Rekening & Kewajiban */}
        {sec.cash_breakdown && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <button
            onClick={() => onNavigate('invoices', { statusFilter: 'Terlambat' })}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              Tagihan Terlambat
            </div>
            <div className="text-sm font-bold text-rose-700 dark:text-rose-400 font-mono tabular-nums mt-1">
              {formatRp(cards.overdueAmount)}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
              {cards.overdueCount || 0} tagihan jatuh tempo
            </div>
          </button>

          <button
            onClick={() => onNavigate('expenses')}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              Hutang Vendor (2101)
            </div>
            <div className="text-sm font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums mt-1">
              {formatRp(cards.vendorPayableTotal)}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
              {cards.vendorPayableCount || 0} tagihan belum dibayar
            </div>
          </button>

          {(cards.cashBreakdown || []).map((cb: any) => (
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
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate" title={cb.name}>
                {cb.name}
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
                {formatRp(cb.balance)}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                {cb.code === '1105' ? 'Siap settlement →' : 'Buku Besar →'}
              </div>
            </button>
          ))}
        </div>
        )}
      </section>
      )}

      {/* SEKSI 2: GRAFIK KEUANGAN */}
      {showSeksi2 && (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Grafik &amp; Tren Keuangan
          </h3>
          <span className="text-xs text-slate-400 dark:text-slate-500">Periode berjalan &amp; histori 6 bulan terakhir</span>
        </div>

        <div className={chartGridClass}>
          {sec.chart_daily_revenue && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pendapatan Harian (30 Hari Terakhir)</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">Total dana bersih diterima dari Tripay &amp; pembayaran manual</p>
              </div>
            </div>
            <div className="p-5 h-72">
              {charts.dailyRevenue?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={charts.dailyRevenue}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: chartTickColor }} tickFormatter={(v) => formatDateID(v).slice(0, 5)} />
                    <YAxis tick={{ fontSize: 11, fill: chartTickColor }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(v: any) => formatRp(v)} labelFormatter={(l) => formatDateID(String(l ?? ''))} />
                    <Area type="monotone" dataKey="total" name="Penerimaan Bersih" stroke="#0D9488" strokeWidth={2} fill={isDarkMode ? 'rgba(20,184,166,0.22)' : '#CCFBF1'} />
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pendapatan, Pengeluaran &amp; Laba/Rugi Bulanan</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Perbandingan kinerja keuangan 6 bulan terakhir</p>
            </div>
            <div className="p-5 h-72">
              {charts.monthlySeries?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.monthlySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: chartTickColor }} />
                    <YAxis tick={{ fontSize: 11, fill: chartTickColor }} tickFormatter={(v) => `${Math.round(v / 1000000)}jt`} />
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(v: any) => formatRp(v)} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chartTickColor }} />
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Perbandingan Metode Pembayaran</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Dana bersih masuk berdasarkan channel Tripay, Transfer Bank, dan Tunai</p>
            </div>
            <div className="p-5 h-72">
              {charts.paymentMethodComparison?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.paymentMethodComparison} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: chartTickColor }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <YAxis type="category" dataKey="method_name" width={110} tick={{ fontSize: 11, fill: chartTickColor }} />
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(v: any) => formatRp(v)} />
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Rasio Pelunasan</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">{formattedMonthLabel}</p>
              </div>
              <div className="p-5 h-64">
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
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(v: any) => formatRp(v)} />
                    <Legend wrapperStyle={{ fontSize: 11, color: chartTickColor }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Umur Piutang</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">Distribusi piutang aktif</p>
              </div>
              <div className="p-5 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={arChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                    <XAxis dataKey="name" tick={{ fontSize: 9, fill: chartTickColor }} />
                    <YAxis tick={{ fontSize: 10, fill: chartTickColor }} tickFormatter={(v) => `${Math.round(v / 1000)}rb`} />
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(v: any) => formatRp(v)} />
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pertumbuhan Pelanggan Baru</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah penambahan pelanggan per bulan berdasarkan tanggal berlangganan</p>
            </div>
            <div className="p-5 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={charts.customerGrowth}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: chartTickColor }} />
                  <YAxis tick={{ fontSize: 11, fill: chartTickColor }} allowDecimals={false} />
                  <Tooltip contentStyle={chartTooltipStyle} />
                  <Line type="monotone" dataKey="new_customers" name="Pelanggan Baru" stroke="#4F46E5" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
      )}

      {/* SEKSI 3: PEMANTAUAN OPERASIONAL & PERINGATAN */}
      {showSeksi3 && (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pemantauan Operasional &amp; Aktivitas Terbaru
          </h3>
          <span className="text-xs text-slate-400 dark:text-slate-500">Aktivitas terbaru dan antrian verifikasi</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Peringatan Selisih Keuangan & Transaksi Belum Cocok */}
          {sec.table_alerts && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Peringatan Selisih &amp; Belum Cocok</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Transaksi Tripay butuh verifikasi atau selisih biaya</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('reconciliation')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Buka Rekonsiliasi
              </button>
            </div>
            <div className="p-5">
              {tables.discrepancyAlerts?.length ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tables.discrepancyAlerts.slice(0, 6).map((a: any, idx: number) => (
                    <div key={idx} className="py-2.5 flex items-start gap-2.5">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          a.severity === 'TINGGI' ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">{a.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{a.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Tidak ada selisih keuangan atau transaksi bermasalah saat ini.
                </div>
              )}
            </div>
          </div>
          )}

          {/* Pembayaran Terbaru */}
          {sec.table_latest_payments && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CreditCard className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pembayaran Terbaru</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Gabungan pembayaran Tripay &amp; pembayaran manual</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('transactions', { subTab: 'log' })}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Lihat Semua Log
              </button>
            </div>
            <div className="p-5">
              {tables.latestPayments?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                        <th className="py-2 font-medium">Sumber / Ref</th>
                        <th className="py-2 font-medium">Pelanggan</th>
                        <th className="py-2 font-medium">Tanggal</th>
                        <th className="py-2 font-medium text-right">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {tables.latestPayments.slice(0, 6).map((p: any, idx: number) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2 font-mono text-slate-700 dark:text-slate-300">
                            <span className={p.source === 'Tripay' ? 'text-blue-600 dark:text-blue-400 font-semibold' : 'text-teal-600 dark:text-teal-400 font-semibold'}>
                              {p.source}
                            </span>{' '}
                            · {p.ref_code}
                          </td>
                          <td className="py-2 text-slate-900 dark:text-slate-100 truncate max-w-[140px]">{p.customer_name}</td>
                          <td className="py-2 text-slate-500 dark:text-slate-400 tabular-nums">{formatDateID(p.pay_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tagihan Belum Lunas</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Daftar piutang jatuh tempo terdekat</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('invoices')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Kelola Tagihan
              </button>
            </div>
            <div className="p-5">
              {tables.unpaidInvoices?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                        <th className="py-2 font-medium">Invoice</th>
                        <th className="py-2 font-medium">Pelanggan</th>
                        <th className="py-2 font-medium">Jatuh Tempo</th>
                        <th className="py-2 font-medium text-right">Sisa Tagihan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {tables.unpaidInvoices.slice(0, 6).map((inv: any) => (
                        <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2 font-mono text-slate-900 dark:text-slate-100">{inv.invoice_number}</td>
                          <td className="py-2 text-slate-700 dark:text-slate-300 truncate max-w-[140px]">{inv.customer_name_snapshot}</td>
                          <td className="py-2 text-slate-500 dark:text-slate-400 tabular-nums">{formatDateID(inv.due_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Receipt className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pengeluaran Terbaru</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Biaya operasional dan pembelian aset tetap</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('expenses')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Kelola Biaya
              </button>
            </div>
            <div className="p-5">
              {tables.latestExpenses?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                        <th className="py-2 font-medium">Kategori</th>
                        <th className="py-2 font-medium">Keterangan</th>
                        <th className="py-2 font-medium">Tanggal</th>
                        <th className="py-2 font-medium text-right">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {tables.latestExpenses.slice(0, 6).map((e: any) => (
                        <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2 font-medium text-slate-900 dark:text-slate-100">{e.category_name}</td>
                          <td className="py-2 text-slate-600 dark:text-slate-300 truncate max-w-[150px]">{e.description}</td>
                          <td className="py-2 text-slate-500 dark:text-slate-400 tabular-nums">{formatDateID(e.transaction_date)}</td>
                          <td className="py-2 text-right font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Transaksi Tripay Terbaru</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Pembacaan read-only dari merchant Tripay beserta rincian biaya merchant &amp; dana bersih</p>
            </div>
            <button
              onClick={() => onNavigate('transactions', { subTab: 'tripay' })}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Buka Transaksi Tripay
            </button>
          </div>
          <div className="p-5">
            {tables.latestTripay?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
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
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {tables.latestTripay.map((t: any) => (
                      <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-3 py-2.5 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">{t.reference}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">{t.merchant_ref || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-900 dark:text-slate-100 whitespace-nowrap">{t.customer_name}</td>
                        <td className="px-3 py-2.5 font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">{t.payment_name}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{formatRp(t.amount)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap">{formatRp(t.fee_merchant)}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatRp(t.amount_received)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className={`font-semibold ${t.status === 'PAID' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                            {t.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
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
