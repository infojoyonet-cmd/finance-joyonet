import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  Bell,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  HardDrive,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Tags,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportToExcel,
  fileToDataUrl,
  formatBillingPeriodID,
  formatDateID,
  formatRp,
  getJakartaCurrentMonthYm,
  getJakartaTodayYmd,
} from '../lib/api.ts';
import AiTransactionInputModal from './AiTransactionInputModal.tsx';
import MultiMonthPicker, { parsePeriodList } from './MultiMonthPicker.tsx';
import PaginationBar from './PaginationBar.tsx';
import ProofPreviewModal, { ProofPreviewTarget } from './ProofPreviewModal.tsx';
import RowActionsMenu from './RowActionsMenu.tsx';
import SearchableCustomerSelect from './SearchableCustomerSelect.tsx';
import VendorRemindersPanel from './VendorRemindersPanel.tsx';

interface ManualPaymentsAndExpensesViewProps {
  initialSubTab?: 'manual' | 'expenses' | 'incomes' | 'assets' | 'transfers' | 'reminders';
  initialSearch?: string;
  navNonce?: number;
  userPermissions: Record<string, boolean>;
  userRole: string;
  appearance?: AppearanceConfig;
}

export default function ManualPaymentsAndExpensesView({
  initialSubTab = 'manual',
  initialSearch,
  navNonce,
  userPermissions,
  userRole,
  appearance,
}: ManualPaymentsAndExpensesViewProps) {
  const [subTab, setSubTab] = useState<'manual' | 'expenses' | 'incomes' | 'assets' | 'transfers' | 'reminders'>(initialSubTab);
  const [dueVendorRemindersCount, setDueVendorRemindersCount] = useState(0);
  const isManualOnlyMode = initialSubTab === 'manual';

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (navNonce && initialSearch !== undefined) {
      if (initialSubTab === 'expenses') {
        setExpSearch(initialSearch);
      } else if (initialSubTab === 'incomes') {
        setIncSearch(initialSearch);
      } else {
        setMpSearch(initialSearch);
        setMpStatusFilter('ALL');
      }
    }
  }, [navNonce, initialSearch, initialSubTab]);

  // Shared reference data
  const [customers, setCustomers] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [coaList, setCoaList] = useState<any[]>([]);

  const defaultPgSize = Number(appearance?.feature_prefs?.default_page_size || 25);

  // Manual payments + filters + pagination
  const [manualPayments, setManualPayments] = useState<any[]>([]);
  const [pendingManualRows, setPendingManualRows] = useState<any[]>([]);
  const [mpSearch, setMpSearch] = useState('');
  const [mpPeriodFilter, setMpPeriodFilter] = useState('ALL');
  const [mpMethodFilter, setMpMethodFilter] = useState('ALL');
  const [mpStatusFilter, setMpStatusFilter] = useState(userRole === 'KASIR' ? 'ALL' : 'MENUNGGU_VERIFIKASI');
  const [mpPage, setMpPage] = useState(1);
  const [mpPageSize, setMpPageSize] = useState(defaultPgSize);
  const [showMpModal, setShowMpModal] = useState(false);
  const [editingMp, setEditingMp] = useState<any>(null);
  const [lookupCustId, setLookupCustId] = useState('');
  const [submittingMp, setSubmittingMp] = useState(false);
  const [verifyingMpId, setVerifyingMpId] = useState<number | null>(null);
  const [reviewMpTarget, setReviewMpTarget] = useState<any>(null);
  const [mpForm, setMpForm] = useState({
    customer_id: '',
    invoice_ids: [] as number[],
    payment_date: getJakartaTodayYmd(),
    amount: '',
    payment_method_id: '',
    reference_number: '',
    destination_account: '',
    proof_filename: '',
    proof_data_url: '',
    notes: '',
  });

  // Expenses & Vendor Bills
  const [expenseCategories, setExpenseCategories] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [pendingExpenses, setPendingExpenses] = useState<any[]>([]);
  const [reviewPendingExp, setReviewPendingExp] = useState<any>(null);
  const [reviewPendingForm, setReviewPendingForm] = useState({
    category_id: '',
    description: '',
    vendor_name: '',
    amount: '',
    transaction_date: getJakartaTodayYmd(),
    payment_status: 'LUNAS' as 'LUNAS' | 'BELUM_DIBAYAR',
    due_date: '',
    source_coa_id: '',
    target_coa_id: '',
    review_notes: '',
  });
  const [submittingReviewExp, setSubmittingReviewExp] = useState(false);
  const [expSearch, setExpSearch] = useState('');
  const [expPeriodFilter, setExpPeriodFilter] = useState(() => getJakartaCurrentMonthYm());
  const [expCatFilter, setExpCatFilter] = useState('ALL');
  const [expStatusFilter, setExpStatusFilter] = useState('ALL');
  const [expPage, setExpPage] = useState(1);
  const [expPageSize, setExpPageSize] = useState(defaultPgSize);
  const [showExpModal, setShowExpModal] = useState(false);
  const [editingExp, setEditingExp] = useState<any>(null);
  const [showCatModal, setShowCatModal] = useState(false);
  const [payBillTarget, setPayBillTarget] = useState<any>(null);
  const [payBillForm, setPayBillForm] = useState({
    pay_coa_id: '',
    paid_date: getJakartaTodayYmd(),
    reference_code: '',
    notes: '',
  });
  const [cancelExpTarget, setCancelExpTarget] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [expForm, setExpForm] = useState({
    category_id: '',
    description: '',
    vendor_name: '',
    amount: '',
    transaction_date: getJakartaTodayYmd(),
    accounting_period: getJakartaCurrentMonthYm(),
    payment_status: 'LUNAS' as 'LUNAS' | 'BELUM_DIBAYAR',
    due_date: '',
    source_coa_id: '',
    payable_coa_id: '',
    target_coa_id: '',
    is_fixed_asset: false,
    useful_life_months: '36',
    salvage_value: '0',
    proof_filename: '',
    proof_data_url: '',
  });
  const [editingCat, setEditingCat] = useState<any>(null);
  const [catForm, setCatForm] = useState({ name: '', is_fixed_asset: false, default_coa_id: '' });

  // Fixed Assets
  const [fixedAssets, setFixedAssets] = useState<any[]>([]);
  const [faSearch, setFaSearch] = useState('');
  const [faStatusFilter, setFaStatusFilter] = useState<'ALL' | 'AKTIF' | 'DIHAPUSBUKUKAN'>('ALL');
  const [deprPeriod, setDeprPeriod] = useState(getJakartaCurrentMonthYm());
  const [showOpeningAssetModal, setShowOpeningAssetModal] = useState(false);
  const [openingAssetForm, setOpeningAssetForm] = useState({
    name: '',
    acquisition_date: getJakartaTodayYmd(),
    acquisition_cost: '',
    accumulated_depreciation: '0',
    useful_life_months: '36',
    salvage_value: '0',
    asset_coa_id: '',
    equity_coa_id: '',
  });
  const [editAssetTarget, setEditAssetTarget] = useState<any>(null);
  const [editAssetForm, setEditAssetForm] = useState({
    name: '',
    useful_life_months: '36',
    salvage_value: '0',
  });
  const [disposeAssetTarget, setDisposeAssetTarget] = useState<any>(null);
  const [disposeAssetForm, setDisposeAssetForm] = useState({
    disposal_date: getJakartaTodayYmd(),
    sale_amount: '0',
    cash_coa_id: '',
    reason: '',
  });

  // Cash/Bank Transfers
  const [transfers, setTransfers] = useState<any[]>([]);
  const [trfPage, setTrfPage] = useState(1);
  const [trfPageSize, setTrfPageSize] = useState(defaultPgSize);
  const [transferForm, setTransferForm] = useState({
    from_coa_id: '',
    to_coa_id: '',
    amount: '',
    transfer_date: getJakartaTodayYmd(),
    reference_code: '',
    description: '',
  });

  // Shared preview & AI modal
  const [proofModal, setProofModal] = useState<ProofPreviewTarget | null>(null);
  const [showAiEntryModal, setShowAiEntryModal] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Other incomes (Pemasukan Lain)
  const [otherIncomes, setOtherIncomes] = useState<any[]>([]);
  const [incSearch, setIncSearch] = useState('');
  const [incPeriodFilter, setIncPeriodFilter] = useState(() => getJakartaCurrentMonthYm());
  const [incStatusFilter, setIncStatusFilter] = useState('ALL');
  const [incPage, setIncPage] = useState(1);
  const [incPageSize, setIncPageSize] = useState(defaultPgSize);
  const [showIncModal, setShowIncModal] = useState(false);
  const [editingInc, setEditingInc] = useState<any>(null);
  const [incForm, setIncForm] = useState({
    description: '',
    payer_name: '',
    amount: '',
    transaction_date: getJakartaTodayYmd(),
    destination_coa_id: '',
    revenue_coa_id: '',
    notes: '',
  });
  const [cancelIncTarget, setCancelIncTarget] = useState<any>(null);
  const [cancelIncReason, setCancelIncReason] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowMpModal(false);
      setEditingMp(null);
      setShowExpModal(false);
      setEditingExp(null);
      setShowCatModal(false);
      setShowIncModal(false);
      setEditingInc(null);
      setCancelIncTarget(null);
      setPayBillTarget(null);
      setCancelExpTarget(null);
      setShowOpeningAssetModal(false);
      setEditAssetTarget(null);
      setDisposeAssetTarget(null);
      setProofModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const canVerifyManual = userRole === 'SUPERADMIN' || Boolean(userPermissions.verify_manual_payments);
  const canManageExpenses = userRole === 'SUPERADMIN' || Boolean(userPermissions.manage_expenses);
  const canRecordCash = userRole === 'SUPERADMIN' || Boolean(userPermissions.record_manual_cash);
  const canRecordBank = userRole === 'SUPERADMIN' || Boolean(userPermissions.record_manual_bank);
  const canUseAiEntry = canManageExpenses || canRecordCash || canRecordBank;

  const loadAll = async () => {
    try {
      const mpQs = new URLSearchParams();
      if (mpPeriodFilter !== 'ALL') mpQs.set('period', mpPeriodFilter);
      if (mpMethodFilter !== 'ALL') mpQs.set('methodCode', mpMethodFilter);
      if (mpStatusFilter !== 'ALL') mpQs.set('status', mpStatusFilter);
      if (mpSearch) mpQs.set('search', mpSearch);

      const [custRes, invRes, pmRes, coaRes, mpRes, pendingMpRes, catRes, expRes, pendingExpRes, incRes, faRes, trfRes, vrRes] = await Promise.all([
        apiFetch('/api/customers'),
        apiFetch('/api/invoices'),
        apiFetch('/api/payment-methods'),
        apiFetch('/api/coa'),
        apiFetch(`/api/manual-payments?${mpQs.toString()}`),
        apiFetch('/api/manual-payments?status=MENUNGGU_VERIFIKASI'),
        apiFetch('/api/expense-categories'),
        apiFetch('/api/expenses'),
        apiFetch('/api/pending-expenses?status=MENUNGGU_ACC').catch(() => []),
        apiFetch('/api/other-incomes'),
        apiFetch('/api/fixed-assets'),
        apiFetch('/api/cash-transfers'),
        apiFetch('/api/vendor-reminders').catch(() => null),
      ]);
      setCustomers(custRes);
      setInvoices(invRes.filter((i: any) => i.status !== 'Dibatalkan'));
      setPaymentMethods(pmRes.filter((p: any) => p.channel_type === 'MANUAL' && p.is_active));
      setCoaList(coaRes);
      setManualPayments(mpRes);
      setPendingManualRows(Array.isArray(pendingMpRes) ? pendingMpRes : []);
      setExpenseCategories(catRes);
      setExpenses(expRes);
      setPendingExpenses(Array.isArray(pendingExpRes) ? pendingExpRes : []);
      setOtherIncomes(Array.isArray(incRes) ? incRes : []);
      setFixedAssets(faRes);
      setTransfers(trfRes);
      if (Array.isArray(vrRes?.reminders)) {
        setDueVendorRemindersCount(
          vrRes.reminders.filter((r: any) =>
            ['TERLAMBAT', 'HARI_INI', 'SEGERA'].includes(r.due_status),
          ).length,
        );
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    setMpPage(1);
    loadAll();
  }, [mpPeriodFilter, mpMethodFilter, mpStatusFilter, mpSearch]);

  const cashBankCoa = useMemo(() => coaList.filter((c) => c.code.startsWith('110') && c.is_active), [coaList]);
  const cashBankExclClearingCoa = useMemo(
    () => coaList.filter((c) => c.code.startsWith('110') && c.code !== '1105' && c.is_active),
    [coaList],
  );
  const revenueAndEquityCoa = useMemo(
    () => coaList.filter((c) => (c.category === 'PENDAPATAN' || c.code === '3101' || c.code === '3102') && c.is_active),
    [coaList],
  );
  const payableCoa = useMemo(
    () => coaList.filter((c) => c.category === 'KEWAJIBAN' && c.code.startsWith('210') && c.is_active),
    [coaList],
  );
  const fixedAssetCoa = useMemo(
    () => coaList.filter((c) => c.code.startsWith('12') && c.normal_balance === 'DEBIT' && c.is_active),
    [coaList],
  );
  const equityCoa = useMemo(() => coaList.filter((c) => c.category === 'EKUITAS' && c.is_active), [coaList]);
  const expenseAndAssetCoa = useMemo(
    () => coaList.filter((c) => (c.category === 'BEBAN' || c.category === 'ASET') && c.is_active),
    [coaList],
  );

  // KPI metrics for Expenses & Assets header
  const currentMonth = getJakartaCurrentMonthYm();
  const accountingMetrics = useMemo(() => {
    const activeExp = expenses.filter((e) => (e.status || 'TERCATAT') !== 'DIBATALKAN');
    const monthExp = activeExp.filter((e) => e.accounting_period === currentMonth);
    const unpaidBills = activeExp.filter((e) => (e.payment_status || 'LUNAS') === 'BELUM_DIBAYAR');
    const activeAssets = fixedAssets.filter((fa) => fa.status === 'AKTIF');
    const totalCashBalance = cashBankCoa.reduce((s, c) => s + Number(c.ending_balance || 0), 0);
    const totalAssetBookValue = activeAssets.reduce(
      (s, fa) => s + Math.max(0, Number(fa.acquisition_cost || 0) - Number(fa.accumulated_depreciation || 0)),
      0,
    );
    return {
      monthTotal: monthExp.reduce((s, e) => s + Number(e.amount || 0), 0),
      monthCount: monthExp.length,
      unpaidCount: unpaidBills.length,
      unpaidTotal: unpaidBills.reduce((s, e) => s + Number(e.amount || 0), 0),
      totalCashBalance,
      activeAssetCount: activeAssets.length,
      totalAssetBookValue,
    };
  }, [expenses, fixedAssets, cashBankCoa, currentMonth]);

  const availableExpensePeriods = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const e of expenses) {
      if (e.accounting_period) set.add(e.accounting_period);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [expenses, currentMonth]);

  const filteredExpenses = useMemo(() => {
    const q = expSearch.trim().toLowerCase();
    const periodList = parsePeriodList(expPeriodFilter);
    const periodSet = periodList.length > 0 ? new Set(periodList) : null;
    return expenses.filter((e) => {
      if (periodSet && !periodSet.has(e.accounting_period)) return false;
      if (expCatFilter !== 'ALL' && String(e.category_id) !== expCatFilter) return false;
      if (expStatusFilter === 'LUNAS') {
        if ((e.status || 'TERCATAT') === 'DIBATALKAN' || (e.payment_status || 'LUNAS') !== 'LUNAS') return false;
      } else if (expStatusFilter === 'BELUM_DIBAYAR') {
        if ((e.status || 'TERCATAT') === 'DIBATALKAN' || (e.payment_status || 'LUNAS') !== 'BELUM_DIBAYAR') return false;
      } else if (expStatusFilter === 'DIBATALKAN') {
        if ((e.status || 'TERCATAT') !== 'DIBATALKAN') return false;
      }
      if (q) {
        const hay = `${e.expense_number} ${e.description} ${e.vendor_name || ''} ${e.category_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, expSearch, expPeriodFilter, expCatFilter, expStatusFilter]);

  const pagedExpenses = useMemo(() => {
    const start = (expPage - 1) * expPageSize;
    return filteredExpenses.slice(start, start + expPageSize);
  }, [filteredExpenses, expPage, expPageSize]);

  useEffect(() => {
    setExpPage(1);
  }, [expSearch, expPeriodFilter, expCatFilter, expStatusFilter]);

  const availableIncomePeriods = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const oi of otherIncomes) {
      if (oi.accounting_period) set.add(oi.accounting_period);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [otherIncomes, currentMonth]);

  const filteredOtherIncomes = useMemo(() => {
    const q = incSearch.trim().toLowerCase();
    const periodList = parsePeriodList(incPeriodFilter);
    const periodSet = periodList.length > 0 ? new Set(periodList) : null;
    return otherIncomes.filter((oi) => {
      if (periodSet && !periodSet.has(oi.accounting_period)) return false;
      if (incStatusFilter !== 'ALL' && oi.status !== incStatusFilter) return false;
      if (q) {
        const hay = `${oi.income_number} ${oi.description} ${oi.payer_name || ''} ${oi.rev_coa_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [otherIncomes, incSearch, incPeriodFilter, incStatusFilter]);

  const pagedOtherIncomes = useMemo(() => {
    const start = (incPage - 1) * incPageSize;
    return filteredOtherIncomes.slice(start, start + incPageSize);
  }, [filteredOtherIncomes, incPage, incPageSize]);

  useEffect(() => {
    setIncPage(1);
  }, [incSearch, incPeriodFilter, incStatusFilter]);

  const filteredAssets = useMemo(() => {
    const q = faSearch.trim().toLowerCase();
    return fixedAssets.filter((fa) => {
      if (faStatusFilter !== 'ALL' && fa.status !== faStatusFilter) return false;
      if (q && !`${fa.asset_code} ${fa.name} ${fa.asset_coa_name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [fixedAssets, faSearch, faStatusFilter]);

  const pendingDeprCount = useMemo(() => {
    return fixedAssets.filter((a) => {
      if (a.status !== 'AKTIF') return false;
      if (String(a.acquisition_date || '').slice(0, 7) > deprPeriod) return false;
      if (a.last_depreciation_period === deprPeriod) return false;
      const rem = Number(a.acquisition_cost || 0) - Number(a.salvage_value || 0) - Number(a.accumulated_depreciation || 0);
      return rem > 0.01 && Number(a.monthly_depreciation || 0) > 0;
    }).length;
  }, [fixedAssets, deprPeriod]);

  const pagedTransfers = useMemo(() => {
    const start = (trfPage - 1) * trfPageSize;
    return transfers.slice(start, start + trfPageSize);
  }, [transfers, trfPage, trfPageSize]);

  const pagedManualPayments = useMemo(() => {
    const start = (mpPage - 1) * mpPageSize;
    return manualPayments.slice(start, start + mpPageSize);
  }, [manualPayments, mpPage, mpPageSize]);

  const pendingManualInvoiceMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const mp of pendingManualRows) {
      if (mp.verification_status !== 'MENUNGGU_VERIFIKASI') continue;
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
  }, [pendingManualRows]);

  const editingMpInvoiceIds = useMemo(() => {
    if (!editingMp) return [] as number[];
    let ids: number[] = [];
    if (editingMp.invoice_ids_json) {
      try {
        const parsed = JSON.parse(editingMp.invoice_ids_json);
        if (Array.isArray(parsed)) ids = parsed.map(Number).filter((n: number) => n > 0);
      } catch {
        // ignore
      }
    }
    if (ids.length === 0 && editingMp.invoice_id) ids = [Number(editingMp.invoice_id)];
    return Array.from(new Set(ids));
  }, [editingMp]);

  const selectedCustomerUnpaidInvoices = useMemo(() => {
    if (!mpForm.customer_id) return [];
    const ownSet = new Set(editingMpInvoiceIds);
    return invoices.filter(
      (i) =>
        String(i.customer_id) === String(mpForm.customer_id) &&
        ((i.status !== 'Lunas' && Number(i.remaining_amount || 0) > 0) || ownSet.has(i.id)),
    );
  }, [invoices, mpForm.customer_id, editingMpInvoiceIds]);

  const lookupCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(lookupCustId)) || null,
    [customers, lookupCustId],
  );

  const lookupUnpaidInvoices = useMemo(() => {
    if (!lookupCustId) return [];
    return invoices.filter(
      (i) =>
        String(i.customer_id) === String(lookupCustId) &&
        i.status !== 'Lunas' &&
        Number(i.remaining_amount || 0) > 0,
    );
  }, [invoices, lookupCustId]);

  const lookupUnpaidTotal = useMemo(
    () => lookupUnpaidInvoices.reduce((s, i) => s + Number(i.remaining_amount || 0), 0),
    [lookupUnpaidInvoices],
  );

  const openManualPaymentFromLookup = () => {
    if (!lookupCustId) return;
    const available = lookupUnpaidInvoices.filter((inv) => !pendingManualInvoiceMap.has(inv.id));
    const sum = available.reduce((s, i) => s + Number(i.remaining_amount || 0), 0);
    setEditingMp(null);
    setMpForm({
      customer_id: lookupCustId,
      invoice_ids: available.map((i) => i.id),
      payment_date: getJakartaTodayYmd(),
      amount: available.length > 0 ? String(Math.round(sum)) : '',
      payment_method_id: '',
      reference_number: '',
      destination_account: '',
      proof_filename: '',
      proof_data_url: '',
      notes: '',
    });
    setShowMpModal(true);
  };

  const openEditMpModal = (mp: any) => {
    let ids: number[] = [];
    if (mp.invoice_ids_json) {
      try {
        const parsed = JSON.parse(mp.invoice_ids_json);
        if (Array.isArray(parsed)) ids = parsed.map(Number).filter((n: number) => n > 0);
      } catch {
        // ignore
      }
    }
    if (ids.length === 0 && mp.invoice_id) ids = [Number(mp.invoice_id)];
    setEditingMp(mp);
    setMpForm({
      customer_id: String(mp.customer_id),
      invoice_ids: Array.from(new Set(ids)),
      payment_date: mp.payment_date || getJakartaTodayYmd(),
      amount: String(mp.amount || ''),
      payment_method_id: String(mp.payment_method_id || ''),
      reference_number: mp.reference_number || '',
      destination_account: mp.destination_account || '',
      proof_filename: mp.proof_filename || '',
      proof_data_url: mp.proof_data_url || '',
      notes: mp.notes || '',
    });
    setShowMpModal(true);
  };

  const toggleMpInvoice = (inv: any) => {
    const pendingPayNo = pendingManualInvoiceMap.get(inv.id);
    if (pendingPayNo && (!editingMp || pendingPayNo !== editingMp.payment_number)) return;
    setMpForm((prev) => {
      const exists = prev.invoice_ids.includes(inv.id);
      const nextIds = exists
        ? prev.invoice_ids.filter((id) => id !== inv.id)
        : Array.from(new Set([...prev.invoice_ids, inv.id]));
      const sum = selectedCustomerUnpaidInvoices
        .filter((i) => nextIds.includes(i.id))
        .reduce((s, i) => s + Number(i.remaining_amount || 0), 0);
      return {
        ...prev,
        invoice_ids: nextIds,
        amount: nextIds.length > 0 && !editingMp ? String(Math.round(sum)) : prev.amount || (nextIds.length > 0 ? String(Math.round(sum)) : ''),
      };
    });
  };

  const handleSaveManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingMp) return;
    setSubmittingMp(true);
    setFeedback(null);
    try {
      const uniqueIds = Array.from(new Set(mpForm.invoice_ids));
      if (editingMp) {
        const res = await apiFetch(`/api/manual-payments/${editingMp.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...mpForm,
            customer_id: Number(mpForm.customer_id),
            invoice_ids: uniqueIds,
            invoice_id: uniqueIds.length > 0 ? uniqueIds[0] : null,
            payment_method_id: Number(mpForm.payment_method_id),
            amount: Number(mpForm.amount),
          }),
        });
        setShowMpModal(false);
        setEditingMp(null);
        setFeedback({
          type: 'ok',
          text: res.journalId
            ? `Pembayaran manual ${editingMp.payment_number} berhasil diperbarui & dijurnal ulang (Jurnal #${res.journalId}).`
            : `Pembayaran manual ${editingMp.payment_number} berhasil diperbarui.`,
        });
      } else {
        await apiFetch('/api/manual-payments', {
          method: 'POST',
          body: JSON.stringify({
            ...mpForm,
            customer_id: Number(mpForm.customer_id),
            invoice_ids: uniqueIds,
            invoice_id: uniqueIds.length > 0 ? uniqueIds[0] : null,
            payment_method_id: Number(mpForm.payment_method_id),
            amount: Number(mpForm.amount),
          }),
        });
        setShowMpModal(false);
        setFeedback({
          type: 'ok',
          text: 'Pembayaran manual dicatat. Menunggu verifikasi Admin Keuangan sebelum jurnal diposting.',
        });
      }
      setMpForm({
        customer_id: '',
        invoice_ids: [],
        payment_date: getJakartaTodayYmd(),
        amount: '',
        payment_method_id: '',
        reference_number: '',
        destination_account: '',
        proof_filename: '',
        proof_data_url: '',
        notes: '',
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingMp(false);
    }
  };

  const handleVerifyManualPayment = async (id: number, approve: boolean) => {
    if (verifyingMpId === id) return;
    setVerifyingMpId(id);
    try {
      const res = await apiFetch(`/api/manual-payments/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      });
      setFeedback({
        type: 'ok',
        text: approve
          ? `Pembayaran manual terverifikasi & dibukukan ke Jurnal #${res.journalId}.`
          : 'Pembayaran manual ditolak.',
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setVerifyingMpId(null);
    }
  };

  const openReviewPendingExpense = (pe: any) => {
    setReviewPendingExp(pe);
    setReviewPendingForm({
      category_id: String(pe.category_id || ''),
      description: String(pe.description || ''),
      vendor_name: String(pe.vendor_name || ''),
      amount: String(pe.amount || ''),
      transaction_date: String(pe.transaction_date || getJakartaTodayYmd()).slice(0, 10),
      payment_status: pe.payment_status === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : 'LUNAS',
      due_date: String(pe.due_date || ''),
      source_coa_id: String(pe.source_coa_id || ''),
      target_coa_id: String(pe.target_coa_id || ''),
      review_notes: '',
    });
  };

  const handleApprovePendingExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewPendingExp || submittingReviewExp) return;
    setSubmittingReviewExp(true);
    try {
      const res = await apiFetch(`/api/pending-expenses/${reviewPendingExp.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          category_id: Number(reviewPendingForm.category_id),
          description: reviewPendingForm.description.trim(),
          vendor_name: reviewPendingForm.vendor_name.trim(),
          amount: Number(reviewPendingForm.amount),
          transaction_date: reviewPendingForm.transaction_date,
          payment_status: reviewPendingForm.payment_status,
          due_date: reviewPendingForm.due_date,
          source_coa_id: Number(reviewPendingForm.source_coa_id),
          target_coa_id: Number(reviewPendingForm.target_coa_id),
          review_notes: reviewPendingForm.review_notes.trim(),
        }),
      });
      setReviewPendingExp(null);
      setFeedback({
        type: 'ok',
        text: `Pengeluaran disetujui & dibukukan: ${res.expense_number} (${res.journal_number || `Jurnal #${res.journalId}`}).`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingReviewExp(false);
    }
  };

  const handleRejectPendingExpense = async () => {
    if (!reviewPendingExp || submittingReviewExp) return;
    setSubmittingReviewExp(true);
    try {
      await apiFetch(`/api/pending-expenses/${reviewPendingExp.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: reviewPendingForm.review_notes.trim() || 'Ditolak saat review jurnal' }),
      });
      const ref = reviewPendingExp.ref_number;
      setReviewPendingExp(null);
      setFeedback({ type: 'ok', text: `Pengeluaran ${ref} ditolak. Tidak ada jurnal yang dibuat.` });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingReviewExp(false);
    }
  };

  const openNewExpenseModal = () => {
    const defaultPayable = payableCoa.find((c) => c.code === '2101') || payableCoa[0];
    setEditingExp(null);
    setExpForm({
      category_id: '',
      description: '',
      vendor_name: '',
      amount: '',
      transaction_date: getJakartaTodayYmd(),
      accounting_period: getJakartaCurrentMonthYm(),
      payment_status: 'LUNAS',
      due_date: '',
      source_coa_id: cashBankCoa[0] ? String(cashBankCoa[0].id) : '',
      payable_coa_id: defaultPayable ? String(defaultPayable.id) : '',
      target_coa_id: '',
      is_fixed_asset: false,
      useful_life_months: '36',
      salvage_value: '0',
      proof_filename: '',
      proof_data_url: '',
    });
    setShowExpModal(true);
  };

  const duplicateExpenseToModal = (e: any) => {
    const today = getJakartaTodayYmd();
    const defaultPayable = payableCoa.find((c) => c.code === '2101') || payableCoa[0];
    const isBill = (e.payment_status || 'LUNAS') === 'BELUM_DIBAYAR';
    setEditingExp(null);
    setExpForm({
      category_id: String(e.category_id),
      description: e.description,
      vendor_name: e.vendor_name || '',
      amount: String(e.amount),
      transaction_date: today,
      accounting_period: today.slice(0, 7),
      payment_status: isBill ? 'BELUM_DIBAYAR' : 'LUNAS',
      due_date: '',
      source_coa_id: !isBill ? String(e.source_coa_id) : cashBankCoa[0] ? String(cashBankCoa[0].id) : '',
      payable_coa_id: isBill ? String(e.source_coa_id) : defaultPayable ? String(defaultPayable.id) : '',
      target_coa_id: String(e.target_coa_id),
      is_fixed_asset: Boolean(e.is_fixed_asset),
      useful_life_months: '36',
      salvage_value: '0',
      proof_filename: '',
      proof_data_url: '',
    });
    setShowExpModal(true);
  };

  const openEditExpenseModal = (e: any) => {
    const defaultPayable = payableCoa.find((c) => c.code === '2101') || payableCoa[0];
    const isBill = (e.payment_status || 'LUNAS') === 'BELUM_DIBAYAR';
    const hasSettlement = Boolean(e.settlement_journal_id);
    const linkedAsset = fixedAssets.find((fa) => Number(fa.expense_id) === Number(e.id));
    setEditingExp(e);
    setExpForm({
      category_id: String(e.category_id),
      description: e.description || '',
      vendor_name: e.vendor_name || '',
      amount: String(e.amount || ''),
      transaction_date: e.transaction_date || getJakartaTodayYmd(),
      accounting_period: e.accounting_period || (e.transaction_date || getJakartaTodayYmd()).slice(0, 7),
      payment_status: isBill ? 'BELUM_DIBAYAR' : 'LUNAS',
      due_date: e.due_date || '',
      source_coa_id: !isBill && !hasSettlement ? String(e.source_coa_id) : cashBankCoa[0] ? String(cashBankCoa[0].id) : '',
      payable_coa_id: isBill || hasSettlement ? String(e.source_coa_id) : defaultPayable ? String(defaultPayable.id) : '',
      target_coa_id: String(e.target_coa_id || ''),
      is_fixed_asset: Boolean(e.is_fixed_asset),
      useful_life_months: String(linkedAsset?.useful_life_months || 36),
      salvage_value: String(linkedAsset?.salvage_value || 0),
      proof_filename: e.proof_filename || '',
      proof_data_url: e.proof_data_url || '',
    });
    setShowExpModal(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const isBill = expForm.payment_status === 'BELUM_DIBAYAR';
      const usesPayable = isBill || Boolean(editingExp?.settlement_journal_id);
      const payload = {
        ...expForm,
        category_id: Number(expForm.category_id),
        source_coa_id: usesPayable ? Number(expForm.payable_coa_id || 0) : Number(expForm.source_coa_id),
        payable_coa_id: usesPayable ? Number(expForm.payable_coa_id || 0) : undefined,
        target_coa_id: expForm.target_coa_id ? Number(expForm.target_coa_id) : undefined,
        amount: Number(expForm.amount),
        useful_life_months: Number(expForm.useful_life_months || 36),
        salvage_value: Number(expForm.salvage_value || 0),
      };
      if (editingExp) {
        const res = await apiFetch(`/api/expenses/${editingExp.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setShowExpModal(false);
        setEditingExp(null);
        setFeedback({
          type: 'ok',
          text: `Pengeluaran ${res.expense_number} berhasil diperbarui & jurnal penyesuaiannya telah dibukukan (Jurnal #${res.journal_id}).`,
        });
      } else {
        const res = await apiFetch('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShowExpModal(false);
        setFeedback({
          type: 'ok',
          text: expForm.is_fixed_asset
            ? `Pembelian aset tetap (${res.expense_number}) dicatat & didaftarkan ke daftar penyusutan.`
            : isBill
            ? `Tagihan vendor (${res.expense_number}) dicatat ke Utang Usaha. Klik "Bayar" saat sudah dilunasi.`
            : `Pengeluaran operasional (${res.expense_number}) dicatat beserta jurnal double-entry.`,
        });
      }
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handlePayVendorBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payBillTarget) return;
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/expenses/${payBillTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          pay_coa_id: Number(payBillForm.pay_coa_id),
          paid_date: payBillForm.paid_date,
          reference_code: payBillForm.reference_code,
          notes: payBillForm.notes,
        }),
      });
      setPayBillTarget(null);
      setFeedback({
        type: 'ok',
        text: `Hutang tagihan ${payBillTarget.expense_number} berhasil dilunasi (Jurnal #${res.settlement_journal_id}).`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleConfirmCancelExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelExpTarget) return;
    try {
      const res = await apiFetch(`/api/expenses/${cancelExpTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      setCancelExpTarget(null);
      setCancelReason('');
      setFeedback({
        type: 'ok',
        text: res.reversal_journal_id
          ? `Pengeluaran ${cancelExpTarget.expense_number} dibatalkan dengan jurnal pembalik #${res.reversal_journal_id}.`
          : `Pengeluaran ${cancelExpTarget.expense_number} berhasil dibatalkan.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const openNewIncomeModal = () => {
    setEditingInc(null);
    setIncForm({
      description: '',
      payer_name: '',
      amount: '',
      transaction_date: getJakartaTodayYmd(),
      destination_coa_id: cashBankExclClearingCoa[0] ? String(cashBankExclClearingCoa[0].id) : '',
      revenue_coa_id:
        revenueAndEquityCoa.find((c) => c.code === '4109')?.id?.toString() ||
        (revenueAndEquityCoa[0] ? String(revenueAndEquityCoa[0].id) : ''),
      notes: '',
    });
    setShowIncModal(true);
  };

  const openEditIncomeModal = (oi: any) => {
    setEditingInc(oi);
    setIncForm({
      description: oi.description || '',
      payer_name: oi.payer_name || '',
      amount: String(oi.amount || ''),
      transaction_date: oi.transaction_date || getJakartaTodayYmd(),
      destination_coa_id: String(oi.destination_coa_id || ''),
      revenue_coa_id: String(oi.revenue_coa_id || ''),
      notes: oi.notes || '',
    });
    setShowIncModal(true);
  };

  const handleSaveOtherIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const payload = {
        ...incForm,
        amount: Number(incForm.amount),
        destination_coa_id: Number(incForm.destination_coa_id),
        revenue_coa_id: Number(incForm.revenue_coa_id),
      };
      if (editingInc) {
        const res = await apiFetch(`/api/other-incomes/${editingInc.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setShowIncModal(false);
        setEditingInc(null);
        setFeedback({
          type: 'ok',
          text: `Pemasukan ${res.income_number} berhasil diperbarui & dijurnal ulang (Jurnal #${res.journal_id}).`,
        });
      } else {
        const res = await apiFetch('/api/other-incomes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShowIncModal(false);
        setFeedback({
          type: 'ok',
          text: `Pemasukan ${res.income_number} berhasil dicatat ke pembukuan (Jurnal #${res.journal_id}).`,
        });
      }
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleConfirmCancelIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelIncTarget) return;
    try {
      await apiFetch(`/api/other-incomes/${cancelIncTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelIncReason }),
      });
      setCancelIncTarget(null);
      setCancelIncReason('');
      setFeedback({
        type: 'ok',
        text: `Pemasukan ${cancelIncTarget.income_number} berhasil dibatalkan beserta jurnal pembaliknya.`,
      });
      loadAll();
      window.dispatchEvent(new Event('perwira:refresh-alerts'));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCat) {
        await apiFetch(`/api/expense-categories/${editingCat.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: catForm.name,
            is_fixed_asset: catForm.is_fixed_asset,
            default_coa_id: Number(catForm.default_coa_id),
          }),
        });
        setFeedback({ type: 'ok', text: `Kategori "${catForm.name}" diperbarui.` });
      } else {
        await apiFetch('/api/expense-categories', {
          method: 'POST',
          body: JSON.stringify({
            ...catForm,
            default_coa_id: Number(catForm.default_coa_id),
          }),
        });
        setFeedback({ type: 'ok', text: `Kategori "${catForm.name}" berhasil ditambahkan.` });
      }
      setEditingCat(null);
      setCatForm({ name: '', is_fixed_asset: false, default_coa_id: '' });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleToggleCategoryActive = async (c: any) => {
    try {
      await apiFetch(`/api/expense-categories/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !c.is_active }),
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch('/api/cash-transfers', {
        method: 'POST',
        body: JSON.stringify({
          from_coa_id: Number(transferForm.from_coa_id),
          to_coa_id: Number(transferForm.to_coa_id),
          amount: Number(transferForm.amount),
          transfer_date: transferForm.transfer_date,
          reference_code: transferForm.reference_code,
          notes: transferForm.description,
        }),
      });
      setTransferForm({
        from_coa_id: '',
        to_coa_id: '',
        amount: '',
        transfer_date: getJakartaTodayYmd(),
        reference_code: '',
        description: '',
      });
      setFeedback({
        type: 'ok',
        text: `Transfer antar kas/bank sebesar ${formatRp(res.amount)} berhasil dibukukan (${res.journal_number}).`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRunDepreciation = async () => {
    try {
      const res = await apiFetch('/api/fixed-assets/depreciate', {
        method: 'POST',
        body: JSON.stringify({ period: deprPeriod }),
      });
      setFeedback({
        type: 'ok',
        text: `Penyusutan periode ${res.period} selesai: ${res.processed} aset tetap disusutkan ke jurnal.`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleCreateOpeningAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch('/api/fixed-assets/opening', {
        method: 'POST',
        body: JSON.stringify({
          name: openingAssetForm.name,
          acquisition_date: openingAssetForm.acquisition_date,
          acquisition_cost: Number(openingAssetForm.acquisition_cost),
          accumulated_depreciation: Number(openingAssetForm.accumulated_depreciation || 0),
          useful_life_months: Number(openingAssetForm.useful_life_months || 36),
          salvage_value: Number(openingAssetForm.salvage_value || 0),
          asset_coa_id: Number(openingAssetForm.asset_coa_id),
          equity_coa_id: openingAssetForm.equity_coa_id ? Number(openingAssetForm.equity_coa_id) : undefined,
        }),
      });
      setShowOpeningAssetModal(false);
      setFeedback({
        type: 'ok',
        text: `Aset tetap awal ${res.asset_code} berhasil didaftarkan ke daftar aset & saldo modal awal.`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleUpdateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAssetTarget) return;
    try {
      await apiFetch(`/api/fixed-assets/${editAssetTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editAssetForm.name,
          useful_life_months: Number(editAssetForm.useful_life_months),
          salvage_value: Number(editAssetForm.salvage_value || 0),
        }),
      });
      setEditAssetTarget(null);
      setFeedback({ type: 'ok', text: `Data aset ${editAssetTarget.asset_code} berhasil diperbarui.` });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleDisposeAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposeAssetTarget) return;
    try {
      const res = await apiFetch(`/api/fixed-assets/${disposeAssetTarget.id}/dispose`, {
        method: 'POST',
        body: JSON.stringify({
          disposal_date: disposeAssetForm.disposal_date,
          sale_amount: Number(disposeAssetForm.sale_amount || 0),
          cash_coa_id: Number(disposeAssetForm.sale_amount || 0) > 0 ? Number(disposeAssetForm.cash_coa_id) : undefined,
          reason: disposeAssetForm.reason,
        }),
      });
      setDisposeAssetTarget(null);
      setFeedback({
        type: 'ok',
        text: `Aset ${disposeAssetTarget.asset_code} berhasil dihapusbukukan / dilepas (Jurnal #${res.journal_id}).`,
      });
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const exportExpensesExcel = () => {
    const rows = filteredExpenses.map((e) => ({
      No_Bukti: e.expense_number,
      Tanggal: e.transaction_date,
      Periode: e.accounting_period,
      Kategori: e.category_name,
      Jenis: e.is_fixed_asset ? 'Aset Tetap' : 'Operasional',
      Vendor: e.vendor_name || '-',
      Deskripsi: e.description,
      Rekening_Atau_Utang: `${e.source_coa_code} — ${e.source_coa_name}`,
      Status_Bayar: e.payment_status || 'LUNAS',
      Status_Dokumen: e.status || 'TERCATAT',
      Nominal: e.amount,
    }));
    exportToExcel(rows, `pengeluaran-${expPeriodFilter}.xlsx`, 'Pengeluaran');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {isManualOnlyMode
              ? userRole === 'KASIR'
                ? 'Pembayaran Manual'
                : 'Verifikasi Manual'
              : 'Kas, Biaya & Aset'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isManualOnlyMode
              ? userRole === 'KASIR'
                ? 'Catat penerimaan tunai atau transfer bank pelanggan beserta bukti.'
                : 'Antrian verifikasi pembayaran manual yang menunggu pengesahan.'
              : 'Pengeluaran, pemasukan lain, transfer antar kas/bank, dan aset tetap.'}
          </p>
        </div>

        {!isManualOnlyMode && canManageExpenses && (
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              onClick={() => setSubTab('expenses')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'expenses' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Pengeluaran & Hutang ({expenses.length})
              {pendingExpenses.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500 text-white">
                  {pendingExpenses.length} ACC
                </span>
              )}
            </button>
            <button
              onClick={() => setSubTab('incomes')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'incomes' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Pemasukan Lain ({otherIncomes.length})
            </button>
            <button
              onClick={() => setSubTab('transfers')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'transfers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Transfer Kas/Bank ({transfers.length})
            </button>
            <button
              onClick={() => setSubTab('assets')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'assets' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              Aset Tetap ({fixedAssets.length})
            </button>
            <button
              onClick={() => setSubTab('reminders')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'reminders' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              Pengingat Vendor
              {dueVendorRemindersCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-600 text-white">
                  {dueVendorRemindersCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* KPI SUMMARY CARDS (Expenses & Assets mode) */}
      {!isManualOnlyMode && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500">Pengeluaran Bulan Ini ({formatBillingPeriodID(currentMonth)})</div>
            <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">
              {formatRp(accountingMetrics.monthTotal)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{accountingMetrics.monthCount} transaksi tercatat</div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSubTab('expenses');
              setExpStatusFilter((prev) => (prev === 'BELUM_DIBAYAR' ? 'ALL' : 'BELUM_DIBAYAR'));
            }}
            className={`text-left border rounded-xl p-4 transition-colors ${
              expStatusFilter === 'BELUM_DIBAYAR' && subTab === 'expenses'
                ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                : 'bg-white border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-amber-800">Hutang Tagihan Vendor</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                {accountingMetrics.unpaidCount} belum lunas
              </span>
            </div>
            <div className="text-lg font-bold text-amber-900 font-mono tabular-nums mt-1">
              {formatRp(accountingMetrics.unpaidTotal)}
            </div>
            <div className="text-[11px] text-amber-700 mt-0.5">Klik untuk filter tagihan belum dibayar</div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('transfers')}
            className="text-left bg-white border border-slate-200 hover:border-sky-300 rounded-xl p-4 transition-colors"
          >
            <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5 text-sky-600" />
              Total Saldo Kas & Bank (110x)
            </div>
            <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums mt-1">
              {formatRp(accountingMetrics.totalCashBalance)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{cashBankCoa.length} rekening kas/bank aktif</div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('assets')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors"
          >
            <div className="text-[11px] font-medium text-slate-500">Nilai Buku Aset Tetap Aktif</div>
            <div className="text-lg font-bold text-indigo-900 font-mono tabular-nums mt-1">
              {formatRp(accountingMetrics.totalAssetBookValue)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{accountingMetrics.activeAssetCount} aset aktif terdaftar</div>
          </button>
        </div>
      )}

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

      {/* SUBTAB 1: PEMBAYARAN MANUAL */}
      {subTab === 'manual' && (
        <div className="space-y-4">
          {/* PANEL CEK TUNGGAKAN PELANGGAN (KASIR / LOKET) */}
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-sky-950">Cek Tunggakan Pelanggan (Loket Kasir)</h3>
                <p className="text-xs text-sky-800">
                  Pilih pelanggan untuk melihat sisa tagihan belum lunas dan langsung mencatat pembayaran.
                </p>
              </div>
              <div className="w-full sm:w-80">
                <SearchableCustomerSelect
                  customers={customers}
                  value={lookupCustId}
                  onChange={setLookupCustId}
                  allowEmpty
                  emptyLabel="-- Pilih / Cari Pelanggan --"
                  placeholder="Cari nama, HP, atau kode pelanggan..."
                />
              </div>
            </div>

            {lookupCustomer && (
              <div className="bg-white border border-sky-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">
                      {lookupCustomer.name}{' '}
                      <span className="font-mono font-normal text-slate-500">
                        ({lookupCustomer.phone || 'Tanpa HP'} · {lookupCustomer.status})
                      </span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {lookupUnpaidInvoices.length} tagihan belum lunas · Total Tunggakan:{' '}
                      <strong className="font-mono text-rose-700">{formatRp(lookupUnpaidTotal)}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openManualPaymentFromLookup}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Catat Bayar Sekarang
                  </button>
                </div>

                {lookupUnpaidInvoices.length > 0 && (
                  <div className="border-t border-slate-100 pt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {lookupUnpaidInvoices.map((inv) => {
                      const pendingNo = pendingManualInvoiceMap.get(inv.id);
                      return (
                        <div
                          key={inv.id}
                          className="text-xs p-2 rounded border border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-medium text-slate-900 truncate">{inv.invoice_number}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatBillingPeriodID(inv.billing_period)} · JT {formatDateID(inv.due_date)}
                            </div>
                            {pendingNo && (
                              <div className="text-[10px] text-amber-800 font-medium">
                                Antrean verifikasi ({pendingNo})
                              </div>
                            )}
                          </div>
                          <div className="font-mono font-semibold text-rose-700 shrink-0">
                            {formatRp(inv.remaining_amount)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={mpSearch}
                  onChange={(e) => setMpSearch(e.target.value)}
                  placeholder="Cari no. bukti, pelanggan, ref..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <MultiMonthPicker
                value={mpPeriodFilter}
                onChange={setMpPeriodFilter}
                currentYm={currentMonth}
                align="left"
                ariaLabel="Filter bulan pembayaran manual"
              />
              <select
                value={mpMethodFilter}
                onChange={(e) => setMpMethodFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="ALL">Semua Metode Manual</option>
                {paymentMethods.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={mpStatusFilter}
                onChange={(e) => setMpStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Status Verifikasi</option>
                <option value="MENUNGGU_VERIFIKASI">Menunggu Verifikasi</option>
                <option value="TERVERIFIKASI">Terverifikasi</option>
                <option value="DITOLAK">Ditolak</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canUseAiEntry && (
                <button
                  type="button"
                  onClick={() => setShowAiEntryModal(true)}
                  className="px-3 py-2 text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200 rounded-lg hover:bg-sky-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Input Cepat AI
                </button>
              )}
              <button
                onClick={() => {
                  setEditingMp(null);
                  setMpForm({
                    customer_id: '',
                    invoice_ids: [],
                    payment_date: getJakartaTodayYmd(),
                    amount: '',
                    payment_method_id: '',
                    reference_number: '',
                    destination_account: '',
                    proof_filename: '',
                    proof_data_url: '',
                    notes: '',
                  });
                  setShowMpModal(true);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Catat Pembayaran Manual
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">No. Bukti</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Pelanggan / Invoice</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Metode & Ref Transfer</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Nominal</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Petugas</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Status Verifikasi</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Aksi & Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedManualPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Belum ada pembayaran manual tercatat sesuai filter.
                    </td>
                  </tr>
                ) : (
                  pagedManualPayments.map((mp) => (
                    <tr key={mp.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap">{mp.payment_number}</td>
                      <td className="py-2.5 px-4 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateID(mp.payment_date)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{mp.customer_name}</div>
                        <div className="font-mono text-slate-500">
                          {mp.invoice_summary || mp.invoice_number || 'Tanpa Invoice'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span className="text-slate-900">{mp.payment_method_name}</span>
                          {mp.is_telegram_bot && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold">
                              Bot Tele
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-slate-500">
                          {mp.reference_number || mp.destination_account || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-medium tabular-nums whitespace-nowrap">
                        {formatRp(mp.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{mp.received_by_name || '-'}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            mp.verification_status === 'TERVERIFIKASI'
                              ? 'text-emerald-700'
                              : mp.verification_status === 'DITOLAK'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {mp.verification_status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {(() => {
                          const isPending = mp.verification_status === 'MENUNGGU_VERIFIKASI';
                          const isVerified = mp.verification_status === 'TERVERIFIKASI';
                          const isCash = mp.payment_method_code === 'CASH';
                          const canEditThisMp =
                            (isPending && (canVerifyManual || (isCash ? canRecordCash : canRecordBank))) ||
                            (isVerified && canVerifyManual);
                          const hasMenuItems =
                            canEditThisMp || Boolean(mp.proof_data_url) || (canVerifyManual && isPending);
                          return (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {canVerifyManual && isPending && (
                                <button
                                  type="button"
                                  disabled={verifyingMpId === mp.id}
                                  onClick={() => setReviewMpTarget(mp)}
                                  className="px-2.5 py-1 bg-emerald-700 text-white rounded-md text-[11px] font-medium hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" />
                                  Tinjau / Sah
                                </button>
                              )}
                              {hasMenuItems ? (
                                <RowActionsMenu
                                  triggerTitle={`Aksi ${mp.payment_number}`}
                                  items={[
                                    {
                                      key: 'edit',
                                      label: 'Edit Pembayaran',
                                      icon: <Edit3 className="w-3.5 h-3.5" />,
                                      hidden: !canEditThisMp,
                                      onClick: () => openEditMpModal(mp),
                                    },
                                    {
                                      key: 'proof',
                                      label: 'Lihat Bukti Transfer',
                                      icon: <Eye className="w-3.5 h-3.5" />,
                                      hidden: !mp.proof_data_url,
                                      onClick: () =>
                                        setProofModal({
                                          title: `Bukti Pembayaran ${mp.payment_number}`,
                                          subtitle: `${mp.customer_name} · ${mp.payment_method_name} · ${formatRp(mp.amount)}`,
                                          dataUrl: mp.proof_data_url,
                                        }),
                                    },
                                    {
                                      key: 'reject',
                                      label: 'Tolak Pembayaran',
                                      icon: <X className="w-3.5 h-3.5" />,
                                      tone: 'danger',
                                      hidden: !(canVerifyManual && isPending),
                                      disabled: verifyingMpId === mp.id,
                                      confirmLabel: 'Yakin tolak pembayaran?',
                                      onClick: () => handleVerifyManualPayment(mp.id, false),
                                    },
                                  ]}
                                />
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            total={manualPayments.length}
            page={mpPage}
            pageSize={mpPageSize}
            onPageChange={setMpPage}
            onPageSizeChange={setMpPageSize}
          />
        </div>
        </div>
      )}

      {/* SUBTAB 2: PENGELUARAN & HUTANG VENDOR */}
      {subTab === 'expenses' && (
        <div className="space-y-4">
          {pendingExpenses.length > 0 && (
            <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-950">
                    Antrean Review Pengeluaran Bot Telegram ({pendingExpenses.length})
                  </h3>
                  <p className="text-xs text-amber-800">
                    Belum masuk buku besar / jurnal. Tinjau akun Debit/Kredit, kategori, dan nominal sebelum di-ACC.
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-amber-900 tabular-nums">
                  Total: {formatRp(pendingExpenses.reduce((s, r) => s + Number(r.amount || 0), 0))}
                </span>
              </div>
              <div className="space-y-2">
                {pendingExpenses.map((pe) => (
                  <div
                    key={pe.id}
                    className="bg-white border border-amber-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">{pe.ref_number}</span>
                        <span className="text-slate-500">{formatDateID(pe.transaction_date)}</span>
                        {pe.telegram_username && (
                          <span className="text-[11px] text-sky-700 font-medium">@{pe.telegram_username}</span>
                        )}
                      </div>
                      <div className="font-medium text-slate-900 truncate">
                        {pe.description}
                        {pe.vendor_name ? ` · ${pe.vendor_name}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
                        Dr {pe.target_coa_code} {pe.target_coa_name} / Cr {pe.source_coa_code} {pe.source_coa_name} ·{' '}
                        {pe.category_name}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold text-rose-700 tabular-nums text-sm">
                        {formatRp(pe.amount)}
                      </span>
                      {canManageExpenses && (
                        <button
                          type="button"
                          onClick={() => openReviewPendingExpense(pe)}
                          className="px-3 py-1.5 text-xs font-semibold bg-amber-700 text-white rounded-lg hover:bg-amber-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Review Jurnal & ACC
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  placeholder="Cari no. bukti, deskripsi, vendor..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <MultiMonthPicker
                value={expPeriodFilter}
                onChange={setExpPeriodFilter}
                currentYm={currentMonth}
                align="left"
                ariaLabel="Filter bulan pengeluaran"
              />
              <select
                value={expCatFilter}
                onChange={(e) => setExpCatFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Kategori</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={expStatusFilter}
                onChange={(e) => setExpStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
              >
                <option value="ALL">Semua Status</option>
                <option value="LUNAS">Sudah Dibayar (Lunas)</option>
                <option value="BELUM_DIBAYAR">Hutang Vendor (Belum Bayar)</option>
                <option value="DIBATALKAN">Dibatalkan</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {canUseAiEntry && (
                <button
                  type="button"
                  onClick={() => setShowAiEntryModal(true)}
                  className="px-3 py-2 text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200 rounded-lg hover:bg-sky-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Input Cepat AI
                </button>
              )}
              <button
                type="button"
                onClick={exportExpensesExcel}
                className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingCat(null);
                  setCatForm({ name: '', is_fixed_asset: false, default_coa_id: '' });
                  setShowCatModal(true);
                }}
                className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Tags className="w-3.5 h-3.5" />
                Kelola Kategori
              </button>
              <button
                type="button"
                onClick={openNewExpenseModal}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Catat Pengeluaran
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <span>
              Menampilkan <strong>{filteredExpenses.length}</strong> transaksi · Total (tercatat):{' '}
              <strong className="font-mono text-slate-900">
                {formatRp(
                  filteredExpenses
                    .filter((e) => (e.status || 'TERCATAT') !== 'DIBATALKAN')
                    .reduce((s, e) => s + Number(e.amount || 0), 0),
                )}
              </strong>
            </span>
            {expStatusFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setExpSearch('');
                  setExpPeriodFilter('ALL');
                  setExpCatFilter('ALL');
                  setExpStatusFilter('ALL');
                }}
                className="text-sky-700 hover:underline font-medium"
              >
                Reset Filter
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">No. Bukti</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tanggal / Periode</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Kategori</th>
                  <th className="py-2.5 px-3 font-medium">Deskripsi & Vendor</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Akun Sumber / Utang</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nominal</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Belum ada pengeluaran sesuai filter ini.
                    </td>
                  </tr>
                ) : (
                  pagedExpenses.map((e) => {
                    const isCancelled = (e.status || 'TERCATAT') === 'DIBATALKAN';
                    const isUnpaidBill = !isCancelled && (e.payment_status || 'LUNAS') === 'BELUM_DIBAYAR';
                    return (
                      <tr key={e.id} className={`hover:bg-slate-50 ${isCancelled ? 'opacity-55' : ''}`}>
                        <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">{e.expense_number}</td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                          <div>{formatDateID(e.transaction_date)}</div>
                          <div className="text-[11px] text-slate-400">{e.accounting_period}</div>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                          <div>{e.category_name}</div>
                          <div className="text-[11px] font-normal text-slate-500">
                            {e.is_fixed_asset ? 'Aset Tetap' : `${e.target_coa_code || ''} ${e.target_coa_name || ''}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div>{e.description}</div>
                          {(e.vendor_name || e.due_date) && (
                            <div className="text-[11px] text-slate-500">
                              {e.vendor_name ? `Vendor: ${e.vendor_name}` : ''}
                              {e.vendor_name && e.due_date ? ' · ' : ''}
                              {e.due_date ? `Jatuh tempo: ${formatDateID(e.due_date)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          <div>
                            {e.source_coa_code} — {e.source_coa_name}
                          </div>
                          {e.paid_at && e.settlement_journal_id && (
                            <div className="text-[11px] text-emerald-700">Dilunasi {formatDateID(e.paid_at)}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {isCancelled ? (
                            <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-medium text-[11px]">
                              DIBATALKAN
                            </span>
                          ) : isUnpaidBill ? (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium text-[11px]">
                              HUTANG BELUM BAYAR
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium text-[11px]">
                              LUNAS
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRp(e.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isUnpaidBill && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayBillTarget(e);
                                  setPayBillForm({
                                    pay_coa_id: cashBankCoa[0] ? String(cashBankCoa[0].id) : '',
                                    paid_date: getJakartaTodayYmd(),
                                    reference_code: e.expense_number,
                                    notes: '',
                                  });
                                }}
                                className="px-2 py-1 text-[11px] font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 inline-flex items-center gap-1"
                              >
                                <Check className="w-3 h-3" />
                                Bayar
                              </button>
                            )}
                            <RowActionsMenu
                              triggerTitle={`Aksi pengeluaran ${e.expense_number}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Edit Pengeluaran',
                                  icon: <Edit3 className="w-3.5 h-3.5" />,
                                  hidden: isCancelled || !canManageExpenses,
                                  onClick: () => openEditExpenseModal(e),
                                },
                                {
                                  key: 'proof',
                                  label: 'Lihat Nota / Bukti',
                                  icon: <Eye className="w-3.5 h-3.5" />,
                                  hidden: !e.proof_data_url,
                                  onClick: () =>
                                    setProofModal({
                                      title: `Nota Pengeluaran ${e.expense_number}`,
                                      subtitle: `${e.category_name} · ${formatRp(e.amount)}`,
                                      dataUrl: e.proof_data_url,
                                    }),
                                },
                                {
                                  key: 'copy',
                                  label: 'Salin ke Bulan Baru',
                                  icon: <Copy className="w-3.5 h-3.5" />,
                                  hidden: isCancelled,
                                  onClick: () => duplicateExpenseToModal(e),
                                },
                                {
                                  key: 'cancel',
                                  label: 'Batalkan Pengeluaran',
                                  icon: <Ban className="w-3.5 h-3.5" />,
                                  tone: 'danger',
                                  hidden: isCancelled,
                                  onClick: () => {
                                    setCancelExpTarget(e);
                                    setCancelReason('');
                                  },
                                },
                              ]}
                            />
                            {!isUnpaidBill && !e.proof_data_url && isCancelled && (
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
            total={filteredExpenses.length}
            page={expPage}
            pageSize={expPageSize}
            onPageChange={setExpPage}
            onPageSizeChange={setExpPageSize}
          />
        </div>
        </div>
      )}

      {/* SUBTAB 2B: PEMASUKAN LAIN (NON-TAGIHAN) */}
      {subTab === 'incomes' && canManageExpenses && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={incSearch}
                  onChange={(e) => setIncSearch(e.target.value)}
                  placeholder="Cari no. bukti, deskripsi, pembayar..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <MultiMonthPicker
                value={incPeriodFilter}
                onChange={setIncPeriodFilter}
                currentYm={currentMonth}
                align="left"
                ariaLabel="Filter bulan pemasukan lain"
              />
              <select
                value={incStatusFilter}
                onChange={(e) => setIncStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
              >
                <option value="ALL">Semua Status</option>
                <option value="TERCATAT">Tercatat</option>
                <option value="DIBATALKAN">Dibatalkan</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {canUseAiEntry && (
                <button
                  type="button"
                  onClick={() => setShowAiEntryModal(true)}
                  className="px-3 py-2 text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200 rounded-lg hover:bg-sky-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Input Cepat AI
                </button>
              )}
              <button
                type="button"
                onClick={openNewIncomeModal}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Catat Pemasukan
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <span>
              Menampilkan <strong>{filteredOtherIncomes.length}</strong> pemasukan umum · Total (tercatat):{' '}
              <strong className="font-mono text-emerald-700">
                {formatRp(
                  filteredOtherIncomes
                    .filter((oi) => oi.status === 'TERCATAT')
                    .reduce((s, oi) => s + Number(oi.amount || 0), 0),
                )}
              </strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">No. Bukti</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-3 font-medium">Deskripsi & Pembayar</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Masuk Kas/Bank</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Akun Pendapatan</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Kanal</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nominal</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedOtherIncomes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Belum ada pemasukan umum tercatat (mis. pasang baru, jual perangkat, atau input AI/Telegram).
                    </td>
                  </tr>
                ) : (
                  pagedOtherIncomes.map((oi) => {
                    const isCancelled = oi.status === 'DIBATALKAN';
                    return (
                      <tr key={oi.id} className={`hover:bg-slate-50 ${isCancelled ? 'opacity-55' : ''}`}>
                        <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">{oi.income_number}</td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                          {formatDateID(oi.transaction_date)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div className="font-medium text-slate-900">{oi.description}</div>
                          {oi.payer_name && <div className="text-[11px] text-slate-500">Dari: {oi.payer_name}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {oi.dest_coa_code} — {oi.dest_coa_name}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {oi.rev_coa_code} — {oi.rev_coa_name}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                            {oi.source_channel || 'MANUAL'}
                          </span>
                          {isCancelled && (
                            <span className="ml-1.5 px-2 py-0.5 rounded bg-red-50 text-red-700 text-[11px] font-medium">
                              DIBATALKAN
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatRp(oi.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {!isCancelled ? (
                            <RowActionsMenu
                              triggerTitle={`Aksi pemasukan ${oi.income_number}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Edit Pemasukan',
                                  icon: <Edit3 className="w-3.5 h-3.5" />,
                                  onClick: () => openEditIncomeModal(oi),
                                },
                                {
                                  key: 'cancel',
                                  label: 'Batalkan Pemasukan',
                                  icon: <Ban className="w-3.5 h-3.5" />,
                                  tone: 'danger',
                                  onClick: () => {
                                    setCancelIncTarget(oi);
                                    setCancelIncReason('');
                                  },
                                },
                              ]}
                            />
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            total={filteredOtherIncomes.length}
            page={incPage}
            pageSize={incPageSize}
            onPageChange={setIncPage}
            onPageSizeChange={setIncPageSize}
          />
        </div>
      )}

      {/* SUBTAB 3: TRANSFER ANTAR KAS & BANK */}
      {subTab === 'transfers' && canManageExpenses && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {cashBankCoa.map((c) => (
              <div key={c.id} className="bg-white border border-slate-200 rounded-xl p-3.5">
                <div className="text-[11px] font-mono text-slate-500">{c.code}</div>
                <div className="text-xs font-semibold text-slate-900 truncate">{c.name}</div>
                <div className="text-sm font-bold font-mono text-emerald-700 tabular-nums mt-1">
                  {formatRp(c.ending_balance || 0)}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={handleCreateTransfer} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Transfer Antar Kas & Bank</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pindahkan saldo antar Kas Tunai, BCA, Mandiri, BRI, atau Clearing secara berimbang (TRF)
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Dari Akun Sumber</label>
                <select
                  required
                  value={transferForm.from_coa_id}
                  onChange={(e) => setTransferForm({ ...transferForm, from_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Kas/Bank Sumber...</option>
                  {cashBankCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({formatRp(c.ending_balance || 0)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ke Akun Tujuan</label>
                <select
                  required
                  value={transferForm.to_coa_id}
                  onChange={(e) => setTransferForm({ ...transferForm, to_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Kas/Bank Tujuan...</option>
                  {cashBankCoa
                    .filter((c) => String(c.id) !== transferForm.from_coa_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name} ({formatRp(c.ending_balance || 0)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={transferForm.amount}
                    onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Transfer</label>
                  <input
                    type="date"
                    required
                    value={transferForm.transfer_date}
                    onChange={(e) => setTransferForm({ ...transferForm, transfer_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">No. Referensi (Opsional)</label>
                <input
                  type="text"
                  value={transferForm.reference_code}
                  onChange={(e) => setTransferForm({ ...transferForm, reference_code: e.target.value })}
                  placeholder="SETOR-TUNAI-01 / TRF-BANK"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan</label>
                <input
                  type="text"
                  value={transferForm.description}
                  onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                  placeholder="Setor uang kasir ke rekening BCA..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
              >
                Catat Transfer & Buat Jurnal
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Riwayat Transfer Antar Kas & Bank</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tanggal</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">No. Jurnal</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Dari Akun</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Ke Akun</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nominal</th>
                      <th className="py-2.5 px-3 font-medium">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedTransfers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          Belum ada mutasi transfer antar kas/bank.
                        </td>
                      </tr>
                    ) : (
                      pagedTransfers.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                            {formatDateID(t.journal_date)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">{t.journal_number}</td>
                          <td className="py-2.5 px-3 text-rose-700 whitespace-nowrap">{t.from_account || '-'}</td>
                          <td className="py-2.5 px-3 text-emerald-700 font-medium whitespace-nowrap">
                            {t.to_account || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRp(t.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{t.description}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                total={transfers.length}
                page={trfPage}
                pageSize={trfPageSize}
                onPageChange={setTrfPage}
                onPageSizeChange={setTrfPageSize}
              />
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: ASET TETAP & PENYUSUTAN */}
      {subTab === 'assets' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={faSearch}
                  onChange={(e) => setFaSearch(e.target.value)}
                  placeholder="Cari kode aset, nama aset..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <select
                value={faStatusFilter}
                onChange={(e) => setFaStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Status</option>
                <option value="AKTIF">Aktif</option>
                <option value="DIHAPUSBUKUKAN">Dihapusbukukan</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpeningAssetForm({
                    name: '',
                    acquisition_date: getJakartaTodayYmd(),
                    acquisition_cost: '',
                    accumulated_depreciation: '0',
                    useful_life_months: '36',
                    salvage_value: '0',
                    asset_coa_id: fixedAssetCoa[0] ? String(fixedAssetCoa[0].id) : '',
                    equity_coa_id: equityCoa[0] ? String(equityCoa[0].id) : '',
                  });
                  setShowOpeningAssetModal(true);
                }}
                className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Input Aset Lama (Saldo Awal)
              </button>
              <MultiMonthPicker
                value={deprPeriod}
                onChange={(v) => setDeprPeriod(v === 'ALL' ? currentMonth : v)}
                currentYm={currentMonth}
                singleOnly
                showAllButton={false}
                ariaLabel="Pilih bulan penyusutan"
              />
              <button
                type="button"
                onClick={handleRunDepreciation}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Jalankan Penyusutan ({pendingDeprCount} siap)
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Kode Aset</th>
                  <th className="py-2.5 px-3 font-medium">Nama Aset</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tgl Perolehan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Harga Perolehan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Umur / Residu</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Susut/Bulan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Akum. Penyusutan</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nilai Buku</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Belum ada aset tetap terdaftar. Gunakan "Input Aset Lama" atau catat pembelian di tab Pengeluaran.
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((fa) => {
                    const isDisposed = fa.status === 'DIHAPUSBUKUKAN';
                    const bookValue = Math.max(
                      0,
                      Number(fa.acquisition_cost || 0) - Number(fa.accumulated_depreciation || 0),
                    );
                    return (
                      <tr key={fa.id} className={`hover:bg-slate-50 ${isDisposed ? 'opacity-55' : ''}`}>
                        <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">{fa.asset_code}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          <div>
                            {fa.name}{' '}
                            {isDisposed && <span className="text-[11px] text-red-700">(Dihapusbukukan)</span>}
                          </div>
                          <div className="text-[11px] font-normal text-slate-500">
                            {fa.asset_coa_code} — {fa.asset_coa_name}
                            {fa.last_depreciation_period ? ` · Susut akhir: ${fa.last_depreciation_period}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                          {formatDateID(fa.acquisition_date)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatRp(fa.acquisition_cost)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div>{fa.useful_life_months} bln</div>
                          {Number(fa.salvage_value || 0) > 0 && (
                            <div className="text-[11px] text-slate-400">Residu {formatRp(fa.salvage_value)}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatRp(fa.monthly_depreciation)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                          {formatRp(fa.accumulated_depreciation)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {isDisposed ? formatRp(0) : formatRp(bookValue)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {!isDisposed ? (
                            <RowActionsMenu
                              triggerTitle={`Aksi aset ${fa.asset_code}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Edit Aset Tetap',
                                  icon: <Edit3 className="w-3.5 h-3.5" />,
                                  onClick: () => {
                                    setEditAssetTarget(fa);
                                    setEditAssetForm({
                                      name: fa.name,
                                      useful_life_months: String(fa.useful_life_months),
                                      salvage_value: String(fa.salvage_value || 0),
                                    });
                                  },
                                },
                                {
                                  key: 'dispose',
                                  label: 'Lepas / Hapus Buku',
                                  icon: <Trash2 className="w-3.5 h-3.5" />,
                                  tone: 'danger',
                                  onClick: () => {
                                    setDisposeAssetTarget(fa);
                                    setDisposeAssetForm({
                                      disposal_date: getJakartaTodayYmd(),
                                      sale_amount: '0',
                                      cash_coa_id: cashBankCoa[0] ? String(cashBankCoa[0].id) : '',
                                      reason: '',
                                    });
                                  },
                                },
                              ]}
                            />
                          ) : (
                            <span className="text-slate-300">-</span>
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
      )}

      {/* TAB: PENGINGAT VENDOR TETAP (TELEGRAM) */}
      {subTab === 'reminders' && canManageExpenses && (
        <VendorRemindersPanel
          canManage={canManageExpenses}
          onDueCountChange={setDueVendorRemindersCount}
        />
      )}

      {/* MODAL PEMBAYARAN MANUAL (MULTI-INVOICE) */}
      {showMpModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingMp ? `Edit Pembayaran Manual ${editingMp.payment_number}` : 'Catat Pembayaran Manual'}
                </h3>
                {editingMp?.verification_status === 'TERVERIFIKASI' && (
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Pembayaran ini sudah terverifikasi. Saat disimpan, sistem otomatis membalik jurnal lama &amp; membuat jurnal koreksi yang seimbang.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMpModal(false);
                  setEditingMp(null);
                }}
                className="text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveManualPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pelanggan</label>
                <SearchableCustomerSelect
                  customers={customers}
                  value={mpForm.customer_id}
                  required
                  onChange={(cid) => setMpForm({ ...mpForm, customer_id: cid, invoice_ids: [], amount: '' })}
                />
              </div>
              {mpForm.customer_id && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Bulan / Invoice Tagihan (bisa centang lebih dari 1 bulan sekaligus)
                  </label>
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {selectedCustomerUnpaidInvoices.length === 0 ? (
                      <div className="p-3 text-xs text-slate-400">
                        Tidak ada tagihan belum lunas untuk pelanggan ini (boleh isi nominal manual di bawah).
                      </div>
                    ) : (
                      selectedCustomerUnpaidInvoices.map((inv) => {
                        const checked = mpForm.invoice_ids.includes(inv.id);
                        const pendingPayNo = pendingManualInvoiceMap.get(inv.id);
                        const isBlockedByOther = Boolean(pendingPayNo && (!editingMp || pendingPayNo !== editingMp.payment_number));
                        return (
                          <label
                            key={inv.id}
                            className={`flex items-center justify-between px-3 py-2 text-xs ${
                              isBlockedByOther ? 'bg-amber-50/70 opacity-75 cursor-not-allowed' : 'hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isBlockedByOther}
                                onChange={() => toggleMpInvoice(inv)}
                              />
                              <span className="font-mono text-slate-800">{inv.invoice_number}</span>
                              <span className="font-medium text-slate-700">
                                {formatBillingPeriodID(inv.billing_period)}
                              </span>
                              {isBlockedByOther && (
                                <span className="text-[11px] font-medium text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                  Menunggu verifikasi ({pendingPayNo})
                                </span>
                              )}
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {formatRp(inv.remaining_amount > 0 ? inv.remaining_amount : inv.amount)}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Metode Pembayaran</label>
                  <select
                    required
                    value={mpForm.payment_method_id}
                    onChange={(e) => setMpForm({ ...mpForm, payment_method_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Pilih Metode...</option>
                    {paymentMethods
                      .filter((pm) => pm.code === 'CASH' || canRecordBank || canVerifyManual)
                      .map((pm) => (
                        <option key={pm.id} value={pm.id}>
                          {pm.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Bayar</label>
                  <input
                    type="date"
                    required
                    value={mpForm.payment_date}
                    onChange={(e) => setMpForm({ ...mpForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal Diterima (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={mpForm.amount}
                    onChange={(e) => setMpForm({ ...mpForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Ref Transfer / Kuitansi</label>
                  <input
                    type="text"
                    value={mpForm.reference_number}
                    onChange={(e) => setMpForm({ ...mpForm, reference_number: e.target.value })}
                    placeholder="Opsional untuk tunai"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unggah Bukti Bayar (Gambar/PDF)</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const dataUrl = await fileToDataUrl(f);
                      setMpForm({ ...mpForm, proof_filename: f.name, proof_data_url: dataUrl });
                    }
                  }}
                  className="text-xs"
                />
                {mpForm.proof_filename && <div className="text-[11px] text-emerald-700 mt-1">Terlampir: {mpForm.proof_filename}</div>}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={mpForm.notes}
                  onChange={(e) => setMpForm({ ...mpForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowMpModal(false);
                    setEditingMp(null);
                  }}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingMp}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
                >
                  {submittingMp ? 'Menyimpan...' : editingMp ? 'Simpan Perubahan' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PENGELUARAN / TAGIHAN VENDOR */}
      {showExpModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingExp
                    ? `Edit Pengeluaran ${editingExp.expense_number}`
                    : 'Catat Pengeluaran / Pembelian Aset / Tagihan Vendor'}
                </h3>
                {editingExp && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Perubahan otomatis membalik jurnal lama &amp; mencatat jurnal koreksi yang seimbang.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowExpModal(false);
                  setEditingExp(null);
                }}
                className="text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveExpense} className="space-y-3">
              {/* Payment mode switch */}
              {!editingExp?.settlement_journal_id ? (
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setExpForm({ ...expForm, payment_status: 'LUNAS' })}
                    className={`py-1.5 text-xs font-medium rounded-md ${
                      expForm.payment_status === 'LUNAS' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Bayar Langsung (Kas/Bank)
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpForm({ ...expForm, payment_status: 'BELUM_DIBAYAR' })}
                    className={`py-1.5 text-xs font-medium rounded-md ${
                      expForm.payment_status === 'BELUM_DIBAYAR' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Tagihan Belum Bayar (Utang)
                  </button>
                </div>
              ) : (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-800">
                  Tagihan vendor ini sudah dilunasi ({formatDateID(editingExp.paid_at)}). Anda tetap dapat mengedit nominal, kategori, tanggal, atau deskripsi; jurnal tagihan &amp; pelunasan otomatis ikut disesuaikan.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                  <select
                    required
                    value={expForm.category_id}
                    onChange={(e) => {
                      const cat = expenseCategories.find((c) => String(c.id) === e.target.value);
                      setExpForm({
                        ...expForm,
                        category_id: e.target.value,
                        is_fixed_asset: Boolean(cat?.is_fixed_asset),
                        target_coa_id: cat?.default_coa_id ? String(cat.default_coa_id) : expForm.target_coa_id,
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Pilih Kategori...</option>
                    {expenseCategories
                      .filter((c) => c.is_active)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.is_fixed_asset ? '(Aset Tetap)' : ''}
                        </option>
                      ))}
                  </select>
                </div>
                {expForm.payment_status === 'LUNAS' && !editingExp?.settlement_journal_id ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Rekening Sumber Dana</label>
                    <select
                      required
                      value={expForm.source_coa_id}
                      onChange={(e) => setExpForm({ ...expForm, source_coa_id: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Pilih Kas / Bank...</option>
                      {cashBankCoa.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name} ({formatRp(c.ending_balance || 0)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Akun Utang (Kredit)</label>
                    <select
                      required
                      value={expForm.payable_coa_id}
                      onChange={(e) => setExpForm({ ...expForm, payable_coa_id: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {payableCoa.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Akun COA Beban / Aset Tujuan (Debit)</label>
                <select
                  required
                  value={expForm.target_coa_id}
                  onChange={(e) => setExpForm({ ...expForm, target_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Otomatis dari kategori...</option>
                  {expenseAndAssetCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({c.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Deskripsi Pengeluaran</label>
                  <input
                    type="text"
                    required
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    placeholder="Contoh: Bandwidth Upstream Des"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Vendor / Penerima (Opsional)</label>
                  <input
                    type="text"
                    value={expForm.vendor_name}
                    onChange={(e) => setExpForm({ ...expForm, vendor_name: e.target.value })}
                    placeholder="PT Telkom / PLN / Supplier"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Transaksi</label>
                  <input
                    type="date"
                    required
                    value={expForm.transaction_date}
                    onChange={(e) =>
                      setExpForm({
                        ...expForm,
                        transaction_date: e.target.value,
                        accounting_period: e.target.value.slice(0, 7),
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {expForm.payment_status === 'BELUM_DIBAYAR' ? 'Jatuh Tempo' : 'Periode Pembukuan'}
                  </label>
                  {expForm.payment_status === 'BELUM_DIBAYAR' ? (
                    <input
                      type="date"
                      value={expForm.due_date}
                      onChange={(e) => setExpForm({ ...expForm, due_date: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  ) : (
                    <input
                      type="month"
                      required
                      value={expForm.accounting_period}
                      onChange={(e) => setExpForm({ ...expForm, accounting_period: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={expForm.is_fixed_asset}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const defaultAssetCoa = fixedAssetCoa[0]?.id ? String(fixedAssetCoa[0].id) : expForm.target_coa_id;
                    const cat = expenseCategories.find((c) => String(c.id) === expForm.category_id);
                    setExpForm({
                      ...expForm,
                      is_fixed_asset: checked,
                      target_coa_id: checked
                        ? fixedAssetCoa.some((c) => String(c.id) === expForm.target_coa_id)
                          ? expForm.target_coa_id
                          : defaultAssetCoa
                        : cat?.default_coa_id
                        ? String(cat.default_coa_id)
                        : expForm.target_coa_id,
                    });
                  }}
                />
                Catat sebagai Pembelian Aset Tetap (otomatis ke COA Aset Tetap & jadwal penyusutan)
              </label>

              {expForm.is_fixed_asset && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Umur Manfaat (Bulan)</label>
                    <input
                      type="number"
                      min={1}
                      value={expForm.useful_life_months}
                      onChange={(e) => setExpForm({ ...expForm, useful_life_months: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Nilai Residu (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={expForm.salvage_value}
                      onChange={(e) => setExpForm({ ...expForm, salvage_value: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unggah Bukti / Nota (Opsional)</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const dataUrl = await fileToDataUrl(f);
                      setExpForm({ ...expForm, proof_filename: f.name, proof_data_url: dataUrl });
                    }
                  }}
                  className="text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowExpModal(false);
                    setEditingExp(null);
                  }}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  {editingExp
                    ? 'Simpan Perubahan'
                    : expForm.payment_status === 'BELUM_DIBAYAR'
                    ? 'Simpan Tagihan Hutang'
                    : 'Simpan Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PELUNASAN HUTANG VENDOR */}
      {payBillTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Pelunasan Hutang Vendor</h3>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
              <div className="font-mono font-semibold text-slate-900">{payBillTarget.expense_number}</div>
              <div className="text-slate-700">
                {payBillTarget.description} {payBillTarget.vendor_name ? `(${payBillTarget.vendor_name})` : ''}
              </div>
              <div className="font-mono font-bold text-amber-800">{formatRp(payBillTarget.amount)}</div>
            </div>
            <form onSubmit={handlePayVendorBill} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bayar dari Rekening Kas / Bank</label>
                <select
                  required
                  value={payBillForm.pay_coa_id}
                  onChange={(e) => setPayBillForm({ ...payBillForm, pay_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Kas / Bank...</option>
                  {cashBankCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({formatRp(c.ending_balance || 0)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Bayar</label>
                  <input
                    type="date"
                    required
                    value={payBillForm.paid_date}
                    onChange={(e) => setPayBillForm({ ...payBillForm, paid_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Ref Bukti</label>
                  <input
                    type="text"
                    value={payBillForm.reference_code}
                    onChange={(e) => setPayBillForm({ ...payBillForm, reference_code: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={payBillForm.notes}
                  onChange={(e) => setPayBillForm({ ...payBillForm, notes: e.target.value })}
                  placeholder="Transfer BCA / Lunas"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPayBillTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg">
                  Lunasi & Posting Jurnal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI PEMBATALAN PENGELUARAN */}
      {cancelExpTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Batalkan Pengeluaran</h3>
            <p className="text-xs text-slate-600">
              Anda akan membatalkan pengeluaran <strong className="font-mono">{cancelExpTarget.expense_number}</strong>{' '}
              ({cancelExpTarget.description}) senilai{' '}
              <strong className="font-mono">{formatRp(cancelExpTarget.amount)}</strong>. Sistem akan otomatis membuat
              jurnal pembalik.
            </p>
            <form onSubmit={handleConfirmCancelExpense} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alasan Pembatalan</label>
                <input
                  type="text"
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Contoh: Salah input nominal / transaksi batal"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCancelExpTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Tutup
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-red-600 text-white rounded-lg">
                  Batalkan Pengeluaran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KELOLA KATEGORI PENGELUARAN */}
      {showCatModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Kelola Kategori Pengeluaran</h3>
              <button type="button" onClick={() => setShowCatModal(false)} className="text-xs text-slate-500 hover:text-slate-900">
                Tutup
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                {editingCat ? `Ubah Kategori: ${editingCat.name}` : 'Tambah Kategori Baru'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Nama kategori..."
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                />
                <select
                  required
                  value={catForm.default_coa_id}
                  onChange={(e) => setCatForm({ ...catForm, default_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Akun Beban / Aset...</option>
                  {expenseAndAssetCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={catForm.is_fixed_asset}
                    onChange={(e) => setCatForm({ ...catForm, is_fixed_asset: e.target.checked })}
                  />
                  Kategori Pembelian Aset Tetap
                </label>
                <div className="flex gap-2">
                  {editingCat && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(null);
                        setCatForm({ name: '', is_fixed_asset: false, default_coa_id: '' });
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      Batal Edit
                    </button>
                  )}
                  <button type="submit" className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg">
                    {editingCat ? 'Perbarui Kategori' : 'Tambah Kategori'}
                  </button>
                </div>
              </div>
            </form>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left bg-slate-50">
                    <th className="py-2 px-3 font-medium">Nama Kategori</th>
                    <th className="py-2 px-3 font-medium">COA Default</th>
                    <th className="py-2 px-3 font-medium">Jenis</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseCategories.map((c) => (
                    <tr key={c.id} className={!c.is_active ? 'opacity-50' : ''}>
                      <td className="py-2 px-3 font-medium text-slate-900">{c.name}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">
                        {c.coa_code} — {c.coa_name}
                      </td>
                      <td className="py-2 px-3 text-slate-600">{c.is_fixed_asset ? 'Aset Tetap' : 'Beban'}</td>
                      <td className="py-2 px-3">{c.is_active ? 'Aktif' : 'Nonaktif'}</td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <RowActionsMenu
                          triggerTitle={`Aksi kategori ${c.name}`}
                          items={[
                            {
                              key: 'edit',
                              label: 'Ubah Kategori',
                              icon: <Edit3 className="w-3.5 h-3.5" />,
                              onClick: () => {
                                setEditingCat(c);
                                setCatForm({
                                  name: c.name,
                                  is_fixed_asset: Boolean(c.is_fixed_asset),
                                  default_coa_id: String(c.default_coa_id),
                                });
                              },
                            },
                            {
                              key: 'toggle',
                              label: c.is_active ? 'Nonaktifkan' : 'Aktifkan',
                              tone: c.is_active ? 'warning' : 'success',
                              onClick: () => handleToggleCategoryActive(c),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL INPUT ASET TETAP LAMA (SALDO AWAL) */}
      {showOpeningAssetModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Daftarkan Aset Tetap Lama (Saldo Awal)</h3>
            <p className="text-xs text-slate-500">
              Mencatat perangkat/aset yang sudah dimiliki sebelumnya tanpa memotong saldo kas saat ini (lawan akun Modal Pemilik).
            </p>
            <form onSubmit={handleCreateOpeningAsset} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Aset Tetap</label>
                <input
                  type="text"
                  required
                  value={openingAssetForm.name}
                  onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, name: e.target.value })}
                  placeholder="Contoh: OLT ZTE C320 / Router CCR1036"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Akun COA Aset</label>
                  <select
                    required
                    value={openingAssetForm.asset_coa_id}
                    onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, asset_coa_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {fixedAssetCoa.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Perolehan</label>
                  <input
                    type="date"
                    required
                    value={openingAssetForm.acquisition_date}
                    onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, acquisition_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Harga Perolehan (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={openingAssetForm.acquisition_cost}
                    onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, acquisition_cost: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Akum. Penyusutan Awal (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={openingAssetForm.accumulated_depreciation}
                    onChange={(e) =>
                      setOpeningAssetForm({ ...openingAssetForm, accumulated_depreciation: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Umur Manfaat (Bulan)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={openingAssetForm.useful_life_months}
                    onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, useful_life_months: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nilai Residu (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={openingAssetForm.salvage_value}
                    onChange={(e) => setOpeningAssetForm({ ...openingAssetForm, salvage_value: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowOpeningAssetModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Daftarkan Aset Awal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT ASET TETAP */}
      {editAssetTarget && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Ubah Parameter Aset {editAssetTarget.asset_code}</h3>
            <form onSubmit={handleUpdateAsset} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Aset</label>
                <input
                  type="text"
                  required
                  value={editAssetForm.name}
                  onChange={(e) => setEditAssetForm({ ...editAssetForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Umur Manfaat (Bulan)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editAssetForm.useful_life_months}
                    onChange={(e) => setEditAssetForm({ ...editAssetForm, useful_life_months: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nilai Residu (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={editAssetForm.salvage_value}
                    onChange={(e) => setEditAssetForm({ ...editAssetForm, salvage_value: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditAssetTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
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

      {/* MODAL PELEPASAN / HAPUS BUKU ASET TETAP */}
      {disposeAssetTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Pelepasan / Hapus Buku Aset</h3>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {disposeAssetTarget.asset_code} — {disposeAssetTarget.name}
              </div>
              <div className="text-slate-600">
                Nilai Buku Saat Ini:{' '}
                <strong className="font-mono text-slate-900">
                  {formatRp(
                    Math.max(
                      0,
                      Number(disposeAssetTarget.acquisition_cost || 0) -
                        Number(disposeAssetTarget.accumulated_depreciation || 0),
                    ),
                  )}
                </strong>
              </div>
            </div>
            <form onSubmit={handleDisposeAsset} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Pelepasan</label>
                  <input
                    type="date"
                    required
                    value={disposeAssetForm.disposal_date}
                    onChange={(e) => setDisposeAssetForm({ ...disposeAssetForm, disposal_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Harga Jual (0 jika rusak)</label>
                  <input
                    type="number"
                    min={0}
                    value={disposeAssetForm.sale_amount}
                    onChange={(e) => setDisposeAssetForm({ ...disposeAssetForm, sale_amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              {Number(disposeAssetForm.sale_amount || 0) > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Masuk ke Rekening Kas/Bank</label>
                  <select
                    required
                    value={disposeAssetForm.cash_coa_id}
                    onChange={(e) => setDisposeAssetForm({ ...disposeAssetForm, cash_coa_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {cashBankCoa.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alasan Pelepasan / Hapus Buku</label>
                <input
                  type="text"
                  required
                  value={disposeAssetForm.reason}
                  onChange={(e) => setDisposeAssetForm({ ...disposeAssetForm, reason: e.target.value })}
                  placeholder="Contoh: Perangkat rusak / dijual upgrade"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDisposeAssetTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-red-600 text-white rounded-lg">
                  Hapus Buku & Buat Jurnal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CATAT / EDIT PEMASUKAN LAIN */}
      {showIncModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingInc ? `Edit Pemasukan ${editingInc.income_number}` : 'Catat Pemasukan Umum'}
                </h3>
                {editingInc && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Perubahan otomatis membalik jurnal lama &amp; mencatat jurnal koreksi yang seimbang.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowIncModal(false);
                  setEditingInc(null);
                }}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOtherIncome} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Deskripsi Pemasukan</label>
                <input
                  type="text"
                  required
                  value={incForm.description}
                  onChange={(e) => setIncForm({ ...incForm, description: e.target.value })}
                  placeholder="Contoh: Biaya pasang baru / jual router bekas"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={incForm.amount}
                    onChange={(e) => setIncForm({ ...incForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Transaksi</label>
                  <input
                    type="date"
                    required
                    value={incForm.transaction_date}
                    onChange={(e) => setIncForm({ ...incForm, transaction_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Pembayar (Opsional)</label>
                <input
                  type="text"
                  value={incForm.payer_name}
                  onChange={(e) => setIncForm({ ...incForm, payer_name: e.target.value })}
                  placeholder="Nama pelanggan/pihak pengirim"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Masuk ke Rekening Kas/Bank (Debit)</label>
                <select
                  required
                  value={incForm.destination_coa_id}
                  onChange={(e) => setIncForm({ ...incForm, destination_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {cashBankExclClearingCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Akun Pendapatan / Modal (Kredit)</label>
                <select
                  required
                  value={incForm.revenue_coa_id}
                  onChange={(e) => setIncForm({ ...incForm, revenue_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {revenueAndEquityCoa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={incForm.notes}
                  onChange={(e) => setIncForm({ ...incForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowIncModal(false);
                    setEditingInc(null);
                  }}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  {editingInc ? 'Simpan Perubahan' : 'Simpan & Buat Jurnal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI BATALKAN PEMASUKAN LAIN */}
      {cancelIncTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Batalkan Pemasukan {cancelIncTarget.income_number}?</h3>
            <p className="text-xs text-slate-600">
              Sistem akan membuat jurnal pembalik otomatis untuk transaksi senilai{' '}
              <strong className="font-mono text-slate-900">{formatRp(cancelIncTarget.amount)}</strong>.
            </p>
            <form onSubmit={handleConfirmCancelIncome} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alasan Pembatalan</label>
                <input
                  type="text"
                  required
                  value={cancelIncReason}
                  onChange={(e) => setCancelIncReason(e.target.value)}
                  placeholder="Contoh: Salah nominal / duplikat input"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelIncTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Tutup
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-red-600 text-white rounded-lg">
                  Ya, Batalkan & Balik Jurnal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AiTransactionInputModal
        open={showAiEntryModal}
        onClose={() => setShowAiEntryModal(false)}
        onSuccess={(summaryText) => {
          setFeedback({ type: 'ok', text: summaryText });
          loadAll();
        }}
      />

      {reviewMpTarget && (
        <div
          onClick={() => setReviewMpTarget(null)}
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90dvh]"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Tinjau Sebelum Disahkan — {reviewMpTarget.payment_number}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Periksa pelanggan, akun/metode penerima, nominal, dan bukti sebelum jurnal diposting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewMpTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Pelanggan</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{reviewMpTarget.customer_name || '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Nominal Pembayaran</div>
                  <div className="text-base font-bold font-mono text-emerald-700 tabular-nums mt-0.5">
                    {formatRp(reviewMpTarget.amount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Metode / Akun Penerima</div>
                  <div className="font-medium text-slate-900 mt-0.5">{reviewMpTarget.payment_method_name || '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Tanggal Bayar</div>
                  <div className="font-mono text-slate-800 mt-0.5">{formatDateID(reviewMpTarget.payment_date)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Invoice Terkait</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {reviewMpTarget.invoice_summary || reviewMpTarget.invoice_number || 'Tanpa Invoice'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">No. Referensi</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {reviewMpTarget.reference_number || reviewMpTarget.destination_account || '-'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Petugas / Sumber Input</div>
                  <div className="text-slate-800 mt-0.5">{reviewMpTarget.received_by_name || '-'}</div>
                </div>
                {reviewMpTarget.notes && (
                  <div className="col-span-2 pt-2 border-t border-slate-200">
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">Catatan / Deskripsi</div>
                    <div className="text-slate-800 mt-0.5 whitespace-pre-wrap">{reviewMpTarget.notes}</div>
                  </div>
                )}
              </div>

              {reviewMpTarget.proof_data_url ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600">Lampiran Bukti Transfer</div>
                  <img
                    src={reviewMpTarget.proof_data_url}
                    alt={`Bukti ${reviewMpTarget.payment_number}`}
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
                      const target = reviewMpTarget;
                      setReviewMpTarget(null);
                      openEditMpModal(target);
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
                    disabled={verifyingMpId === reviewMpTarget.id}
                    onClick={async () => {
                      const id = reviewMpTarget.id;
                      setReviewMpTarget(null);
                      await handleVerifyManualPayment(id, false);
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
                disabled={verifyingMpId === reviewMpTarget.id}
                onClick={async () => {
                  const id = reviewMpTarget.id;
                  setReviewMpTarget(null);
                  await handleVerifyManualPayment(id, true);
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

      {reviewPendingExp && (() => {
        const debitCoa = coaList.find((c) => String(c.id) === String(reviewPendingForm.target_coa_id));
        const creditCoa = coaList.find((c) => String(c.id) === String(reviewPendingForm.source_coa_id));
        const previewAmt = Math.max(0, Number(reviewPendingForm.amount || 0));
        const isUnpaid = reviewPendingForm.payment_status === 'BELUM_DIBAYAR';
        const debitOptions = coaList.filter((c) => c.is_active && (c.category === 'BEBAN' || c.code.startsWith('12')));
        const creditOptions = isUnpaid
          ? payableCoa.length > 0
            ? payableCoa
            : coaList.filter((c) => c.is_active && c.category === 'KEWAJIBAN')
          : cashBankCoa;

        return (
          <div
            onClick={() => setReviewPendingExp(null)}
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleApprovePendingExpense}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[92dvh]"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-2 bg-amber-50">
                <div>
                  <h3 className="text-sm font-semibold text-amber-950">
                    Review Jurnal &amp; ACC Pengeluaran — {reviewPendingExp.ref_number}
                  </h3>
                  <p className="text-[11px] text-amber-800">
                    Periksa atau sesuaikan akun Debit/Kredit, kategori, tanggal, dan nominal sebelum jurnal dibukukan.
                    {reviewPendingExp.telegram_username ? ` · Sumber: Bot Telegram @${reviewPendingExp.telegram_username}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewPendingExp(null)}
                  className="p-1 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                {reviewPendingExp.input_summary && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">Pesan asli Telegram:</span> {reviewPendingExp.input_summary}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Kategori Pengeluaran</label>
                    <select
                      required
                      value={reviewPendingForm.category_id}
                      onChange={(e) => {
                        const catId = e.target.value;
                        const cat = expenseCategories.find((c) => String(c.id) === catId);
                        setReviewPendingForm((prev) => ({
                          ...prev,
                          category_id: catId,
                          target_coa_id: cat?.default_coa_id ? String(cat.default_coa_id) : prev.target_coa_id,
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.coa_code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={reviewPendingForm.amount}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, amount: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono font-semibold text-slate-900"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">Deskripsi / Keterangan</label>
                    <input
                      type="text"
                      required
                      value={reviewPendingForm.description}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, description: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Vendor / Toko (Opsional)</label>
                    <input
                      type="text"
                      value={reviewPendingForm.vendor_name}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, vendor_name: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Tanggal Transaksi</label>
                    <input
                      type="date"
                      required
                      value={reviewPendingForm.transaction_date}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, transaction_date: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Status Pembayaran</label>
                    <select
                      value={reviewPendingForm.payment_status}
                      onChange={(e) => {
                        const next = e.target.value === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : 'LUNAS';
                        const defaultPayable = payableCoa.find((c) => c.code === '2101') || payableCoa[0];
                        const defaultCash = cashBankCoa[0];
                        setReviewPendingForm((p) => ({
                          ...p,
                          payment_status: next,
                          source_coa_id:
                            next === 'BELUM_DIBAYAR'
                              ? String(defaultPayable?.id || p.source_coa_id)
                              : String(defaultCash?.id || p.source_coa_id),
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="LUNAS">Lunas (Keluar Kas/Bank)</option>
                      <option value="BELUM_DIBAYAR">Hutang Vendor (Belum Dibayar)</option>
                    </select>
                  </div>

                  {isUnpaid && (
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Jatuh Tempo</label>
                      <input
                        type="date"
                        value={reviewPendingForm.due_date}
                        onChange={(e) => setReviewPendingForm((p) => ({ ...p, due_date: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Akun Debit (Beban / Aset)</label>
                    <select
                      required
                      value={reviewPendingForm.target_coa_id}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, target_coa_id: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono"
                    >
                      {debitOptions.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      {isUnpaid ? 'Akun Kredit (Hutang)' : 'Akun Kredit (Kas / Bank)'}
                    </label>
                    <select
                      required
                      value={reviewPendingForm.source_coa_id}
                      onChange={(e) => setReviewPendingForm((p) => ({ ...p, source_coa_id: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono"
                    >
                      {creditOptions.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* PRATINJAU JURNAL DOUBLE-ENTRY */}
                <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-emerald-100/70 border-b border-emerald-200 flex items-center justify-between">
                    <span className="font-semibold text-emerald-950">Pratinjau Jurnal yang Akan Dibukukan</span>
                    <span className="text-[11px] font-semibold text-emerald-800">
                      {previewAmt > 0 ? 'Seimbang (Debit = Kredit)' : 'Nominal belum valid'}
                    </span>
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-emerald-900/70 border-b border-emerald-200/70">
                        <th className="px-3.5 py-1.5 font-medium">Akun (COA)</th>
                        <th className="px-3.5 py-1.5 font-medium text-right">Debit</th>
                        <th className="px-3.5 py-1.5 font-medium text-right">Kredit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-100 font-mono tabular-nums">
                      <tr>
                        <td className="px-3.5 py-2 text-slate-900">
                          {debitCoa ? `${debitCoa.code} — ${debitCoa.name}` : 'Pilih akun Debit'}
                        </td>
                        <td className="px-3.5 py-2 text-right font-semibold text-emerald-800">
                          {formatRp(previewAmt)}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-400">-</td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 pl-7 text-slate-900">
                          {creditCoa ? `${creditCoa.code} — ${creditCoa.name}` : 'Pilih akun Kredit'}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-400">-</td>
                        <td className="px-3.5 py-2 text-right font-semibold text-rose-700">
                          {formatRp(previewAmt)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {reviewPendingExp.proof_data_url && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-600">Lampiran Nota / Bukti</div>
                    <img
                      src={reviewPendingExp.proof_data_url}
                      alt={`Nota ${reviewPendingExp.ref_number}`}
                      className="w-full max-h-56 object-contain rounded-lg border border-slate-200 bg-slate-50"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Catatan Review / Alasan Tolak (Opsional)
                  </label>
                  <input
                    type="text"
                    value={reviewPendingForm.review_notes}
                    onChange={(e) => setReviewPendingForm((p) => ({ ...p, review_notes: e.target.value }))}
                    placeholder="Contoh: Sudah dicek nota fisik / ganti ke kas kecil"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={submittingReviewExp}
                  onClick={handleRejectPendingExpense}
                  className="px-3.5 py-2 text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-100 inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  Tolak (Tanpa Jurnal)
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewPendingExp(null)}
                    className="px-3.5 py-2 text-xs border border-slate-300 bg-white rounded-lg text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReviewExp || previewAmt <= 0}
                    className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {submittingReviewExp ? 'Membukukan...' : 'ACC & Bukukan Jurnal'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      <ProofPreviewModal proof={proofModal} onClose={() => setProofModal(null)} />
    </div>
  );
}
