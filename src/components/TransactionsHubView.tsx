import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportToExcel,
  fileToDataUrl,
  formatBillingPeriodID,
  formatBillingPeriodShortID,
  formatDateID,
  formatDateTimeID,
  formatRp,
  getJakartaCurrentAndNextMonthYms,
  getJakartaTodayYmd,
} from '../lib/api.ts';
import MultiMonthPicker from './MultiMonthPicker.tsx';
import PaginationBar from './PaginationBar.tsx';
import ProofPreviewModal, { ProofPreviewTarget } from './ProofPreviewModal.tsx';
import RowActionsMenu from './RowActionsMenu.tsx';
import SearchableCustomerSelect from './SearchableCustomerSelect.tsx';

interface TransactionsHubViewProps {
  initialSubTab?: 'all' | 'tripay' | 'manual' | 'log';
  initialSearch?: string;
  initialSourceFilter?: 'ALL' | 'TRIPAY' | 'MANUAL' | 'UNPAID';
  openManualModalOnMount?: boolean;
  navNonce?: number;
  userRole: string;
  userPermissions: Record<string, boolean>;
  appearance?: AppearanceConfig;
  onNavigate?: (tab: string, ctx?: { subTab?: string; statusFilter?: string; search?: string }) => void;
}

const formatOptionalCustCode = (code?: string | null) =>
  code && !String(code).startsWith('AUTO-') ? String(code) : '';

export default function TransactionsHubView({
  initialSubTab = 'log',
  initialSearch = '',
  initialSourceFilter = 'ALL',
  openManualModalOnMount = false,
  navNonce = 0,
  userRole,
  userPermissions,
  appearance,
  onNavigate,
}: TransactionsHubViewProps) {
  const [subTab, setSubTab] = useState<'all' | 'tripay' | 'manual' | 'log'>(initialSubTab);

  const canVerifyManual = userRole === 'SUPERADMIN' || Boolean(userPermissions.verify_manual_payments);
  const canRecordCash = userRole === 'SUPERADMIN' || Boolean(userPermissions.record_manual_cash);
  const canRecordBank = userRole === 'SUPERADMIN' || Boolean(userPermissions.record_manual_bank);
  const canReconcile = userRole === 'SUPERADMIN' || Boolean(userPermissions.reconcile_payments);
  const canManageInvoices = userRole === 'SUPERADMIN' || Boolean(userPermissions.manage_invoices);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [proofModal, setProofModal] = useState<ProofPreviewTarget | null>(null);

  // Shared period + summary
  const { currentYm } = useMemo(() => getJakartaCurrentAndNextMonthYms(), []);
  const [periodFilter, setPeriodFilter] = useState<string>(() => (initialSearch?.trim() ? 'ALL' : currentYm));
  const [billingSummary, setBillingSummary] = useState<any>(null);

  const defaultPgSize = Number(appearance?.feature_prefs?.default_page_size || 25);

  // ==================== ALL TAGIHAN ====================
  const [invoices, setInvoices] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerGroups, setCustomerGroups] = useState<any[]>([]);
  const [invSearch, setInvSearch] = useState(initialSubTab === 'all' ? initialSearch : '');
  const [invStatus, setInvStatus] = useState('ALL');
  const [invGroup, setInvGroup] = useState('ALL');
  const [invSourceFilter, setInvSourceFilter] = useState<'ALL' | 'TRIPAY' | 'MANUAL' | 'UNPAID' | 'NEEDS_VERIFICATION'>(
    (initialSourceFilter as any) || 'ALL',
  );
  const [pendingInvVerificationCount, setPendingInvVerificationCount] = useState(0);
  const [invStartDate, setInvStartDate] = useState('');
  const [invEndDate, setInvEndDate] = useState('');
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(defaultPgSize);
  const [deletingInvId, setDeletingInvId] = useState<number | null>(null);

  const effectiveInvPeriodParam = periodFilter || 'ALL';

  // ==================== TRIPAY ====================
  const [tripayReport, setTripayReport] = useState<any>(null);
  const [tripayFilter, setTripayFilter] = useState({
    search: initialSubTab === 'tripay' ? initialSearch : '',
    status: 'ALL',
    method: 'ALL',
    startDate: '',
    endDate: '',
    onlyUnmatched: false,
  });
  const [tripayPage, setTripayPage] = useState(1);
  const [tripayPageSize, setTripayPageSize] = useState(defaultPgSize);
  const [rerunningRecon, setRerunningRecon] = useState(false);
  const [reconTarget, setReconTarget] = useState<any>(null);
  const [reconForm, setReconForm] = useState({
    customer_id: '',
    invoice_ids: [] as number[],
    notes: '',
  });
  const [submittingRecon, setSubmittingRecon] = useState(false);

  // ==================== MANUAL ====================
  const [manualPayments, setManualPayments] = useState<any[]>([]);
  const [pendingManualRows, setPendingManualRows] = useState<any[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [manualFilter, setManualFilter] = useState({
    search: initialSubTab === 'manual' ? initialSearch : '',
    methodCode: 'ALL',
    status: 'ALL',
    startDate: '',
    endDate: '',
  });
  const [manualPage, setManualPage] = useState(1);
  const [manualPageSize, setManualPageSize] = useState(defaultPgSize);
  const [showManualModal, setShowManualModal] = useState(Boolean(openManualModalOnMount));
  const [editingManual, setEditingManual] = useState<any>(null);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [verifyingManualId, setVerifyingManualId] = useState<number | null>(null);
  const [reviewManualTarget, setReviewManualTarget] = useState<any>(null);
  const [manualForm, setManualForm] = useState({
    customer_id: '',
    invoice_ids: [] as number[],
    payment_method_id: '',
    amount: '',
    payment_date: getJakartaTodayYmd(),
    reference_number: '',
    notes: '',
    proof_data_url: '',
  });

  // ==================== LOG GABUNGAN (KARTU KE-4) ====================
  const [logReport, setLogReport] = useState<{ summary: any; channels: Array<{ code: string; name: string }>; rows: any[] }>({
    summary: null,
    channels: [],
    rows: [],
  });
  const [logFilter, setLogFilter] = useState({
    search: initialSubTab === 'log' ? initialSearch : '',
    source: 'ALL',
    channel: 'ALL',
    statusScope: 'ALL',
    startDate: '',
    endDate: '',
  });
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(defaultPgSize);

  useEffect(() => {
    setSubTab(initialSubTab);
    if (navNonce) {
      if (initialSearch !== undefined) {
        if (initialSubTab === 'tripay') {
          setTripayFilter((prev) => ({ ...prev, search: initialSearch, onlyUnmatched: false }));
        } else if (initialSubTab === 'manual') {
          setManualFilter((prev) => ({ ...prev, search: initialSearch }));
        } else if (initialSubTab === 'log') {
          setLogFilter((prev) => ({ ...prev, search: initialSearch }));
        } else {
          setInvSearch(initialSearch);
          if (initialSearch.trim()) {
            setPeriodFilter('ALL');
          }
        }
      }
      if (initialSourceFilter) {
        setInvSourceFilter(initialSourceFilter as any);
      }
      if (openManualModalOnMount) {
        setShowManualModal(true);
      }
    }
  }, [navNonce, initialSubTab, initialSearch, initialSourceFilter, openManualModalOnMount]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowManualModal(false);
      setEditingManual(null);
      setReconTarget(null);
      setProofModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadBillingSummary = async (period = periodFilter) => {
    try {
      const data = await apiFetch(`/api/reports/billing-summary?period=${encodeURIComponent(period)}`);
      setBillingSummary(data);
    } catch {
      // non-fatal
    }
  };

  const loadPendingManualRows = async () => {
    try {
      const rows = await apiFetch('/api/manual-payments?status=MENUNGGU_VERIFIKASI');
      setPendingManualRows(Array.isArray(rows) ? rows : []);
    } catch {
      // ignore
    }
  };

  const loadAllInvoicesData = async () => {
    try {
      const params = new URLSearchParams();
      if (invSearch.trim()) params.set('search', invSearch.trim());
      if (invStatus !== 'ALL') params.set('status', invStatus);
      if (effectiveInvPeriodParam !== 'ALL') params.set('period', effectiveInvPeriodParam);
      if (invGroup !== 'ALL') params.set('groupId', invGroup);
      if (invStartDate) params.set('startDate', invStartDate);
      if (invEndDate) params.set('endDate', invEndDate);
      if (invSourceFilter === 'UNPAID' || invSourceFilter === 'TRIPAY' || invSourceFilter === 'NEEDS_VERIFICATION') {
        params.set('sourceFilter', invSourceFilter);
      }

      const [iRes, cRes, gRes, verRes] = await Promise.all([
        apiFetch(`/api/invoices?${params.toString()}`),
        apiFetch('/api/customers'),
        apiFetch('/api/customer-groups'),
        apiFetch('/api/invoices/pending-verification-count'),
      ]);
      setInvoices(Array.isArray(iRes) ? iRes : []);
      setCustomers(Array.isArray(cRes) ? cRes : []);
      setCustomerGroups(Array.isArray(gRes) ? gRes : []);
      setPendingInvVerificationCount(Number(verRes?.count || 0));
      loadBillingSummary(periodFilter);
      loadPendingManualRows();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const loadTripayData = async (periodOverride?: string) => {
    try {
      const params = new URLSearchParams();
      const effPeriod = periodOverride ?? periodFilter;
      if (effPeriod && effPeriod !== 'ALL') params.set('period', effPeriod);
      if (tripayFilter.status !== 'ALL') params.set('status', tripayFilter.status);
      if (tripayFilter.method !== 'ALL') params.set('method', tripayFilter.method);
      if (tripayFilter.startDate) params.set('startDate', tripayFilter.startDate);
      if (tripayFilter.endDate) params.set('endDate', tripayFilter.endDate);
      const data = await apiFetch(`/api/reports/tripay-billing?${params.toString()}`);
      setTripayReport(data);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const loadManualData = async (periodOverride?: string) => {
    try {
      const params = new URLSearchParams();
      const effPeriod = periodOverride ?? periodFilter;
      if (effPeriod && effPeriod !== 'ALL') params.set('period', effPeriod);
      if (manualFilter.methodCode !== 'ALL') params.set('methodCode', manualFilter.methodCode);
      if (manualFilter.status !== 'ALL') params.set('status', manualFilter.status);
      if (manualFilter.startDate) params.set('startDate', manualFilter.startDate);
      if (manualFilter.endDate) params.set('endDate', manualFilter.endDate);
      if (manualFilter.search.trim()) params.set('search', manualFilter.search.trim());
      const [mpRes, pmRes] = await Promise.all([
        apiFetch(`/api/manual-payments?${params.toString()}`),
        apiFetch('/api/payment-methods'),
      ]);
      setManualPayments(Array.isArray(mpRes) ? mpRes : []);
      setPaymentMethods(Array.isArray(pmRes) ? pmRes : []);
      if (!manualForm.payment_method_id && Array.isArray(pmRes) && pmRes.length > 0) {
        const defaultCash = pmRes.find((m: any) => m.code === 'CASH') || pmRes[0];
        setManualForm((prev) => ({ ...prev, payment_method_id: String(defaultCash.id) }));
      }
      loadBillingSummary(effPeriod);
      loadPendingManualRows();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const loadTransactionLogs = async (periodOverride?: string) => {
    try {
      const params = new URLSearchParams();
      const effPeriod = periodOverride ?? periodFilter;
      if (effPeriod && effPeriod !== 'ALL') params.set('period', effPeriod);
      if (logFilter.source !== 'ALL') params.set('source', logFilter.source);
      if (logFilter.channel !== 'ALL') params.set('channel', logFilter.channel);
      if (logFilter.statusScope !== 'VALID') params.set('statusScope', logFilter.statusScope);
      if (logFilter.startDate) params.set('startDate', logFilter.startDate);
      if (logFilter.endDate) params.set('endDate', logFilter.endDate);
      if (logFilter.search.trim()) params.set('search', logFilter.search.trim());
      const data = await apiFetch(`/api/reports/transaction-logs?${params.toString()}`);
      setLogReport({
        summary: data?.summary || null,
        channels: Array.isArray(data?.channels) ? data.channels : [],
        rows: Array.isArray(data?.rows) ? data.rows : [],
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    setInvPage(1);
    loadAllInvoicesData();
  }, [invSearch, invStatus, periodFilter, effectiveInvPeriodParam, invGroup, invStartDate, invEndDate, invSourceFilter]);

  useEffect(() => {
    setTripayPage(1);
    loadTripayData(periodFilter);
  }, [periodFilter, tripayFilter.status, tripayFilter.method, tripayFilter.startDate, tripayFilter.endDate]);

  useEffect(() => {
    setManualPage(1);
    loadManualData(periodFilter);
  }, [
    periodFilter,
    manualFilter.methodCode,
    manualFilter.status,
    manualFilter.startDate,
    manualFilter.endDate,
    manualFilter.search,
  ]);

  useEffect(() => {
    setLogPage(1);
    loadTransactionLogs(periodFilter);
  }, [
    periodFilter,
    logFilter.source,
    logFilter.channel,
    logFilter.statusScope,
    logFilter.startDate,
    logFilter.endDate,
    logFilter.search,
  ]);

  const pendingManualInvoiceMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const mp of pendingManualRows) {
      if (mp.verification_status !== 'MENUNGGU_VERIFIKASI') continue;
      if (editingManual && Number(mp.id) === Number(editingManual.id)) continue;
      if (mp.invoice_id) map.set(Number(mp.invoice_id), mp.payment_number);
      if (mp.invoice_ids_json) {
        try {
          const parsed = JSON.parse(mp.invoice_ids_json);
          if (Array.isArray(parsed)) {
            for (const x of parsed) {
              if (Number(x) > 0) map.set(Number(x), mp.payment_number);
            }
          }
        } catch {
          // ignore
        }
      }
    }
    return map;
  }, [pendingManualRows, editingManual]);

  const selectedCustomerUnpaidInvoices = useMemo(() => {
    if (!manualForm.customer_id) return [];
    const editingLinkedIds = new Set<number>();
    if (editingManual) {
      if (editingManual.invoice_id) editingLinkedIds.add(Number(editingManual.invoice_id));
      if (editingManual.invoice_ids_json) {
        try {
          const parsed = JSON.parse(editingManual.invoice_ids_json);
          if (Array.isArray(parsed)) {
            parsed.forEach((x: any) => {
              if (Number(x) > 0) editingLinkedIds.add(Number(x));
            });
          }
        } catch {
          // ignore
        }
      }
    }
    return invoices.filter(
      (i) =>
        String(i.customer_id) === String(manualForm.customer_id) &&
        i.status !== 'Dibatalkan' &&
        (editingLinkedIds.has(Number(i.id)) || (i.status !== 'Lunas' && Number(i.remaining_amount || 0) > 0)),
    );
  }, [invoices, manualForm.customer_id, editingManual]);

  const reconCustomerUnpaidInvoices = useMemo(() => {
    if (!reconForm.customer_id) return [];
    return invoices.filter(
      (i) =>
        String(i.customer_id) === String(reconForm.customer_id) &&
        i.status !== 'Lunas' &&
        i.status !== 'Dibatalkan' &&
        Number(i.remaining_amount || 0) > 0,
    );
  }, [invoices, reconForm.customer_id]);

  // Filtered Invoices (All Tagihan)
  const displayedInvoices = useMemo(() => {
    if (invSourceFilter === 'UNPAID') {
      return invoices.filter(
        (i) => i.status !== 'Lunas' && i.status !== 'Dibatalkan' && Number(i.remaining_amount || 0) > 0,
      );
    }
    if (invSourceFilter === 'TRIPAY') {
      return invoices.filter(
        (i) => Array.isArray(i.payment_channels) && i.payment_channels.some((c: any) => c.source === 'TRIPAY'),
      );
    }
    if (invSourceFilter === 'MANUAL') {
      return invoices.filter(
        (i) => Array.isArray(i.payment_channels) && i.payment_channels.some((c: any) => c.source === 'MANUAL'),
      );
    }
    if (invSourceFilter === 'NEEDS_VERIFICATION') {
      return invoices.filter((i) => Boolean(i.needs_customer_verification));
    }
    return invoices;
  }, [invoices, invSourceFilter]);

  const handleDeleteInvoice = async (inv: any) => {
    if (deletingInvId === inv.id) return;
    setDeletingInvId(inv.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/invoices/${inv.id}`, { method: 'DELETE' });
      setFeedback({
        type: 'ok',
        text: `Tagihan ${inv.invoice_number} berhasil dihapus permanen.`,
      });
      loadAllInvoicesData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setDeletingInvId(null);
    }
  };

  const filteredInvoiceTotals = useMemo(() => {
    const active = displayedInvoices.filter((i) => i.status !== 'Dibatalkan');
    return {
      count: displayedInvoices.length,
      totalBilled: active.reduce((s, i) => s + Number(i.amount || 0), 0),
      totalReceived: active.reduce((s, i) => s + Number(i.paid_amount || 0), 0),
      totalRemaining: active.reduce((s, i) => s + Number(i.remaining_amount || 0), 0),
    };
  }, [displayedInvoices]);

  // Filtered Tripay Rows
  const filteredTripayRows = useMemo(() => {
    let rows = tripayReport?.rows || tripayReport?.transactions || [];
    if (tripayFilter.onlyUnmatched) {
      rows = rows.filter((r: any) => r.status === 'PAID' && !r.journal_id);
    }
    if (!tripayFilter.search.trim()) return rows;
    const q = tripayFilter.search.toLowerCase();
    return rows.filter(
      (r: any) =>
        String(r.reference || '').toLowerCase().includes(q) ||
        String(r.merchant_ref || '').toLowerCase().includes(q) ||
        String(r.customer_name || '').toLowerCase().includes(q) ||
        String(r.matched_invoice_number || '').toLowerCase().includes(q) ||
        String(r.payment_name || r.payment_method || '').toLowerCase().includes(q),
    );
  }, [tripayReport, tripayFilter.search, tripayFilter.onlyUnmatched]);

  const filteredTripayTotals = useMemo(() => {
    const paid = filteredTripayRows.filter((r: any) => r.status === 'PAID');
    return {
      count: filteredTripayRows.length,
      paidCount: paid.length,
      gross: paid.reduce(
        (s: number, r: any) =>
          s + Number(r.tagihan_pokok ?? Math.max(0, Number(r.dana_masuk ?? r.amount ?? 0) - Number(r.fee_customer || 0))),
        0,
      ),
      fee: paid.reduce((s: number, r: any) => s + Number(r.fee_merchant || 0), 0),
      net: paid.reduce((s: number, r: any) => s + Number(r.diterima_rekening_tripay ?? r.amount_received ?? 0), 0),
    };
  }, [filteredTripayRows]);

  const filteredManualTotals = useMemo(() => {
    const verified = manualPayments.filter((m) => m.verification_status === 'TERVERIFIKASI');
    const pending = manualPayments.filter((m) => m.verification_status === 'MENUNGGU_VERIFIKASI');
    return {
      count: manualPayments.length,
      verifiedCount: verified.length,
      verifiedAmount: verified.reduce((s, m) => s + Number(m.amount || 0), 0),
      pendingCount: pending.length,
      pendingAmount: pending.reduce((s, m) => s + Number(m.amount || 0), 0),
    };
  }, [manualPayments]);

  const pagedInvoices = useMemo(() => {
    const start = (invPage - 1) * invPageSize;
    return displayedInvoices.slice(start, start + invPageSize);
  }, [displayedInvoices, invPage, invPageSize]);

  const pagedTripayRows = useMemo(() => {
    const start = (tripayPage - 1) * tripayPageSize;
    return filteredTripayRows.slice(start, start + tripayPageSize);
  }, [filteredTripayRows, tripayPage, tripayPageSize]);

  const pagedManualRows = useMemo(() => {
    const start = (manualPage - 1) * manualPageSize;
    return manualPayments.slice(start, start + manualPageSize);
  }, [manualPayments, manualPage, manualPageSize]);

  const pagedLogRows = useMemo(() => {
    const start = (logPage - 1) * logPageSize;
    return logReport.rows.slice(start, start + logPageSize);
  }, [logReport.rows, logPage, logPageSize]);

  const tripayMethodOptions = useMemo(() => {
    const base = ['QRIS', 'QRISC', 'BRIVA', 'BCAVA', 'MANDIRIVA', 'BNIVA', 'PERMATAVA', 'ALFAMART', 'INDOMARET', 'OVO', 'DANA', 'SHOPEEPAY'];
    const rawFromApi: Array<string | { code: string; name?: string }> = tripayReport?.availableMethods || [];
    const fromApi = rawFromApi.map((item) => (typeof item === 'string' ? item : item.code)).filter(Boolean);
    return Array.from(new Set([...fromApi, ...base])).filter(Boolean);
  }, [tripayReport]);

  const manualMethodFilterOptions = useMemo(() => {
    const manualOnly = paymentMethods.filter((m: any) => m.channel_type !== 'TRIPAY');
    if (manualOnly.length > 0) return manualOnly;
    return [
      { id: 1, code: 'CASH', name: 'Tunai (Cash)' },
      { id: 2, code: 'TRANSFER_BCA', name: 'Transfer BCA' },
      { id: 3, code: 'TRANSFER_MANDIRI', name: 'Transfer Mandiri' },
      { id: 4, code: 'TRANSFER_BRI', name: 'Transfer BRI' },
    ];
  }, [paymentMethods]);

  const allowedManualMethodsForForm = useMemo(() => {
    return paymentMethods.filter((m: any) => {
      if (m.channel_type === 'TRIPAY' || !m.is_active) return false;
      if (m.code === 'CASH') return true;
      return canRecordBank;
    });
  }, [paymentMethods, canRecordBank]);

  const openCreateManualModal = () => {
    const defaultCash =
      allowedManualMethodsForForm.find((m: any) => m.code === 'CASH') || allowedManualMethodsForForm[0];
    setEditingManual(null);
    setManualForm({
      customer_id: '',
      invoice_ids: [],
      payment_method_id: defaultCash ? String(defaultCash.id) : '',
      amount: '',
      payment_date: getJakartaTodayYmd(),
      reference_number: '',
      notes: '',
      proof_data_url: '',
    });
    setShowManualModal(true);
  };

  const openEditManualModal = (m: any) => {
    let linkedIds: number[] = [];
    if (m.invoice_ids_json) {
      try {
        const parsed = JSON.parse(m.invoice_ids_json);
        if (Array.isArray(parsed)) {
          linkedIds = parsed.map((x: any) => Number(x)).filter((x: number) => x > 0);
        }
      } catch {
        linkedIds = [];
      }
    }
    if (linkedIds.length === 0 && m.invoice_id) {
      linkedIds = [Number(m.invoice_id)];
    }
    setEditingManual(m);
    setManualForm({
      customer_id: String(m.customer_id || ''),
      invoice_ids: linkedIds,
      payment_method_id: String(m.payment_method_id || ''),
      amount: String(Math.round(Number(m.amount || 0))),
      payment_date: m.payment_date || getJakartaTodayYmd(),
      reference_number: m.reference_number || '',
      notes: m.notes || '',
      proof_data_url: m.proof_data_url || '',
    });
    setShowManualModal(true);
  };

  const openQuickManualPay = (inv: any) => {
    if (pendingManualInvoiceMap.has(inv.id)) return;
    setEditingManual(null);
    setManualForm((prev) => ({
      ...prev,
      customer_id: String(inv.customer_id),
      invoice_ids: [inv.id],
      amount: String(Math.round(Number(inv.remaining_amount || 0))),
      reference_number: '',
      notes: `Pelunasan ${inv.invoice_number}`,
      proof_data_url: '',
    }));
    setShowManualModal(true);
  };

  const toggleManualInvoiceSelection = (inv: any) => {
    if (pendingManualInvoiceMap.has(inv.id)) return;
    setManualForm((prev) => {
      const exists = prev.invoice_ids.includes(inv.id);
      const nextIds = exists
        ? prev.invoice_ids.filter((id) => id !== inv.id)
        : Array.from(new Set([...prev.invoice_ids, inv.id]));
      const totalRemaining = selectedCustomerUnpaidInvoices
        .filter((item) => nextIds.includes(item.id))
        .reduce((sum, item) => sum + Number(item.remaining_amount || 0), 0);
      return {
        ...prev,
        invoice_ids: nextIds,
        amount: editingManual
          ? prev.amount
          : nextIds.length > 0
          ? String(Math.round(totalRemaining))
          : '',
      };
    });
  };

  const handleSubmitManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingManual) return;
    setSubmittingManual(true);
    try {
      const uniqueInvoiceIds = Array.from(new Set(manualForm.invoice_ids));
      const payload = {
        customer_id: Number(manualForm.customer_id),
        invoice_ids: uniqueInvoiceIds,
        invoice_id: uniqueInvoiceIds[0] || null,
        payment_method_id: Number(manualForm.payment_method_id),
        amount: Number(manualForm.amount),
        payment_date: manualForm.payment_date,
        reference_number: manualForm.reference_number,
        notes: manualForm.notes,
        proof_data_url: manualForm.proof_data_url,
      };
      if (editingManual) {
        const res = await apiFetch(`/api/manual-payments/${editingManual.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setShowManualModal(false);
        setEditingManual(null);
        setFeedback({
          type: 'ok',
          text: res.journalId
            ? `Pembayaran ${res.payment_number} diperbarui & jurnal (#${res.journalId}) berhasil diposting ulang.`
            : `Pembayaran manual ${res.payment_number} berhasil diperbarui.`,
        });
      } else {
        const res = await apiFetch('/api/manual-payments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShowManualModal(false);
        setFeedback({
          type: 'ok',
          text: `Pembayaran manual ${res.payment_number} berhasil dicatat dan menunggu verifikasi Admin/Owner.`,
        });
      }
      setManualForm((prev) => ({
        ...prev,
        customer_id: '',
        invoice_ids: [],
        amount: '',
        reference_number: '',
        notes: '',
        proof_data_url: '',
      }));
      loadManualData(periodFilter);
      loadAllInvoicesData();
      loadTransactionLogs(periodFilter);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleVerifyManualPayment = async (id: number, decision: 'APPROVE' | 'REJECT') => {
    if (verifyingManualId === id) return;
    setVerifyingManualId(id);
    try {
      const res = await apiFetch(`/api/manual-payments/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ approve: decision === 'APPROVE' }),
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'APPROVE'
            ? `Pembayaran manual disahkan dan jurnal otomatis #${res.journalId} telah dibuat.`
            : 'Pembayaran manual ditolak.',
      });
      loadManualData(periodFilter);
      loadAllInvoicesData();
      loadTransactionLogs(periodFilter);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setVerifyingManualId(null);
    }
  };

  const handleRerunAutoReconcile = async () => {
    if (rerunningRecon) return;
    setRerunningRecon(true);
    try {
      const res = await apiFetch('/api/reconciliation/re-run', { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `Pencocokan otomatis selesai: ${res.matchedCount} transaksi Tripay cocok & melunasi tagihan, ${res.stillPendingCount} masih perlu dicocokkan manual.`,
      });
      await Promise.all([loadAllInvoicesData(), loadTripayData(periodFilter), loadTransactionLogs(periodFilter)]);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setRerunningRecon(false);
    }
  };

  const openReconModalForTx = (tx: any) => {
    const cleanPhone = String(tx.customer_phone || '').replace(/\D/g, '').slice(-9);
    const matchedCust =
      (tx.matched_customer_id && customers.find((c) => c.id === tx.matched_customer_id)) ||
      customers.find((c) => cleanPhone && String(c.phone || '').replace(/\D/g, '').endsWith(cleanPhone)) ||
      customers.find(
        (c) =>
          tx.customer_name &&
          String(c.name || '').toLowerCase().trim() === String(tx.customer_name || '').toLowerCase().trim(),
      );
    const cid = matchedCust ? String(matchedCust.id) : '';
    const candidateInvs = cid
      ? invoices.filter(
          (i) =>
            String(i.customer_id) === cid &&
            i.status !== 'Lunas' &&
            i.status !== 'Dibatalkan' &&
            Number(i.remaining_amount || 0) > 0,
        )
      : [];
    const txBillAmt = Number(
      tx.tagihan_pokok ?? Math.max(0, Number(tx.dana_masuk ?? tx.amount ?? 0) - Number(tx.fee_customer || 0)),
    );
    const exactMatch = candidateInvs.find(
      (i) => Math.abs(Number(i.remaining_amount || 0) - txBillAmt) < 1,
    );
    setReconTarget(tx);
    setReconForm({
      customer_id: cid,
      invoice_ids: tx.matched_invoice_id
        ? [Number(tx.matched_invoice_id)]
        : exactMatch
        ? [exactMatch.id]
        : candidateInvs.length === 1
        ? [candidateInvs[0].id]
        : [],
      notes: '',
    });
  };

  const handleConfirmTripayRecon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconTarget || submittingRecon) return;
    setSubmittingRecon(true);
    try {
      await apiFetch(`/api/reconciliation/${reconTarget.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          customer_id: reconForm.customer_id ? Number(reconForm.customer_id) : null,
          invoice_ids: reconForm.invoice_ids,
          notes: reconForm.notes || `Dicocokkan dari menu Transaksi (${reconTarget.reference})`,
        }),
      });
      setReconTarget(null);
      setFeedback({
        type: 'ok',
        text: `Transaksi Tripay ${reconTarget.reference} berhasil dicocokkan dan dibukukan ke jurnal & tagihan.`,
      });
      await Promise.all([loadAllInvoicesData(), loadTripayData(periodFilter), loadTransactionLogs(periodFilter)]);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingRecon(false);
    }
  };

  const unreconciledPaidCount = Number(
    billingSummary?.tripay?.unreconciledPaidCount ?? tripayReport?.summary?.unreconciled_paid_count ?? 0,
  );
  const unreconciledPaidNet = Number(
    billingSummary?.tripay?.unreconciledPaidNet ?? tripayReport?.summary?.unreconciled_paid_net ?? 0,
  );

  return (
    <div className="space-y-6">
      {/* HEADER RINGKAS: JUDUL + PERIODE + AKSI UTAMA */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold text-slate-900">Transaksi Masuk</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pantau penerimaan Tripay, pembayaran manual, dan status pelunasan tagihan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MultiMonthPicker
            value={periodFilter}
            onChange={setPeriodFilter}
            currentYm={currentYm}
            ariaLabel="Filter bulan transaksi"
          />
          <button
            type="button"
            onClick={openCreateManualModal}
            className="px-3.5 py-2 text-xs sm:text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Catat Pembayaran Manual
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs sm:text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            {feedback.text}
          </span>
          <button onClick={() => setFeedback(null)} className="font-medium underline whitespace-nowrap">
            Tutup
          </button>
        </div>
      )}

      {/* 4 KARTU KATEGORI & NOMINAL PENERIMAAN */}
      {billingSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setSubTab('log')}
            className={`text-left rounded-xl border p-4 transition-all ${
              subTab === 'log'
                ? 'bg-emerald-900 text-white border-emerald-900 shadow-sm'
                : 'bg-emerald-50/70 text-emerald-950 border-emerald-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium">
              <span className={subTab === 'log' ? 'text-emerald-200' : 'text-emerald-800'}>
                Log Pembayaran Masuk
              </span>
              <span className={`font-mono ${subTab === 'log' ? 'text-emerald-200' : 'text-emerald-700'}`}>
                {billingSummary.tripay.paidCount + billingSummary.manual.verifiedCount} trx
              </span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums mt-1.5">
              {formatRp(billingSummary.combined.totalReceiptsNet)}
            </div>
            <div className={`text-[11px] mt-1 tabular-nums ${subTab === 'log' ? 'text-emerald-200' : 'text-emerald-800/80'}`}>
              Gabungan Tripay + Manual terbaru
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('tripay')}
            className={`text-left rounded-xl border p-4 transition-all ${
              subTab === 'tripay'
                ? 'bg-sky-900 text-white border-sky-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-sky-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium">
              <span className={subTab === 'tripay' ? 'text-sky-200' : 'text-sky-700'}>Penerimaan Tripay</span>
              <span className={`font-mono ${subTab === 'tripay' ? 'text-sky-200' : 'text-slate-400'}`}>
                {billingSummary.tripay.paidCount} PAID
              </span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums mt-1.5">
              {formatRp(billingSummary.tripay.net)}
            </div>
            <div className={`text-[11px] mt-1 tabular-nums ${subTab === 'tripay' ? 'text-sky-200' : 'text-slate-500'}`}>
              Tagihan {formatRp(billingSummary.tripay.billTotal ?? billingSummary.tripay.gross)} · Fee{' '}
              {formatRp(billingSummary.tripay.feeMerchant)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('manual')}
            className={`text-left rounded-xl border p-4 transition-all ${
              subTab === 'manual'
                ? 'bg-amber-900 text-white border-amber-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium">
              <span className={subTab === 'manual' ? 'text-amber-200' : 'text-amber-700'}>Penerimaan Manual</span>
              <span className={`font-mono ${subTab === 'manual' ? 'text-amber-200' : 'text-slate-400'}`}>
                {billingSummary.manual.verifiedCount} sah
              </span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums mt-1.5">
              {formatRp(billingSummary.manual.verifiedTotal)}
            </div>
            <div className={`text-[11px] mt-1 tabular-nums ${subTab === 'manual' ? 'text-amber-200' : 'text-slate-500'}`}>
              Incl. Bot Tele · Pending: {formatRp(billingSummary.manual.pendingTotal)} ({billingSummary.manual.pendingCount})
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('all');
              setInvSourceFilter('ALL');
            }}
            className={`text-left rounded-xl border p-4 transition-all ${
              subTab === 'all'
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium">
              <span className={subTab === 'all' ? 'text-slate-300' : 'text-slate-600'}>Status Bayar Tagihan</span>
              <span className={`font-mono ${subTab === 'all' ? 'text-slate-300' : 'text-slate-400'}`}>
                {billingSummary.invoices.count} inv
              </span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums mt-1.5">
              {formatRp(billingSummary.invoices.totalBilled)}
            </div>
            <div className={`text-[11px] mt-1 tabular-nums ${subTab === 'all' ? 'text-slate-300' : 'text-slate-500'}`}>
              Lunas {formatRp(billingSummary.invoices.totalPaid)} · Sisa{' '}
              <span className={subTab === 'all' ? 'text-rose-300' : 'text-rose-700 font-semibold'}>
                {formatRp(billingSummary.invoices.totalRemaining)}
              </span>
            </div>
          </button>
        </div>
      )}

      {unreconciledPaidCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-2 text-amber-950">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Ada <strong className="font-mono">{unreconciledPaidCount}</strong> transaksi Tripay PAID (
              <strong className="font-mono tabular-nums">{formatRp(unreconciledPaidNet)}</strong>) belum cocok ke invoice.
            </span>
          </span>
          <div className="flex items-center gap-2">
            {canReconcile && (
              <button
                type="button"
                disabled={rerunningRecon}
                onClick={handleRerunAutoReconcile}
                className="px-2.5 py-1 text-xs font-medium bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-50 inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${rerunningRecon ? 'animate-spin' : ''}`} />
                {rerunningRecon ? 'Mencocokkan...' : 'Cocokkan Otomatis'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSubTab('tripay');
                setTripayFilter((p) => ({ ...p, status: 'PAID', onlyUnmatched: true }));
              }}
              className="px-2.5 py-1 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100/60"
            >
              Tampilkan
            </button>
          </div>
        </div>
      )}

      {pendingManualRows.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Ada <strong className="font-mono">{pendingManualRows.length}</strong> pembayaran manual / Bot Telegram (
              <strong className="font-mono tabular-nums">
                {formatRp(pendingManualRows.reduce((s, r) => s + Number(r.amount || 0), 0))}
              </strong>
              ) menunggu verifikasi sebelum masuk total penerimaan sah.
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSubTab('log');
                setLogFilter((p) => ({ ...p, statusScope: 'ALL' }));
              }}
              className="px-2.5 py-1 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100/60 whitespace-nowrap shrink-0"
            >
              Tampilkan di Log
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('manual');
                setManualFilter((p) => ({ ...p, status: 'MENUNGGU_VERIFIKASI' }));
              }}
              className="px-2.5 py-1 text-xs font-medium bg-amber-700 text-white rounded-md hover:bg-amber-800 whitespace-nowrap shrink-0"
            >
              Tinjau Antrean
            </button>
          </div>
        </div>
      )}

      {pendingInvVerificationCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Ada <strong className="font-mono">{pendingInvVerificationCount}</strong> tagihan yang pelanggannya belum ada di daftar pelanggan resmi (<strong>Perlu Verifikasi Pelanggan</strong>).
            </span>
          </span>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('invoices', { statusFilter: 'NEEDS_VERIFICATION' })}
              className="px-2.5 py-1 text-xs font-medium bg-amber-700 text-white rounded-md hover:bg-amber-800 whitespace-nowrap shrink-0"
            >
              Verifikasi di Menu Tagihan
            </button>
          )}
        </div>
      )}

      {/* ==================== KONTEN SUBTAB 1: ALL TAGIHAN ==================== */}
      {subTab === 'all' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="Cari no. invoice, pelanggan, HP..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <select
                value={invSourceFilter}
                onChange={(e) => setInvSourceFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Sumber</option>
                <option value="TRIPAY">Via Tripay</option>
                <option value="MANUAL">Via Manual</option>
                <option value="UNPAID">Belum Dibayar</option>
                <option value="NEEDS_VERIFICATION">Perlu Verifikasi Pelanggan</option>
              </select>

              <select
                value={invStatus}
                onChange={(e) => setInvStatus(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Status</option>
                <option value="Belum dibayar">Belum dibayar</option>
                <option value="Menunggu pembayaran">Menunggu pembayaran</option>
                <option value="Dibayar sebagian">Dibayar sebagian</option>
                <option value="Lunas">Lunas</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Dibatalkan">Dibatalkan</option>
              </select>

              <select
                value={invGroup}
                onChange={(e) => setInvGroup(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Kelompok</option>
                {customerGroups.map((g: any) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={invStartDate}
                onChange={(e) => setInvStartDate(e.target.value)}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Terbit Dari Tanggal"
              />
              <input
                type="date"
                value={invEndDate}
                onChange={(e) => setInvEndDate(e.target.value)}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Terbit Sampai Tanggal"
              />
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs text-slate-500 tabular-nums hidden md:block">
                {filteredInvoiceTotals.count} data · Diterima{' '}
                <strong className="font-mono text-emerald-700">{formatRp(filteredInvoiceTotals.totalReceived)}</strong>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    displayedInvoices.map((i) => ({
                      'Nomor Invoice': i.invoice_number,
                      'Nama Pelanggan': i.customer_name_snapshot,
                      'Nomor HP': i.customer_phone || '',
                      'Bulan Tagihan': formatBillingPeriodID(i.billing_period),
                      'Nominal Tagihan': i.amount,
                      'Penerimaan Masuk': i.paid_amount,
                      'Sisa Tagihan': i.remaining_amount,
                      'Metode Bayar':
                        Array.isArray(i.payment_channels) && i.payment_channels.length > 0
                          ? i.payment_channels.map((c: any) => c.name).join(', ')
                          : '-',
                      Status: i.status,
                    })),
                    'transaksi-all-tagihan.xlsx',
                    'All Tagihan',
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Invoice</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Periode</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Tagihan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Diterima</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Sisa</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Metode</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                      Belum ada transaksi tagihan sesuai filter ini.
                    </td>
                  </tr>
                ) : (
                  pagedInvoices.map((inv) => {
                    const isUnpaid = Number(inv.remaining_amount || 0) > 0 && inv.status !== 'Dibatalkan';
                    const pendingPayNo = pendingManualInvoiceMap.get(inv.id);
                    const needsCustVerify = Boolean(inv.needs_customer_verification);
                    return (
                      <tr key={inv.id} className={needsCustVerify ? 'bg-amber-50/40 hover:bg-amber-50/75' : 'hover:bg-slate-50'}>
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {inv.invoice_number}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{inv.customer_name_snapshot}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {inv.customer_phone || formatOptionalCustCode(inv.customer_code) || '-'}
                            {inv.group_name ? ` · ${inv.group_name}` : ''}
                          </div>
                          {needsCustVerify && (
                            <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-semibold">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              Perlu Verifikasi Pelanggan
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {formatBillingPeriodID(inv.billing_period)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRp(inv.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatRp(inv.paid_amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                          {formatRp(inv.remaining_amount)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {Array.isArray(inv.payment_channels) && inv.payment_channels.length > 0
                            ? inv.payment_channels.map((c: any) => c.name).join(' · ')
                            : '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                          <span
                            className={`font-semibold ${
                              inv.status === 'Lunas'
                                ? 'text-emerald-700'
                                : inv.status === 'Dibayar sebagian'
                                ? 'text-amber-700'
                                : inv.status === 'Dibatalkan'
                                ? 'text-slate-400 line-through'
                                : 'text-rose-700'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {needsCustVerify && onNavigate && (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('invoices', {
                                    statusFilter: 'NEEDS_VERIFICATION',
                                    search: inv.invoice_number,
                                  })
                                }
                                className="px-2 py-1 text-[11px] font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 whitespace-nowrap shrink-0"
                              >
                                Verifikasi
                              </button>
                            )}
                            {isUnpaid && (
                              <button
                                type="button"
                                disabled={Boolean(pendingPayNo)}
                                onClick={() => openQuickManualPay(inv)}
                                className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:bg-amber-100 disabled:text-amber-800 whitespace-nowrap shrink-0"
                              >
                                {pendingPayNo ? 'Menunggu' : 'Bayar'}
                              </button>
                            )}
                            <RowActionsMenu
                              triggerTitle={`Aksi tagihan ${inv.invoice_number}`}
                              items={[
                                {
                                  key: 'delete',
                                  label: 'Hapus Permanen',
                                  icon: <Trash2 className="w-3.5 h-3.5" />,
                                  tone: 'danger',
                                  hidden: !(canManageInvoices && Number(inv.paid_amount || 0) === 0),
                                  disabled: deletingInvId === inv.id,
                                  confirmLabel: deletingInvId === inv.id ? 'Menghapus...' : 'Yakin hapus permanen?',
                                  onClick: () => handleDeleteInvoice(inv),
                                },
                              ]}
                            />
                            {!isUnpaid && !(canManageInvoices && Number(inv.paid_amount || 0) === 0) && (
                              <span className="text-slate-300">-</span>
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
            total={displayedInvoices.length}
            page={invPage}
            pageSize={invPageSize}
            onPageChange={setInvPage}
            onPageSizeChange={setInvPageSize}
          />
        </div>
      )}

      {/* ==================== KONTEN SUBTAB 2: TRIPAY ==================== */}
      {subTab === 'tripay' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          {billingSummary?.tripay?.byMethod?.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 text-xs">
              <span className="text-slate-500 font-medium mr-1">Per Channel:</span>
              <button
                type="button"
                onClick={() => {
                  setTripayFilter((p) => ({ ...p, method: 'ALL' }));
                  setTripayPage(1);
                }}
                className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                  tripayFilter.method === 'ALL'
                    ? 'bg-sky-900 text-white border-sky-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Semua ({billingSummary.tripay.paidCount}) ·{' '}
                <span className="font-mono tabular-nums">{formatRp(billingSummary.tripay.net)}</span>
              </button>
              {billingSummary.tripay.byMethod.map((ch: any) => {
                const active = tripayFilter.method.toUpperCase() === String(ch.code).toUpperCase();
                return (
                  <button
                    key={ch.code}
                    type="button"
                    onClick={() => {
                      setTripayFilter((p) => ({ ...p, method: active ? 'ALL' : ch.code }));
                      setTripayPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                      active
                        ? 'bg-sky-900 text-white border-sky-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-sky-300'
                    }`}
                    title={`Tagihan: ${formatRp(ch.billTotal ?? ch.gross)} | Biaya Merchant: ${formatRp(ch.feeMerchant)}`}
                  >
                    {ch.name} ({ch.count}) · <span className="font-mono tabular-nums">{formatRp(ch.net)}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tripayFilter.search}
                  onChange={(e) => {
                    setTripayFilter({ ...tripayFilter, search: e.target.value });
                    setTripayPage(1);
                  }}
                  placeholder="Cari reference, pelanggan, invoice..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <select
                value={tripayFilter.method}
                onChange={(e) => setTripayFilter({ ...tripayFilter, method: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Channel Tripay</option>
                {tripayMethodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={tripayFilter.status}
                onChange={(e) => setTripayFilter({ ...tripayFilter, status: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Status</option>
                <option value="PAID">PAID</option>
                <option value="UNPAID">UNPAID</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="FAILED">FAILED</option>
                <option value="REFUND">REFUND</option>
              </select>

              <input
                type="date"
                value={tripayFilter.startDate}
                onChange={(e) => setTripayFilter({ ...tripayFilter, startDate: e.target.value })}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Dari Tanggal"
              />
              <input
                type="date"
                value={tripayFilter.endDate}
                onChange={(e) => setTripayFilter({ ...tripayFilter, endDate: e.target.value })}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Sampai Tanggal"
              />

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={tripayFilter.onlyUnmatched}
                  onChange={(e) => {
                    setTripayFilter((p) => ({ ...p, onlyUnmatched: e.target.checked }));
                    setTripayPage(1);
                  }}
                  className="rounded border-slate-300"
                />
                Belum cocok
              </label>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                Bersih ({filteredTripayTotals.paidCount} PAID):{' '}
                <strong className="font-mono text-emerald-700">{formatRp(filteredTripayTotals.net)}</strong>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    filteredTripayRows.map((t: any) => ({
                      Reference: t.reference,
                      'Invoice Terhubung': t.matched_invoice_number || '-',
                      Pelanggan: t.customer_name,
                      Metode: t.payment_name || t.payment_method,
                      'Total Tagihan':
                        t.tagihan_pokok ?? Math.max(0, Number(t.dana_masuk ?? t.amount ?? 0) - Number(t.fee_customer || 0)),
                      'Biaya Merchant': t.fee_merchant,
                      'Diterima Bersih': t.diterima_rekening_tripay ?? t.amount_received,
                      'Status Tripay': t.status,
                      'Status Rekonsiliasi': t.reconciliation_status,
                      'Waktu Pembayaran': t.tx_time || t.paid_at || t.transaction_time,
                    })),
                    'transaksi-tripay.xlsx',
                    'Tripay',
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Reference</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Waktu</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Invoice</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Metode</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Tagihan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Fee</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Bersih</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedTripayRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-xs text-slate-400">
                      Belum ada transaksi Tripay sesuai filter ini.
                    </td>
                  </tr>
                ) : (
                  pagedTripayRows.map((t: any) => {
                    const grossVal = Number(
                      t.tagihan_pokok ?? Math.max(0, Number(t.dana_masuk ?? t.amount ?? 0) - Number(t.fee_customer || 0)),
                    );
                    const netVal = Number(t.diterima_rekening_tripay ?? t.amount_received ?? 0);
                    const timeVal = t.tx_time || t.paid_at || t.transaction_time;
                    const needsInlineMatch = t.status === 'PAID' && !t.journal_id;
                    return (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                          <div className="font-medium text-slate-900">{t.reference}</div>
                          {t.merchant_ref && <div className="text-[11px] text-slate-400">{t.merchant_ref}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap text-xs">
                          {formatDateTimeID(timeVal)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{t.customer_name || '-'}</div>
                          <div className="text-[11px] text-slate-400 font-mono">{t.customer_phone || '-'}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                          {t.matched_invoice_number ? (
                            <span className="text-emerald-700 font-medium">{t.matched_invoice_number}</span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-800 whitespace-nowrap">
                          {t.payment_name || t.payment_method}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatRp(grossVal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                          {formatRp(t.fee_merchant)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                          {formatRp(netVal)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                          <span
                            className={`font-semibold ${
                              t.status === 'PAID'
                                ? 'text-emerald-700'
                                : t.status === 'UNPAID'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {needsInlineMatch && canReconcile && (
                              <button
                                type="button"
                                onClick={() => openReconModalForTx(t)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-amber-700 text-white rounded hover:bg-amber-800 whitespace-nowrap shrink-0"
                              >
                                <Link2 className="w-3 h-3" />
                                Cocokkan
                              </button>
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
            total={filteredTripayRows.length}
            page={tripayPage}
            pageSize={tripayPageSize}
            onPageChange={setTripayPage}
            onPageSizeChange={setTripayPageSize}
          />
        </div>
      )}

      {/* ==================== KONTEN SUBTAB 3: MANUAL ==================== */}
      {subTab === 'manual' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={manualFilter.search}
                  onChange={(e) => setManualFilter({ ...manualFilter, search: e.target.value })}
                  placeholder="Cari no. bayar, pelanggan, invoice..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <select
                value={manualFilter.methodCode}
                onChange={(e) => setManualFilter({ ...manualFilter, methodCode: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Metode Manual</option>
                {manualMethodFilterOptions.map((m: any) => (
                  <option key={m.code} value={m.code}>
                    {m.name}
                  </option>
                ))}
              </select>

              <select
                value={manualFilter.status}
                onChange={(e) => setManualFilter({ ...manualFilter, status: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Status</option>
                <option value="MENUNGGU_VERIFIKASI">Menunggu Verifikasi</option>
                <option value="TERVERIFIKASI">Terverifikasi</option>
                <option value="DITOLAK">Ditolak</option>
              </select>

              <input
                type="date"
                value={manualFilter.startDate}
                onChange={(e) => setManualFilter({ ...manualFilter, startDate: e.target.value })}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Dari Tanggal"
              />
              <input
                type="date"
                value={manualFilter.endDate}
                onChange={(e) => setManualFilter({ ...manualFilter, endDate: e.target.value })}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                title="Sampai Tanggal"
              />
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                Sah ({filteredManualTotals.verifiedCount}):{' '}
                <strong className="font-mono text-emerald-700">{formatRp(filteredManualTotals.verifiedAmount)}</strong>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    manualPayments.map((m) => ({
                      'No. Bayar': m.payment_number,
                      Tanggal: m.payment_date,
                      Pelanggan: m.customer_name,
                      Invoice: m.invoice_summary || m.invoice_number || '-',
                      Metode: m.payment_method_name,
                      Referensi: m.reference_number || '-',
                      Nominal: m.amount,
                      Petugas: m.received_by_name,
                      Status: m.verification_status,
                    })),
                    'transaksi-manual.xlsx',
                    'Pembayaran Manual',
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">No. Bayar</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Invoice</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Metode</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nominal</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Petugas</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedManualRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                      Belum ada pembayaran manual sesuai filter ini.
                    </td>
                  </tr>
                ) : (
                  pagedManualRows.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {m.payment_number}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap text-xs">
                        {formatDateID(m.payment_date)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{m.customer_name}</div>
                        {formatOptionalCustCode(m.customer_code) && (
                          <div className="text-[11px] text-slate-400 font-mono">{m.customer_code}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 text-xs">
                        {m.invoice_summary || m.invoice_number || '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-slate-800">{m.payment_method_name}</span>
                          {m.is_telegram_bot && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold">
                              Bot Tele
                            </span>
                          )}
                        </div>
                        {m.reference_number && (
                          <div className="text-[11px] font-mono text-slate-400">{m.reference_number}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatRp(m.amount)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap text-xs">{m.received_by_name}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                        <span
                          className={`font-medium ${
                            m.verification_status === 'TERVERIFIKASI'
                              ? 'text-emerald-700'
                              : m.verification_status === 'MENUNGGU_VERIFIKASI'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {m.verification_status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canVerifyManual && m.verification_status === 'MENUNGGU_VERIFIKASI' && (
                            <button
                              type="button"
                              disabled={verifyingManualId === m.id}
                              onClick={() => setReviewManualTarget(m)}
                              className="px-2.5 py-1 text-[11px] bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1 font-medium"
                            >
                              <Eye className="w-3 h-3" />
                              Tinjau / Sah
                            </button>
                          )}
                          {m.verification_status !== 'DITOLAK' && (canVerifyManual || canRecordCash || canRecordBank || m.proof_data_url) ? (
                            <RowActionsMenu
                              triggerTitle={`Aksi ${m.payment_number}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Edit Pembayaran',
                                  icon: <Edit3 className="w-3.5 h-3.5" />,
                                  hidden:
                                    m.verification_status === 'TERVERIFIKASI'
                                      ? !canVerifyManual
                                      : !(canVerifyManual || canRecordCash || canRecordBank),
                                  onClick: () => openEditManualModal(m),
                                },
                                {
                                  key: 'proof',
                                  label: 'Lihat Bukti Transfer',
                                  icon: <Eye className="w-3.5 h-3.5" />,
                                  hidden: !m.proof_data_url,
                                  onClick: () =>
                                    setProofModal({
                                      title: `Bukti Pembayaran ${m.payment_number}`,
                                      subtitle: `${m.customer_name} · ${m.payment_method_name} · ${formatRp(m.amount)}`,
                                      dataUrl: m.proof_data_url,
                                    }),
                                },
                                {
                                  key: 'reject',
                                  label: 'Tolak Pembayaran',
                                  icon: <X className="w-3.5 h-3.5" />,
                                  tone: 'danger',
                                  hidden: !(canVerifyManual && m.verification_status === 'MENUNGGU_VERIFIKASI'),
                                  disabled: verifyingManualId === m.id,
                                  confirmLabel: 'Yakin tolak pembayaran?',
                                  onClick: () => handleVerifyManualPayment(m.id, 'REJECT'),
                                },
                              ]}
                            />
                          ) : m.proof_data_url ? (
                            <button
                              type="button"
                              onClick={() =>
                                setProofModal({
                                  title: `Bukti Pembayaran ${m.payment_number}`,
                                  subtitle: `${m.customer_name} · ${m.payment_method_name} · ${formatRp(m.amount)}`,
                                  dataUrl: m.proof_data_url,
                                })
                              }
                              className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              Bukti
                            </button>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            total={manualPayments.length}
            page={manualPage}
            pageSize={manualPageSize}
            onPageChange={setManualPage}
            onPageSizeChange={setManualPageSize}
          />
        </div>
      )}

      {/* ==================== KONTEN SUBTAB 4: LOG GABUNGAN TERBARU ==================== */}
      {subTab === 'log' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logFilter.search}
                  onChange={(e) => setLogFilter({ ...logFilter, search: e.target.value })}
                  placeholder="Cari ref, pelanggan, invoice, channel..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <select
                value={logFilter.source}
                onChange={(e) => setLogFilter({ ...logFilter, source: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Sumber</option>
                <option value="TRIPAY">Tripay</option>
                <option value="MANUAL">Manual (termasuk Bot Tele)</option>
              </select>

              <select
                value={logFilter.channel}
                onChange={(e) => setLogFilter({ ...logFilter, channel: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Channel</option>
                {logReport.channels.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>

              <select
                value={logFilter.statusScope}
                onChange={(e) => setLogFilter({ ...logFilter, statusScope: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="VALID">Penerimaan Sah (PAID & Terverifikasi)</option>
                <option value="ALL">Semua Status (Termasuk Pending)</option>
              </select>

              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">Tgl Tx:</span>
                <input
                  type="date"
                  value={logFilter.startDate}
                  onChange={(e) => setLogFilter({ ...logFilter, startDate: e.target.value })}
                  className="bg-transparent text-xs text-slate-800 focus:outline-none"
                  title="Filter Tanggal Transaksi (Dari)"
                />
                <span className="text-slate-400 text-xs">–</span>
                <input
                  type="date"
                  value={logFilter.endDate}
                  onChange={(e) => setLogFilter({ ...logFilter, endDate: e.target.value })}
                  className="bg-transparent text-xs text-slate-800 focus:outline-none"
                  title="Filter Tanggal Transaksi (Sampai)"
                />
                {(logFilter.startDate || logFilter.endDate) && (
                  <button
                    type="button"
                    onClick={() => setLogFilter({ ...logFilter, startDate: '', endDate: '' })}
                    title="Reset filter tanggal transaksi"
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {logReport.summary && (
                <div className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                  Bersih ({logReport.summary.validCount} sah):{' '}
                  <strong className="font-mono text-emerald-700">{formatRp(logReport.summary.totalNet)}</strong>
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    logReport.rows.map((r) => ({
                      'Waktu Aktivitas': formatDateTimeID(r.activity_time || r.tx_time),
                      'Tanggal Transaksi': formatDateID(r.tx_date || r.tx_time),
                      Sumber: r.source,
                      Channel: `${r.channel_name} (${r.channel_code})`,
                      Referensi: r.reference,
                      'Ref Pendukung': r.secondary_ref || '-',
                      Pelanggan: r.customer_name,
                      Invoice: r.invoice_numbers,
                      Tagihan: r.gross_amount,
                      Fee: r.fee_amount,
                      'Diterima Bersih': r.net_amount,
                      Status: r.status,
                      'Petugas / Gateway': r.actor_name,
                    })),
                    'log-transaksi-terbaru.xlsx',
                    'Log Transaksi',
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-500">
            Urutan utama berdasarkan <strong>aktivitas terbaru</strong> di sistem (input, sinkronisasi, rekonsiliasi, atau verifikasi). Filter <strong>Tgl Tx</strong> menyaring berdasarkan tanggal transaksi.
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left text-xs">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Aktivitas Terbaru</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Sumber</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Channel / Metode</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Referensi</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Invoice</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Tagihan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Fee</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Diterima</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedLogRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-xs text-slate-400">
                      Belum ada log transaksi sesuai filter ini.
                    </td>
                  </tr>
                ) : (
                  pagedLogRows.map((r: any) => (
                    <tr key={r.uid} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap text-xs">
                        <div className="font-medium text-slate-900">
                          {formatDateTimeID(r.activity_time || r.tx_time)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Tgl Tx: {formatDateID(r.tx_date || r.tx_time)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                              r.source === 'TRIPAY'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.source}
                          </span>
                          {r.is_telegram_bot && (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold">
                              Bot Tele
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{r.channel_name}</div>
                        <div className="text-[11px] font-mono text-slate-400">{r.channel_code}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-900">{r.reference}</div>
                        {r.secondary_ref && (
                          <div className="text-[11px] font-mono text-slate-400">{r.secondary_ref}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{r.customer_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {r.customer_phone || formatOptionalCustCode(r.customer_code) || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">
                        {r.invoice_numbers && r.invoice_numbers !== '-' ? (
                          <span className="text-emerald-700 font-medium">{r.invoice_numbers}</span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatRp(r.gross_amount)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                        {r.fee_amount > 0 ? formatRp(r.fee_amount) : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {formatRp(r.net_amount)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                        <span
                          className={`font-medium ${
                            r.is_valid_receipt
                              ? 'text-emerald-700'
                              : r.status === 'UNPAID' || r.status === 'MENUNGGU_VERIFIKASI'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {r.source === 'TRIPAY' && r.status === 'PAID' && !r.journal_id && canReconcile && (
                            <button
                              type="button"
                              onClick={() =>
                                openReconModalForTx({
                                  id: r.raw_id,
                                  reference: r.reference,
                                  merchant_ref: r.secondary_ref,
                                  customer_name: r.customer_name,
                                  customer_phone: r.customer_phone,
                                  amount: r.gross_amount,
                                  amount_received: r.net_amount,
                                  matched_customer_id: r.matched_customer_id,
                                  matched_invoice_id: r.matched_invoice_id,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-amber-700 text-white rounded hover:bg-amber-800 whitespace-nowrap shrink-0"
                            >
                              <Link2 className="w-3 h-3" />
                              Cocokkan
                            </button>
                          )}
                          {r.source === 'MANUAL' && r.status === 'MENUNGGU_VERIFIKASI' && canVerifyManual && (
                            <>
                              <button
                                type="button"
                                disabled={verifyingManualId === r.raw_id}
                                onClick={() => {
                                  const full =
                                    pendingManualRows.find((x) => Number(x.id) === Number(r.raw_id)) ||
                                    manualPayments.find((x) => Number(x.id) === Number(r.raw_id)) || {
                                      id: r.raw_id,
                                      payment_number: r.reference,
                                      payment_date: r.tx_date,
                                      customer_name: r.customer_name,
                                      customer_code: r.customer_code,
                                      invoice_summary: r.invoice_numbers,
                                      payment_method_name: r.channel_name,
                                      reference_number: r.secondary_ref,
                                      amount: r.net_amount,
                                      received_by_name: r.actor_name,
                                      notes: r.notes || '',
                                      proof_data_url: r.proof_data_url || '',
                                    };
                                  setReviewManualTarget(full);
                                }}
                                className="px-2 py-1 text-[11px] bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                <Eye className="w-3 h-3" />
                                Tinjau / Sah
                              </button>
                              <button
                                type="button"
                                disabled={verifyingManualId === r.raw_id}
                                onClick={() => handleVerifyManualPayment(r.raw_id, 'REJECT')}
                                className="px-2 py-1 text-[11px] bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                <X className="w-3 h-3" />
                                Tolak
                              </button>
                            </>
                          )}
                          {r.proof_data_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setProofModal({
                                  title: `Bukti Pembayaran ${r.reference}`,
                                  subtitle: `${r.customer_name} · ${r.channel_name} · ${formatRp(r.net_amount)}`,
                                  dataUrl: r.proof_data_url,
                                })
                              }
                              className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              Bukti
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            total={logReport.rows.length}
            page={logPage}
            pageSize={logPageSize}
            onPageChange={setLogPage}
            onPageSizeChange={setLogPageSize}
          />
        </div>
      )}

      {/* MODAL CATAT / EDIT PEMBAYARAN MANUAL */}
      {showManualModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingManual ? `Edit Pembayaran · ${editingManual.payment_number}` : 'Catat Pembayaran Manual'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowManualModal(false);
                  setEditingManual(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {editingManual?.verification_status === 'TERVERIFIKASI' && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                Pembayaran ini sudah <strong>TERVERIFIKASI</strong>. Menyimpan perubahan akan membalik jurnal lama, mengembalikan status piutang tagihan, lalu memposting ulang jurnal pengganti yang seimbang.
              </div>
            )}
            <form onSubmit={handleSubmitManualPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pelanggan</label>
                <SearchableCustomerSelect
                  customers={customers}
                  value={manualForm.customer_id}
                  required
                  onChange={(cid) =>
                    setManualForm({
                      ...manualForm,
                      customer_id: cid,
                      invoice_ids: [],
                      amount: '',
                    })
                  }
                />
              </div>

              {manualForm.customer_id && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Invoice Tujuan (Opsional — Dapat Pilih Lebih Dari Satu)
                  </label>
                  {selectedCustomerUnpaidInvoices.length === 0 ? (
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
                      Tidak ada invoice belum lunas untuk pelanggan ini (nominal akan dicatat sebagai deposit saldo).
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {selectedCustomerUnpaidInvoices.map((inv) => {
                        const checked = manualForm.invoice_ids.includes(inv.id);
                        const pendingPayNo = pendingManualInvoiceMap.get(inv.id);
                        const isBlocked = Boolean(pendingPayNo);
                        return (
                          <label
                            key={inv.id}
                            className={`flex items-center justify-between px-3 py-2 text-xs ${
                              isBlocked
                                ? 'bg-amber-50/70 opacity-75 cursor-not-allowed'
                                : checked
                                ? 'bg-blue-50/70 cursor-pointer'
                                : 'hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isBlocked}
                                onChange={() => toggleManualInvoiceSelection(inv)}
                                className="rounded border-slate-300 disabled:opacity-50"
                              />
                              <span>
                                <span className="font-mono font-medium text-slate-900">{inv.invoice_number}</span>{' '}
                                <span className="text-slate-500">({formatBillingPeriodID(inv.billing_period)})</span>
                                {isBlocked && (
                                  <span className="block text-[11px] font-medium text-amber-800">
                                    Sudah diajukan: {pendingPayNo} (Menunggu Verifikasi)
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums text-slate-800">
                              {formatRp(inv.remaining_amount)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Metode Pembayaran</label>
                  <select
                    required
                    value={manualForm.payment_method_id}
                    onChange={(e) => setManualForm({ ...manualForm, payment_method_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {allowedManualMethodsForForm.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Pembayaran</label>
                  <input
                    type="date"
                    required
                    value={manualForm.payment_date}
                    onChange={(e) => setManualForm({ ...manualForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={manualForm.amount}
                    onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Referensi Transfer</label>
                  <input
                    type="text"
                    value={manualForm.reference_number}
                    onChange={(e) => setManualForm({ ...manualForm, reference_number: e.target.value })}
                    placeholder="Opsional untuk tunai"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Upload Bukti Transfer / Nota</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const url = await fileToDataUrl(f);
                      setManualForm({ ...manualForm, proof_data_url: url });
                    }
                  }}
                  className="w-full text-xs text-slate-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={manualForm.notes}
                  onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowManualModal(false);
                    setEditingManual(null);
                  }}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingManual}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
                >
                  {submittingManual ? 'Menyimpan...' : editingManual ? 'Simpan Perubahan' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL COCOKKAN TRANSAKSI TRIPAY KE INVOICE */}
      {reconTarget && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-amber-700" />
                  Cocokkan Transaksi Tripay ke Invoice
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ref: <strong className="font-mono text-slate-900">{reconTarget.reference}</strong> · Bersih{' '}
                  <strong className="font-mono text-emerald-700">
                    {formatRp(reconTarget.diterima_rekening_tripay ?? reconTarget.amount_received ?? 0)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReconTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmTripayRecon} className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div>
                  Pelanggan di Tripay: <strong>{reconTarget.customer_name || '-'}</strong> (
                  <span className="font-mono">{reconTarget.customer_phone || '-'}</span>)
                </div>
                {reconTarget.reconciliation_notes && (
                  <div className="text-slate-600">{reconTarget.reconciliation_notes}</div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pilih Pelanggan</label>
                <SearchableCustomerSelect
                  customers={customers}
                  value={reconForm.customer_id}
                  allowEmpty
                  emptyLabel="-- Tanpa Pelanggan (Non-Tagihan / Umum) --"
                  onChange={(cid) =>
                    setReconForm({
                      ...reconForm,
                      customer_id: cid,
                      invoice_ids: [],
                    })
                  }
                />
              </div>

              {reconForm.customer_id && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Invoice yang Dilunasi (Opsional)
                  </label>
                  {reconCustomerUnpaidInvoices.length === 0 ? (
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
                      Pelanggan ini tidak memiliki tagihan belum lunas. Konfirmasi akan mencatat pembayaran sebagai deposit saldo.
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {reconCustomerUnpaidInvoices.map((inv) => {
                        const checked = reconForm.invoice_ids.includes(inv.id);
                        return (
                          <label
                            key={inv.id}
                            className={`flex items-center justify-between px-3 py-2 text-xs cursor-pointer ${
                              checked ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setReconForm((prev) => ({
                                    ...prev,
                                    invoice_ids: prev.invoice_ids.includes(inv.id)
                                      ? prev.invoice_ids.filter((id) => id !== inv.id)
                                      : [...prev.invoice_ids, inv.id],
                                  }))
                                }
                                className="rounded border-slate-300"
                              />
                              <span>
                                <span className="font-mono font-medium text-slate-900">{inv.invoice_number}</span>{' '}
                                <span className="text-slate-500">({formatBillingPeriodID(inv.billing_period)})</span>
                              </span>
                            </span>
                            <span className="font-mono tabular-nums text-slate-800">
                              {formatRp(inv.remaining_amount)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan Rekonsiliasi</label>
                <input
                  type="text"
                  value={reconForm.notes}
                  onChange={(e) => setReconForm({ ...reconForm, notes: e.target.value })}
                  placeholder="Contoh: Cocok berdasarkan nomor HP pelanggan"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReconTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingRecon}
                  className="px-4 py-2 text-xs font-medium bg-amber-700 text-white rounded-lg hover:bg-amber-800 disabled:opacity-50"
                >
                  {submittingRecon ? 'Menyimpan...' : 'Konfirmasi & Bukukan Jurnal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reviewManualTarget && (
        <div
          onClick={() => setReviewManualTarget(null)}
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90dvh]"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Tinjau Sebelum Disahkan — {reviewManualTarget.payment_number}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Periksa pelanggan, akun/metode penerima, nominal, dan bukti sebelum jurnal diposting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewManualTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Pelanggan</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{reviewManualTarget.customer_name || '-'}</div>
                  {reviewManualTarget.customer_code && (
                    <div className="font-mono text-[11px] text-slate-500">{reviewManualTarget.customer_code}</div>
                  )}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Nominal Pembayaran</div>
                  <div className="text-base font-bold font-mono text-emerald-700 tabular-nums mt-0.5">
                    {formatRp(reviewManualTarget.amount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Metode / Akun Penerima</div>
                  <div className="font-medium text-slate-900 mt-0.5">{reviewManualTarget.payment_method_name || '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Tanggal Bayar</div>
                  <div className="font-mono text-slate-800 mt-0.5">{formatDateID(reviewManualTarget.payment_date)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Invoice Terkait</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {reviewManualTarget.invoice_summary || reviewManualTarget.invoice_number || 'Tanpa Invoice'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">No. Referensi</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {reviewManualTarget.reference_number || reviewManualTarget.destination_account || '-'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Petugas / Sumber Input</div>
                  <div className="text-slate-800 mt-0.5">{reviewManualTarget.received_by_name || '-'}</div>
                </div>
                {reviewManualTarget.notes && (
                  <div className="col-span-2 pt-2 border-t border-slate-200">
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">Catatan / Deskripsi</div>
                    <div className="text-slate-800 mt-0.5 whitespace-pre-wrap">{reviewManualTarget.notes}</div>
                  </div>
                )}
              </div>

              {reviewManualTarget.proof_data_url ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600">Lampiran Bukti Transfer</div>
                  <img
                    src={reviewManualTarget.proof_data_url}
                    alt={`Bukti ${reviewManualTarget.payment_number}`}
                    className="w-full max-h-60 object-contain rounded-lg border border-slate-200 bg-slate-50"
                  />
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg px-3 py-2">
                  Tidak ada lampiran foto bukti transfer.
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(canVerifyManual || canRecordCash || canRecordBank) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = reviewManualTarget;
                      setReviewManualTarget(null);
                      openEditManualModal(target);
                    }}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Dulu
                  </button>
                )}
                {canVerifyManual && (
                  <button
                    type="button"
                    disabled={verifyingManualId === reviewManualTarget.id}
                    onClick={async () => {
                      const id = reviewManualTarget.id;
                      setReviewManualTarget(null);
                      await handleVerifyManualPayment(id, 'REJECT');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-100 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Tolak
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={verifyingManualId === reviewManualTarget.id}
                onClick={async () => {
                  const id = reviewManualTarget.id;
                  setReviewManualTarget(null);
                  await handleVerifyManualPayment(id, 'APPROVE');
                }}
                className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                Konfirmasi Sahkan
              </button>
            </div>
          </div>
        </div>
      )}

      <ProofPreviewModal proof={proofModal} onClose={() => setProofModal(null)} />
    </div>
  );
}
