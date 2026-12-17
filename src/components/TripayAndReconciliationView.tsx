import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  formatBillingPeriodID,
  formatDateID,
  formatDateTimeID,
  formatRp,
  getJakartaMonthStartYmd,
  getJakartaTodayYmd,
  parseSpreadsheetFile,
} from '../lib/api.ts';
import PaginationBar from './PaginationBar.tsx';
import RowActionsMenu from './RowActionsMenu.tsx';
import SearchableCustomerSelect from './SearchableCustomerSelect.tsx';

interface TripayAndReconciliationViewProps {
  initialSubTab?: 'tripay' | 'reconciliation';
  initialSearch?: string;
  navNonce?: number;
  canManageTripay: boolean;
  canReconcile: boolean;
  appearance?: AppearanceConfig;
}

const RECON_LABELS: Record<string, string> = {
  NEEDS_ACTION: 'Butuh Tindakan',
  ALL: 'Semua',
  UNIDENTIFIED: 'Belum Teridentifikasi',
  UNDERPAID: 'Pembayaran Kurang',
  OVERPAID: 'Pembayaran Berlebih',
  DUPLICATE: 'Transaksi Duplikat',
  NEEDS_VERIFICATION: 'Perlu Verifikasi',
  AUTO_MATCHED: 'Cocok Otomatis',
  MANUAL_MATCHED: 'Cocok Manual',
  PENDING_PAYMENT: 'Belum Dibayar / Pending',
};

const isActionableRecon = (t: any) =>
  (t.status === 'PAID' && !t.journal_id) ||
  ['UNIDENTIFIED', 'UNDERPAID', 'OVERPAID', 'DUPLICATE', 'NEEDS_VERIFICATION'].includes(t.reconciliation_status);

export default function TripayAndReconciliationView({
  initialSubTab = 'tripay',
  initialSearch,
  navNonce,
  canManageTripay,
  canReconcile,
  appearance,
}: TripayAndReconciliationViewProps) {
  const modeView: 'tripay' | 'reconciliation' = initialSubTab === 'reconciliation' ? 'reconciliation' : 'tripay';

  // Tripay Config & Sync
  const [config, setConfig] = useState<any>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [envInput, setEnvInput] = useState<'production' | 'sandbox'>('production');
  const [pollingEnabled, setPollingEnabled] = useState(false);
  const [pollingIntervalValue, setPollingIntervalValue] = useState('5');
  const [pollingIntervalUnit, setPollingIntervalUnit] = useState<'minutes' | 'hours'>('minutes');
  const [pollingScope, setPollingScope] = useState<'LAST_2_DAYS' | 'TODAY' | 'FROM_START_DATE'>('LAST_2_DAYS');
  const [cutoffStartDate, setCutoffStartDate] = useState('');
  const [syncRangeStart, setSyncRangeStart] = useState(() => getJakartaMonthStartYmd());
  const [syncRangeEnd, setSyncRangeEnd] = useState(() => getJakartaTodayYmd());
  const [connStatus, setConnStatus] = useState<any>(null);
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [syncLoading, setSyncLoading] = useState(false);
  const [prunePreview, setPrunePreview] = useState<any>(null);
  const [pruneSaveRule, setPruneSaveRule] = useState(true);
  const [pruneLoading, setPruneLoading] = useState(false);

  // Settlement modal (Clearing Tripay -> Bank) + History
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [clearingBalance, setClearingBalance] = useState<number>(0);
  const [coaBanks, setCoaBanks] = useState<any[]>([]);
  const [coaExpenses, setCoaExpenses] = useState<any[]>([]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [settleForm, setSettleForm] = useState({
    bank_coa_id: '',
    amount: '',
    withdrawal_fee: '0',
    fee_coa_id: '',
    settlement_date: getJakartaTodayYmd(),
    reference_code: '',
    notes: '',
  });

  // Reconciliation queue
  const [reconFilter, setReconFilter] = useState('NEEDS_ACTION');
  const [reconPeriod, setReconPeriod] = useState('ALL');
  const [reconSearch, setReconSearch] = useState('');
  const [reconPage, setReconPage] = useState(1);
  const [reconPageSize, setReconPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));
  const [reconData, setReconData] = useState<any>({ counts: [], transactions: [], history: [] });
  const [rerunningRecon, setRerunningRecon] = useState(false);
  const [confirmTx, setConfirmTx] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [confirmInvoiceIds, setConfirmInvoiceIds] = useState<number[]>([]);
  const [confirmCustomerId, setConfirmCustomerId] = useState('');
  const [confirmInvoiceSearch, setConfirmInvoiceSearch] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (navNonce && initialSearch !== undefined) {
      setReconSearch(initialSearch);
      setReconFilter('ALL');
      setReconPage(1);
    }
  }, [navNonce, initialSearch]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowSettleModal(false);
      setConfirmTx(null);
      setPrunePreview(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadAll = async () => {
    try {
      if (modeView === 'reconciliation') {
        const reconRes = await apiFetch('/api/reconciliation/queue');
        setReconData(reconRes);
        return;
      }

      const [cfgRes, logsRes, settleRes, coaRes, billingSummaryRes] = await Promise.all([
        apiFetch('/api/tripay/config'),
        apiFetch('/api/tripay/sync-logs'),
        apiFetch('/api/tripay/settlements'),
        apiFetch('/api/coa'),
        apiFetch('/api/reports/tripay-billing'),
      ]);

      setConfig(cfgRes);
      setEnvInput(cfgRes.env);
      setPollingEnabled(cfgRes.pollingEnabled);
      const loadedMinutes = Number(cfgRes.pollingMinutes || 5);
      if (loadedMinutes >= 60 && loadedMinutes % 60 === 0) {
        setPollingIntervalUnit('hours');
        setPollingIntervalValue(String(loadedMinutes / 60));
      } else {
        setPollingIntervalUnit('minutes');
        setPollingIntervalValue(String(loadedMinutes));
      }
      setPollingScope(cfgRes.pollingScope || 'LAST_2_DAYS');
      setCutoffStartDate(cfgRes.syncStartDate || '');
      if (!config) {
        if (cfgRes.syncStartDate) setSyncRangeStart(cfgRes.syncStartDate);
        if (cfgRes.syncEndDate) setSyncRangeEnd(cfgRes.syncEndDate);
      }
      setSyncLogs(Array.isArray(logsRes) ? logsRes : []);
      setSettlements(Array.isArray(settleRes) ? settleRes : []);
      setClearingBalance(Number(billingSummaryRes?.summary?.saldo_clearing_tripay || 0));

      setCoaBanks(
        coaRes.filter(
          (c: any) =>
            ['1101', '1102', '1103', '1104'].includes(c.code) ||
            (c.category === 'ASET' && c.code.startsWith('110') && c.code !== '1105'),
        ),
      );
      const expenseCoas = coaRes.filter((c: any) => c.category === 'BEBAN' && c.is_active);
      setCoaExpenses(expenseCoas);
      const defaultFeeCoa =
        expenseCoas.find((c: any) => c.code === '5109') ||
        expenseCoas.find((c: any) => c.code === '5106') ||
        expenseCoas[0];
      setSettleForm((prev) => ({
        ...prev,
        fee_coa_id: prev.fee_coa_id || (defaultFeeCoa ? String(defaultFeeCoa.id) : ''),
      }));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const openConfirmModal = async (t: any) => {
    setConfirmTx(t);
    setConfirmInvoiceIds(t.matched_invoice_id ? [Number(t.matched_invoice_id)] : []);
    setConfirmCustomerId(t.matched_customer_id ? String(t.matched_customer_id) : '');
    setConfirmInvoiceSearch('');
    setConfirmNotes('');
    if (invoices.length === 0 || customers.length === 0) {
      try {
        const [invRes, custRes] = await Promise.all([apiFetch('/api/invoices'), apiFetch('/api/customers')]);
        setInvoices((invRes || []).filter((i: any) => i.status !== 'Dibatalkan'));
        setCustomers(custRes || []);
      } catch (err: any) {
        setFeedback({ type: 'err', text: err.message });
      }
    }
  };

  useEffect(() => {
    loadAll();
  }, [modeView]);

  const formatPollingIntervalLabel = (mins: number) => {
    const m = Math.max(1, Math.round(Number(mins || 5)));
    if (m >= 60 && m % 60 === 0) return `${m / 60} jam`;
    if (m > 60) return `${Math.floor(m / 60)} jam ${m % 60} mnt`;
    return `${m} mnt`;
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const rawVal = Number(pollingIntervalValue);
    if (!Number.isFinite(rawVal) || rawVal < 1) {
      setFeedback({ type: 'err', text: 'Interval polling minimal 1.' });
      return;
    }
    const computedMinutes =
      pollingIntervalUnit === 'hours' ? Math.round(rawVal * 60) : Math.round(rawVal);
    if (computedMinutes < 1 || computedMinutes > 10080) {
      setFeedback({
        type: 'err',
        text: 'Interval polling harus antara 1 menit hingga 168 jam (10.080 menit).',
      });
      return;
    }
    try {
      await apiFetch('/api/tripay/config', {
        method: 'POST',
        body: JSON.stringify({
          apiKey: apiKeyInput || undefined,
          env: envInput,
          pollingEnabled,
          pollingMinutes: computedMinutes,
          pollingScope,
          periodDays: 30,
          syncStartDate: cutoffStartDate || '',
          syncEndDate: '',
        }),
      });
      setApiKeyInput('');
      setFeedback({
        type: 'ok',
        text: 'Pengaturan API, batas awal pembukuan & polling otomatis Tripay berhasil disimpan.',
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleTestConnection = async () => {
    setFeedback(null);
    try {
      const res = await apiFetch('/api/tripay/test', {
        method: 'POST',
        body: JSON.stringify({
          apiKey: apiKeyInput.trim() || undefined,
          env: envInput,
        }),
      });
      setConnStatus(res);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSyncNow = async () => {
    setSyncLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/tripay/sync', {
        method: 'POST',
        body: JSON.stringify({
          mode: syncRangeStart || syncRangeEnd ? 'MANUAL_RETRY' : 'INCREMENTAL',
          periodDays: 30,
          startDate: syncRangeStart || undefined,
          endDate: syncRangeEnd || undefined,
        }),
      });
      setFeedback({
        type: 'ok',
        text: `Sinkronisasi periode ${res.periodStart} s/d ${res.periodEnd} selesai: ${res.totalFetched} transaksi dibaca, ${res.newInserted} baru, ${res.updatedCount} diperbarui, ${res.skippedDuplicates} duplikat dilewati.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSyncLoading(false);
    }
  };

  const handleOpenPrunePreview = async () => {
    setFeedback(null);
    try {
      const qs = new URLSearchParams();
      if (syncRangeStart) qs.set('startDate', syncRangeStart);
      if (syncRangeEnd) qs.set('endDate', syncRangeEnd);
      const preview = await apiFetch(`/api/tripay/prune-preview?${qs.toString()}`);
      setPrunePreview(preview);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleConfirmPrune = async () => {
    setPruneLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/tripay/prune', {
        method: 'POST',
        body: JSON.stringify({
          startDate: syncRangeStart || undefined,
          endDate: syncRangeEnd || undefined,
          saveRule: pruneSaveRule,
        }),
      });
      setPrunePreview(null);
      setFeedback({
        type: 'ok',
        text: `Pembersihan selesai: ${res.deletedCount} transaksi Tripay di luar periode (${formatRp(res.deletedNet)} bersih) dihapus, ${res.revertedInvoicesCount} status invoice diperbarui.${res.blockedCount > 0 ? ` (${res.blockedCount} dilewati karena deposit terpakai).` : ''}`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setPruneLoading(false);
    }
  };

  const applySyncPreset = (preset: 'TODAY' | '2D' | '7D' | 'MONTH' | '3M' | 'CUTOFF') => {
    const today = getJakartaTodayYmd();
    const shiftJakarta = (days: number) => {
      const [y, m, d] = today.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + days));
      return dt.toISOString().slice(0, 10);
    };
    if (preset === 'TODAY') {
      setSyncRangeStart(today);
      setSyncRangeEnd(today);
    } else if (preset === '2D') {
      setSyncRangeStart(shiftJakarta(-1));
      setSyncRangeEnd(today);
    } else if (preset === '7D') {
      setSyncRangeStart(shiftJakarta(-6));
      setSyncRangeEnd(today);
    } else if (preset === '3M') {
      setSyncRangeStart(shiftJakarta(-90));
      setSyncRangeEnd(today);
    } else if (preset === 'CUTOFF' && (cutoffStartDate || config?.syncStartDate)) {
      setSyncRangeStart(cutoffStartDate || config?.syncStartDate);
      setSyncRangeEnd(today);
    } else {
      setSyncRangeStart(`${today.slice(0, 7)}-01`);
      setSyncRangeEnd(today);
    }
  };

  const handleImportTripayCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = await apiFetch('/api/tripay/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setFeedback({
        type: 'ok',
        text: `Import manual transaksi Tripay selesai: ${res.inserted} baru, ${res.updated} diperbarui, ${res.skipped} duplikat dilewati.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      e.target.value = '';
    }
  };

  const handleSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/tripay/settlement', {
        method: 'POST',
        body: JSON.stringify({
          ...settleForm,
          bank_coa_id: Number(settleForm.bank_coa_id),
          amount: Number(settleForm.amount),
          withdrawal_fee: Number(settleForm.withdrawal_fee || 0),
          fee_coa_id: settleForm.fee_coa_id ? Number(settleForm.fee_coa_id) : null,
        }),
      });
      setShowSettleModal(false);
      setSettleForm((prev) => ({
        ...prev,
        amount: '',
        withdrawal_fee: '0',
        reference_code: '',
        notes: '',
      }));
      setFeedback({
        type: 'ok',
        text: `Settlement dana Tripay ke bank dibukukan (Masuk Bank Bersih: ${formatRp(res.net_to_bank)}, Biaya Penarikan: ${formatRp(res.withdrawal_fee)}).`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRerunAutoReconcile = async () => {
    if (rerunningRecon) return;
    setRerunningRecon(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/reconciliation/re-run', { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `Pencocokan otomatis selesai: ${res.matchedCount} transaksi cocok & terposting, ${res.stillPendingCount} masih butuh tindakan manual.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setRerunningRecon(false);
    }
  };

  const handleManualConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTx) return;
    try {
      const res = await apiFetch(`/api/reconciliation/${confirmTx.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          invoice_ids: confirmInvoiceIds,
          invoice_id: confirmInvoiceIds.length > 0 ? confirmInvoiceIds[0] : null,
          customer_id: confirmCustomerId ? Number(confirmCustomerId) : null,
          notes: confirmNotes,
        }),
      });
      setConfirmTx(null);
      setConfirmInvoiceSearch('');
      setFeedback({
        type: 'ok',
        text: `Rekonsiliasi manual selesai (${res.reconciliationStatus}), Jurnal #${res.journalId} terbuat.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleFlagStatus = async (txId: number, status: string) => {
    try {
      await apiFetch(`/api/reconciliation/${txId}/mark-status`, {
        method: 'POST',
        body: JSON.stringify({ status, notes: `Ditandai manual sebagai ${status}` }),
      });
      setFeedback({ type: 'ok', text: `Status rekonsiliasi diperbarui menjadi ${status}.` });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const allReconTx = useMemo(() => {
    const list = Array.isArray(reconData.transactions) ? [...reconData.transactions] : [];
    const parseMs = (raw: unknown) => {
      const s = String(raw || '').trim();
      if (!s) return 0;
      const norm = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
      const ms = Date.parse(norm);
      return Number.isFinite(ms) ? ms : 0;
    };
    list.sort((a: any, b: any) => {
      const bMs = parseMs(b.paid_time) || parseMs(b.created_time) || parseMs(b.created_at);
      const aMs = parseMs(a.paid_time) || parseMs(a.created_time) || parseMs(a.created_at);
      if (bMs !== aMs) return bMs - aMs;
      return Number(b.id || 0) - Number(a.id || 0);
    });
    return list;
  }, [reconData.transactions]);
  const getTxJakartaYm = (t: any): string => {
    const raw = String(t.paid_time || t.created_time || t.created_at || '').trim();
    if (!raw) return '';
    if (/^\d{4}-\d{2}/.test(raw) && !raw.includes('T')) return raw.slice(0, 7);
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw.slice(0, 7);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).format(dt);
  };

  const availableReconMonths = useMemo(() => {
    const countsMap = new Map<string, number>();
    for (const t of allReconTx) {
      const ym = getTxJakartaYm(t);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        countsMap.set(ym, (countsMap.get(ym) || 0) + 1);
      }
    }
    return Array.from(countsMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ym, count]) => ({ ym, count }));
  }, [allReconTx]);

  const monthScopedReconTx = useMemo(() => {
    if (reconPeriod === 'ALL') return allReconTx;
    return allReconTx.filter((t: any) => getTxJakartaYm(t) === reconPeriod);
  }, [allReconTx, reconPeriod]);

  const actionableCount = useMemo(() => monthScopedReconTx.filter(isActionableRecon).length, [monthScopedReconTx]);
  const countByStatus = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of monthScopedReconTx) {
      const st = String(t.reconciliation_status || '');
      map.set(st, (map.get(st) || 0) + 1);
    }
    return map;
  }, [monthScopedReconTx]);

  const filteredReconTx = useMemo(() => {
    const byStatus =
      reconFilter === 'NEEDS_ACTION'
        ? monthScopedReconTx.filter(isActionableRecon)
        : reconFilter === 'ALL'
        ? monthScopedReconTx
        : monthScopedReconTx.filter((t: any) => t.reconciliation_status === reconFilter);
    const q = reconSearch.trim().toLowerCase();
    if (!q) return byStatus;
    return byStatus.filter((t: any) => {
      const hay = `${t.reference || ''} ${t.merchant_ref || ''} ${t.customer_name || ''} ${t.matched_invoice_number || ''} ${t.matched_customer_name || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [monthScopedReconTx, reconFilter, reconSearch]);

  const pagedReconTx = useMemo(
    () => filteredReconTx.slice((reconPage - 1) * reconPageSize, reconPage * reconPageSize),
    [filteredReconTx, reconPage, reconPageSize],
  );

  return (
    <div className="space-y-5">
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

      {/* ==================== MODE 1: INTEGRASI & SETTLEMENT TRIPAY ==================== */}
      {modeView === 'tripay' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Integrasi & Settlement Tripay</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pengaturan API Tripay (read-only), penarikan periode transaksi, dan pencairan saldo ke rekening bank. Daftar transaksi Tripay lengkap tersedia di menu Transaksi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    syncLogs[0]?.status === 'ERROR'
                      ? 'bg-red-500'
                      : syncLogs[0]?.status === 'SUCCESS'
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                  }`}
                />
                <span className="text-slate-600">
                  Sinkron Terakhir:{' '}
                  <strong className="text-slate-900">
                    {syncLogs[0]?.started_at ? formatDateTimeID(syncLogs[0].started_at) : 'Belum pernah'}
                  </strong>
                  {syncLogs[0] && (
                    <span className="text-slate-500">
                      {' '}
                      ({syncLogs[0].status} · +{syncLogs[0].new_inserted || 0} baru)
                    </span>
                  )}
                </span>
              </div>
              <div className="px-4 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs">
                <span className="text-indigo-700">Saldo Clearing Tripay (1105): </span>
                <strong className="font-mono text-sm text-indigo-950 tabular-nums">{formatRp(clearingBalance)}</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Koneksi API & Polling */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Koneksi API Tripay</h3>
                <span
                  className={`text-xs font-medium flex items-center gap-1 ${
                    config?.hasApiKey ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {config?.hasApiKey ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {config?.hasApiKey ? 'Terkonfigurasi' : 'Belum Terhubung'}
                </span>
              </div>

              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                <div>
                  Kunci: {config?.hasApiKey ? `${config.maskedApiKey} (${config.keySource})` : 'Belum ada API Key'}
                </div>
                <div>
                  Mode: <strong className="text-slate-900">{config?.env?.toUpperCase()}</strong>
                </div>
                <div>
                  Batas Awal (Cut-Off):{' '}
                  <strong className="text-slate-900">
                    {config?.syncStartDate ? `Mulai ${formatDateID(config.syncStartDate)}` : 'Belum ditentukan'}
                  </strong>
                </div>
                <div>
                  Polling Otomatis:{' '}
                  <strong className="text-slate-900">
                    {config?.pollingEnabled
                      ? `${
                          config?.pollingScope === 'TODAY'
                            ? 'Khusus Hari Ini'
                            : config?.pollingScope === 'FROM_START_DATE'
                            ? 'Sejak Batas Awal – Hari Ini'
                            : '2 Hari Terakhir (Kemarin – Hari Ini)'
                        } · tiap ${formatPollingIntervalLabel(config?.pollingMinutes || 5)}`
                      : 'Nonaktif'}
                  </strong>
                </div>
              </div>

              {canManageTripay && (
                <form onSubmit={handleSaveConfig} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      API Key Tripay {config?.hasApiKey ? '(kosongkan jika tidak diubah)' : ''}
                    </label>
                    <input
                      type="password"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder="Masukkan API Key merchant Tripay..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Lingkungan</label>
                      <select
                        value={envInput}
                        onChange={(e) => setEnvInput(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="production">Production</option>
                        <option value="sandbox">Sandbox</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Interval Polling</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={pollingIntervalUnit === 'hours' ? 168 : 10080}
                          step={1}
                          required
                          value={pollingIntervalValue}
                          onChange={(e) => setPollingIntervalValue(e.target.value)}
                          placeholder={pollingIntervalUnit === 'hours' ? 'Mis. 1' : 'Mis. 5'}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                        />
                        <select
                          value={pollingIntervalUnit}
                          onChange={(e) => {
                            const nextUnit = e.target.value as 'minutes' | 'hours';
                            const num = Number(pollingIntervalValue);
                            if (Number.isFinite(num) && num > 0) {
                              if (
                                nextUnit === 'hours' &&
                                pollingIntervalUnit === 'minutes' &&
                                num >= 60 &&
                                num % 60 === 0
                              ) {
                                setPollingIntervalValue(String(num / 60));
                              } else if (nextUnit === 'minutes' && pollingIntervalUnit === 'hours') {
                                setPollingIntervalValue(String(Math.round(num * 60)));
                              }
                            }
                            setPollingIntervalUnit(nextUnit);
                          }}
                          className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white shrink-0"
                        >
                          <option value="minutes">Menit</option>
                          <option value="hours">Jam</option>
                        </select>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {(() => {
                          const n = Number(pollingIntervalValue);
                          if (!Number.isFinite(n) || n < 1) return 'Minimal 1 menit, maksimal 168 jam';
                          const totalM =
                            pollingIntervalUnit === 'hours' ? Math.round(n * 60) : Math.round(n);
                          return `Berjalan setiap ${formatPollingIntervalLabel(totalM)} (${totalM} menit)`;
                        })()}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Batas Awal Pembukuan</label>
                      <input
                        type="date"
                        value={cutoffStartDate}
                        onChange={(e) => setCutoffStartDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Cakupan Polling Otomatis</label>
                      <select
                        value={pollingScope}
                        onChange={(e) => setPollingScope(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="LAST_2_DAYS">2 Hari Terakhir (Disarankan)</option>
                        <option value="TODAY">Khusus Hari Ini Saja</option>
                        <option value="FROM_START_DATE">Sejak Batas Awal – Hari Ini</option>
                      </select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={pollingEnabled}
                      onChange={(e) => setPollingEnabled(e.target.checked)}
                    />
                    Aktifkan Polling Otomatis (selalu maju mengikuti hari ini)
                  </label>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      className="flex-1 py-2 px-3 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                    >
                      Simpan Pengaturan
                    </button>
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      className="py-2 px-3 border border-slate-200 text-xs font-medium rounded-lg hover:bg-slate-50"
                    >
                      Uji Koneksi
                    </button>
                  </div>
                </form>
              )}

              {connStatus && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    connStatus.connected
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <div className="font-semibold">{connStatus.status}</div>
                  <div className="mt-0.5">{connStatus.message}</div>
                </div>
              )}

              <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg p-2.5 leading-relaxed">
                <strong>Pola Disarankan:</strong> Tarik data awal (mis. 1 Des – Hari Ini) lewat tombol{' '}
                <strong>Sinkron Sekarang</strong>, lalu aktifkan Polling Otomatis mode{' '}
                <strong>2 Hari Terakhir</strong> atau <strong>Khusus Hari Ini</strong> agar transaksi baru masuk berkala
                tanpa mengganggu Callback URL billing &amp; tetap menghormati Batas Awal Pembukuan.
              </div>
            </div>

            {/* Sinkronisasi Tunggal + Log Sinkronisasi */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Tarik Data Manual &amp; Pembatasan Periode</h3>
                  <p className="text-xs text-slate-500">
                    Pilih rentang tanggal (mis. 1 Des – Hari Ini) untuk tarik data historis/manual, lalu klik Sinkron Sekarang.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canManageTripay && (
                    <button
                      type="button"
                      onClick={handleSyncNow}
                      disabled={syncLoading || !config?.hasApiKey}
                      className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncLoading ? 'animate-spin' : ''}`} />
                      {syncLoading ? 'Menyinkronkan...' : 'Sinkron Sekarang'}
                    </button>
                  )}
                  {canReconcile && (
                    <label className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      Import CSV/Excel
                      <input type="file" accept=".csv,.xlsx,.xls" onChange={handleImportTripayCsv} className="hidden" />
                    </label>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-700">Periode Baca:</span>
                  <input
                    type="date"
                    value={syncRangeStart}
                    onChange={(e) => setSyncRangeStart(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs"
                  />
                  <span className="text-slate-400">s/d</span>
                  <input
                    type="date"
                    value={syncRangeEnd}
                    onChange={(e) => setSyncRangeEnd(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applySyncPreset('TODAY')}
                      className="px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white rounded hover:bg-slate-100 whitespace-nowrap"
                    >
                      Hari Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => applySyncPreset('2D')}
                      className="px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white rounded hover:bg-slate-100 whitespace-nowrap"
                    >
                      2 Hari
                    </button>
                    <button
                      type="button"
                      onClick={() => applySyncPreset('7D')}
                      className="px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white rounded hover:bg-slate-100 whitespace-nowrap"
                    >
                      7 Hari
                    </button>
                    <button
                      type="button"
                      onClick={() => applySyncPreset('MONTH')}
                      className="px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white rounded hover:bg-slate-100 whitespace-nowrap"
                    >
                      Bulan Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => applySyncPreset('3M')}
                      className="px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white rounded hover:bg-slate-100 whitespace-nowrap"
                    >
                      3 Bulan
                    </button>
                    {(cutoffStartDate || config?.syncStartDate) && (
                      <button
                        type="button"
                        onClick={() => applySyncPreset('CUTOFF')}
                        className="px-2 py-1 text-[11px] font-medium border border-sky-200 text-sky-700 bg-sky-50 rounded hover:bg-sky-100 whitespace-nowrap"
                      >
                        Sejak Cut-Off
                      </button>
                    )}
                  </div>
                </div>
                {canManageTripay && (syncRangeStart || syncRangeEnd) && (
                  <button
                    type="button"
                    onClick={handleOpenPrunePreview}
                    className="px-2.5 py-1 text-[11px] font-medium text-rose-700 bg-white border border-rose-200 rounded-md hover:bg-rose-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                    Bersihkan di Luar Periode
                  </button>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2">Log Aktivitas Sinkronisasi</h4>
                <div className="overflow-x-auto max-h-56">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-1.5 px-2 font-medium">Waktu</th>
                        <th className="py-1.5 px-2 font-medium">Periode Dibaca</th>
                        <th className="py-1.5 px-2 font-medium">Status</th>
                        <th className="py-1.5 px-2 font-medium text-right">Dibaca</th>
                        <th className="py-1.5 px-2 font-medium text-right">Baru</th>
                        <th className="py-1.5 px-2 font-medium text-right">Duplikat</th>
                        <th className="py-1.5 px-2 font-medium">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {syncLogs.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-400">
                            Belum ada log sinkronisasi Tripay.
                          </td>
                        </tr>
                      ) : (
                        syncLogs.map((l) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-2 tabular-nums text-slate-600 whitespace-nowrap">
                              {formatDateTimeID(l.started_at)}
                            </td>
                            <td className="py-1.5 px-2 tabular-nums text-slate-600 whitespace-nowrap">
                              {l.period_start && l.period_end
                                ? `${formatDateID(l.period_start)} – ${formatDateID(l.period_end)}`
                                : '-'}
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <span
                                className={
                                  l.status === 'SUCCESS'
                                    ? 'text-emerald-700 font-medium'
                                    : l.status === 'ERROR'
                                    ? 'text-red-700 font-medium'
                                    : 'text-amber-700'
                                }
                              >
                                {l.status}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums">{l.total_fetched}</td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-emerald-700">
                              {l.new_inserted}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-500">
                              {l.skipped_duplicates}
                            </td>
                            <td className="py-1.5 px-2 text-slate-600 truncate max-w-[200px]">
                              {l.error_message || l.triggered_by}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* Riwayat Settlement Clearing Tripay -> Bank */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Riwayat Settlement Dana Tripay ke Bank</h3>
                <p className="text-xs text-slate-500">
                  Pencairan saldo Clearing Tripay (1105) ke rekening bank perusahaan beserta biaya penarikan
                </p>
              </div>
              {canReconcile && (
                <button
                  onClick={() => setShowSettleModal(true)}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Catat Settlement Bank
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                    <th className="py-2.5 px-3 font-medium">Tanggal</th>
                    <th className="py-2.5 px-3 font-medium">No. Jurnal</th>
                    <th className="py-2.5 px-3 font-medium">Rekening Bank Tujuan</th>
                    <th className="py-2.5 px-3 font-medium text-right">Dicairkan Bruto</th>
                    <th className="py-2.5 px-3 font-medium text-right">Biaya Penarikan</th>
                    <th className="py-2.5 px-3 font-medium">Akun Beban Penarikan</th>
                    <th className="py-2.5 px-3 font-medium text-right">Masuk Bank Bersih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {settlements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        Belum ada catatan settlement pencairan Tripay ke rekening bank.
                      </td>
                    </tr>
                  ) : (
                    settlements.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600">{formatDateID(s.journal_date)}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-900">{s.journal_number}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{s.bank_name}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRp(s.gross_amount)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                          {formatRp(s.withdrawal_fee)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{s.fee_account_name}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatRp(s.net_to_bank)}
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

      {/* ==================== MODE 2: REKONSILIASI TRIPAY ==================== */}
      {modeView === 'reconciliation' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Rekonsiliasi Transaksi Tripay</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Fokus pada transaksi Tripay PAID yang belum cocok otomatis, kurang/lebih bayar, atau perlu verifikasi manual.
              </p>
            </div>
            {canReconcile && (
              <button
                type="button"
                disabled={rerunningRecon}
                onClick={handleRerunAutoReconcile}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rerunningRecon ? 'animate-spin' : ''}`} />
                {rerunningRecon ? 'Mencocokkan...' : 'Cocokkan Otomatis'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg">
            {[
              { key: 'NEEDS_ACTION', label: `Butuh Tindakan (${actionableCount})` },
              { key: 'UNIDENTIFIED', label: `Belum Teridentifikasi (${countByStatus.get('UNIDENTIFIED') || 0})` },
              { key: 'UNDERPAID', label: `Bayar Kurang (${countByStatus.get('UNDERPAID') || 0})` },
              { key: 'OVERPAID', label: `Bayar Lebih (${countByStatus.get('OVERPAID') || 0})` },
              { key: 'DUPLICATE', label: `Duplikat (${countByStatus.get('DUPLICATE') || 0})` },
              { key: 'AUTO_MATCHED', label: `Cocok Otomatis (${countByStatus.get('AUTO_MATCHED') || 0})` },
              { key: 'ALL', label: `Semua (${monthScopedReconTx.length})` },
            ].map((pill) => (
              <button
                key={pill.key}
                onClick={() => {
                  setReconFilter(pill.key);
                  setReconPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  reconFilter === pill.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Antrian Rekonsiliasi: {RECON_LABELS[reconFilter] || reconFilter}
                {reconPeriod !== 'ALL' && (
                  <span className="ml-1.5 text-xs font-normal text-slate-500">
                    ({formatBillingPeriodID(reconPeriod)})
                  </span>
                )}
              </h3>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={reconPeriod}
                  onChange={(e) => {
                    setReconPeriod(e.target.value);
                    setReconPage(1);
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
                  title="Filter bulan transaksi Tripay"
                >
                  <option value="ALL">Semua Bulan ({allReconTx.length})</option>
                  {availableReconMonths.map((m) => (
                    <option key={m.ym} value={m.ym}>
                      {formatBillingPeriodID(m.ym)} ({m.count})
                    </option>
                  ))}
                </select>
                <div className="relative flex-1 sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={reconSearch}
                    onChange={(e) => {
                      setReconSearch(e.target.value);
                      setReconPage(1);
                    }}
                    placeholder="Cari ref Tripay, merchant ref, nama..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  {reconSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setReconSearch('');
                        setReconPage(1);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      title="Kosongkan pencarian"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Waktu Transaksi</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Reference / Merchant Ref</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan Tripay</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tagihan Terkait</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Dana Bersih</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status Rekonsiliasi</th>
                    <th className="py-2.5 px-3 font-medium">Catatan Audit</th>
                    {canReconcile && <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedReconTx.length === 0 ? (
                    <tr>
                      <td colSpan={canReconcile ? 8 : 7} className="py-8 text-center text-slate-400">
                        Tidak ada transaksi pada kategori {RECON_LABELS[reconFilter] || reconFilter}.
                      </td>
                    </tr>
                  ) : (
                    pagedReconTx.map((t: any) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                          <div className="font-mono text-slate-800 tabular-nums">
                            {formatDateTimeID(t.paid_time || t.created_time || t.created_at)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {t.paid_time ? 'Waktu Bayar' : 'Waktu Dibuat'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-medium text-slate-900">{t.reference}</div>
                          <div className="font-mono text-xs text-slate-500">{t.merchant_ref || '-'}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="text-slate-900 font-medium">{t.customer_name || '-'}</div>
                          <div className="text-slate-500 font-mono text-xs">{t.payment_name || t.payment_method}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {t.matched_invoice_number ? (
                            <div>
                              <span className="font-mono text-slate-900">{t.matched_invoice_number}</span>
                              <div className="text-slate-500 text-xs">{t.matched_customer_name}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">Belum terhubung</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">{formatRp(t.amount_received)}</div>
                          <div className="text-slate-500 text-xs">Gross: {formatRp(t.amount)}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                          <span
                            className={`font-medium ${
                              t.reconciliation_status === 'AUTO_MATCHED' || t.reconciliation_status === 'MANUAL_MATCHED'
                                ? 'text-emerald-700'
                                : t.reconciliation_status === 'PENDING_PAYMENT'
                                ? 'text-slate-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {RECON_LABELS[t.reconciliation_status] || t.reconciliation_status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 text-xs max-w-[240px]">
                          {t.reconciliation_notes || '-'}
                        </td>
                        {canReconcile && (
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {!t.journal_id && t.status === 'PAID' ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openConfirmModal(t)}
                                  className="px-2.5 py-1 bg-slate-900 text-white rounded-md text-[11px] font-medium hover:bg-slate-800"
                                >
                                  Cocokkan
                                </button>
                                <RowActionsMenu
                                  triggerTitle={`Tandai status ${t.reference}`}
                                  items={[
                                    {
                                      key: 'verify',
                                      label: 'Tandai Perlu Verifikasi',
                                      icon: <ShieldAlert className="w-3.5 h-3.5" />,
                                      tone: 'warning',
                                      onClick: () => handleFlagStatus(t.id, 'NEEDS_VERIFICATION'),
                                    },
                                    {
                                      key: 'unidentified',
                                      label: 'Tandai Belum Teridentifikasi',
                                      icon: <ShieldAlert className="w-3.5 h-3.5" />,
                                      onClick: () => handleFlagStatus(t.id, 'UNIDENTIFIED'),
                                    },
                                    {
                                      key: 'duplicate',
                                      label: 'Tandai Duplikat',
                                      icon: <Trash2 className="w-3.5 h-3.5" />,
                                      tone: 'danger',
                                      confirmLabel: 'Yakin tandai duplikat?',
                                      onClick: () => handleFlagStatus(t.id, 'DUPLICATE'),
                                    },
                                  ]}
                                />
                              </div>
                            ) : (
                              <span className="text-emerald-700 text-xs inline-flex items-center justify-end gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t.journal_id ? `Jurnal #${t.journal_id}` : t.status}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              total={filteredReconTx.length}
              page={reconPage}
              pageSize={reconPageSize}
              onPageChange={setReconPage}
              onPageSizeChange={setReconPageSize}
            />
          </div>

          {/* Histori Pencocokan */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Histori Pencocokan & Audit Trail Rekonsiliasi</h3>
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2 px-2 font-medium">Waktu</th>
                    <th className="py-2 px-2 font-medium">Referensi</th>
                    <th className="py-2 px-2 font-medium">Invoice / Pelanggan</th>
                    <th className="py-2 px-2 font-medium">Perubahan Status</th>
                    <th className="py-2 px-2 font-medium">Catatan</th>
                    <th className="py-2 px-2 font-medium">Petugas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reconData.history || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        Belum ada histori rekonsiliasi.
                      </td>
                    </tr>
                  ) : (
                    reconData.history.map((h: any) => (
                      <tr key={h.id}>
                        <td className="py-2 px-2 tabular-nums text-slate-500">{formatDateTimeID(h.created_at)}</td>
                        <td className="py-2 px-2 font-mono text-slate-900">
                          {h.tripay_reference || h.manual_payment_number || '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-700">
                          {h.invoice_number || '-'} · {h.customer_name || '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-700">
                          {h.previous_status} → <strong>{h.new_status}</strong>
                        </td>
                        <td className="py-2 px-2 text-slate-600">{h.notes}</td>
                        <td className="py-2 px-2 text-slate-700">{h.actor_name || 'SISTEM'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI MANUAL REKONSILIASI (MULTI-INVOICE) */}
      {confirmTx && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-2 text-slate-900">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-semibold">Konfirmasi Rekonsiliasi Manual (Multi-Invoice)</h3>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
              <div>
                Reference Tripay: <strong className="font-mono">{confirmTx.reference}</strong> · Merchant Ref:{' '}
                <strong className="font-mono">{confirmTx.merchant_ref || '-'}</strong>
              </div>
              <div>
                Nama di Tripay: <strong>{confirmTx.customer_name || '-'}</strong>
              </div>
              <div>
                Dibayar Pelanggan: <strong className="font-mono">{formatRp(confirmTx.amount)}</strong> · Dana Bersih:{' '}
                <strong className="font-mono text-emerald-700">{formatRp(confirmTx.amount_received)}</strong>
              </div>
            </div>
            <form onSubmit={handleManualConfirm} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cocokkan ke Pelanggan</label>
                <SearchableCustomerSelect
                  customers={customers}
                  value={confirmCustomerId}
                  allowEmpty
                  emptyLabel="-- Semua Pelanggan (cari berdasarkan invoice atau pilih pelanggan) --"
                  onChange={(cid) => {
                    setConfirmCustomerId(cid);
                    setConfirmInvoiceIds([]);
                  }}
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Pilih Satu atau Lebih Invoice Tujuan (Opsional)
                  </label>
                  {confirmInvoiceIds.length > 0 && (
                    <span className="text-[11px] font-mono text-blue-700">
                      {confirmInvoiceIds.length} invoice dipilih (
                      {formatRp(
                        invoices
                          .filter((x) => confirmInvoiceIds.includes(x.id))
                          .reduce((s, x) => s + Number(x.remaining_amount || 0), 0),
                      )}
                      )
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={confirmInvoiceSearch}
                  onChange={(e) => setConfirmInvoiceSearch(e.target.value)}
                  placeholder="Cari nomor invoice billing atau nama pelanggan..."
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg mb-2"
                />
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {invoices
                    .filter((i) => !confirmCustomerId || String(i.customer_id) === confirmCustomerId)
                    .filter((i) => Number(i.remaining_amount || 0) > 0 || confirmInvoiceIds.includes(i.id))
                    .filter((i) => {
                      const q = confirmInvoiceSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(i.invoice_number || '').toLowerCase().includes(q) ||
                        String(i.customer_name_snapshot || '').toLowerCase().includes(q) ||
                        String(i.billing_period || '').toLowerCase().includes(q)
                      );
                    })
                    .map((i) => {
                      const checked = confirmInvoiceIds.includes(i.id);
                      return (
                        <label
                          key={i.id}
                          className={`flex items-center justify-between px-3 py-2 text-xs cursor-pointer ${
                            checked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? confirmInvoiceIds.filter((id) => id !== i.id)
                                  : [...confirmInvoiceIds, i.id];
                                setConfirmInvoiceIds(next);
                                if (!confirmCustomerId) {
                                  setConfirmCustomerId(String(i.customer_id));
                                }
                              }}
                              className="rounded border-slate-300"
                            />
                            <span className="font-mono font-medium text-slate-900">{i.invoice_number}</span>
                            <span className="text-slate-500 truncate max-w-[140px]">{i.customer_name_snapshot}</span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatRp(i.remaining_amount)}
                          </span>
                        </label>
                      );
                    })}
                  {invoices
                    .filter((i) => !confirmCustomerId || String(i.customer_id) === confirmCustomerId)
                    .filter((i) => Number(i.remaining_amount || 0) > 0 || confirmInvoiceIds.includes(i.id))
                    .length === 0 && (
                    <div className="p-3 text-xs text-slate-400 text-center">
                      Tidak ada invoice tersisa. Pembayaran akan dicatat sebagai Saldo Deposit Pelanggan (2105).
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan Audit Trail</label>
                <input
                  type="text"
                  required
                  value={confirmNotes}
                  onChange={(e) => setConfirmNotes(e.target.value)}
                  placeholder="Alasan pencocokan manual / verifikasi bukti..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setConfirmTx(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Konfirmasi & Buat Jurnal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SETTLEMENT CLEARING TRIPAY -> BANK */}
      {showSettleModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Catat Settlement Dana Tripay ke Bank</h3>
            <p className="text-xs text-slate-500">
              Memindahkan saldo dari akun Clearing Tripay (1105) ke rekening Bank tujuan serta membebankan biaya penarikan ke akun beban yang dipilih.
            </p>
            <form onSubmit={handleSettlement} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Rekening Bank Tujuan</label>
                <select
                  required
                  value={settleForm.bank_coa_id}
                  onChange={(e) => setSettleForm({ ...settleForm, bank_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Rekening...</option>
                  {coaBanks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal Cair Bruto (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={settleForm.amount}
                    onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })}
                    placeholder="Nominal dari Clearing Tripay"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Settlement</label>
                  <input
                    type="date"
                    required
                    value={settleForm.settlement_date}
                    onChange={(e) => setSettleForm({ ...settleForm, settlement_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Biaya Penarikan / Transfer (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={settleForm.withdrawal_fee}
                    onChange={(e) => setSettleForm({ ...settleForm, withdrawal_fee: e.target.value })}
                    placeholder="0"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Dibebankan ke Akun</label>
                  <select
                    required={Number(settleForm.withdrawal_fee || 0) > 0}
                    value={settleForm.fee_coa_id}
                    onChange={(e) => setSettleForm({ ...settleForm, fee_coa_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Pilih Akun Beban --</option>
                    {coaExpenses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">Keluar dari Clearing Tripay (1105):</span>
                  <span className="font-mono tabular-nums font-medium">{formatRp(Number(settleForm.amount || 0))}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-rose-700">Biaya Penarikan:</span>
                  <span className="font-mono tabular-nums text-rose-700">
                    -{formatRp(Number(settleForm.withdrawal_fee || 0))}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold text-emerald-700">
                  <span>Dana Bersih Masuk Rekening Bank:</span>
                  <span className="font-mono tabular-nums">
                    {formatRp(Math.max(0, Number(settleForm.amount || 0) - Number(settleForm.withdrawal_fee || 0)))}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Referensi / Catatan</label>
                <input
                  type="text"
                  value={settleForm.notes}
                  onChange={(e) => setSettleForm({ ...settleForm, notes: e.target.value })}
                  placeholder="Pencairan Tripay batch..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSettleModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Bukukan Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PRATINJAU PEMBERSIHAN DATA TRIPAY DI LUAR PERIODE */}
      {prunePreview && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Bersihkan Data Tripay di Luar Periode</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Sistem akan menghapus transaksi Tripay yang berada di luar rentang{' '}
              <strong className="text-slate-900">
                {syncRangeStart ? formatDateID(syncRangeStart) : 'Awal'} s/d{' '}
                {syncRangeEnd ? formatDateID(syncRangeEnd) : 'Hari ini'}
              </strong>{' '}
              beserta jurnal rekonsiliasinya, lalu mengembalikan status invoice terkait ke kondisi sebelum pembayaran Tripay tersebut.
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-600">Transaksi di luar periode:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {prunePreview.cleanableCount} transaksi
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Nominal PAID Bruto:</span>
                <span className="font-mono tabular-nums text-slate-900">{formatRp(prunePreview.totalGross)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Dana Bersih Clearing (1105):</span>
                <span className="font-mono tabular-nums font-semibold text-rose-700">
                  {formatRp(prunePreview.totalNet)}
                </span>
              </div>
              {prunePreview.blockedCount > 0 && (
                <div className="pt-1 border-t border-slate-200 text-amber-800">
                  {prunePreview.blockedCount} transaksi tidak dapat dihapus karena saldo deposit pelanggannya sudah terpakai ke invoice lain.
                </div>
              )}
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={pruneSaveRule}
                onChange={(e) => setPruneSaveRule(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Simpan rentang tanggal ini sebagai aturan permanen agar sinkronisasi berikutnya tidak menarik data lama lagi
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPrunePreview(null)}
                disabled={pruneLoading}
                className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmPrune}
                disabled={pruneLoading || prunePreview.cleanableCount === 0}
                className="px-4 py-2 text-xs font-medium bg-rose-700 text-white rounded-lg hover:bg-rose-800 disabled:opacity-40"
              >
                {pruneLoading ? 'Membersihkan...' : `Hapus ${prunePreview.cleanableCount} Transaksi`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
