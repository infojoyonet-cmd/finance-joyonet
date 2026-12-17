import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Layers,
  ListTree,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportReportPdfPrint,
  exportToCsv,
  exportToExcel,
  formatBillingPeriodID,
  formatDateID,
  formatDateTimeID,
  formatRp,
  getJakartaCurrentMonthYm,
  getJakartaMonthStartYmd,
  getJakartaTodayYmd,
} from '../lib/api.ts';
import PaginationBar from './PaginationBar.tsx';
import RowActionsMenu from './RowActionsMenu.tsx';

interface AccountingAndReportsViewProps {
  initialSubTab?: 'coa' | 'journals' | 'reports';
  initialCoaSubMode?: 'accounts' | 'opening' | 'methods';
  initialSearch?: string;
  initialReportType?: ReportType;
  initialCoaId?: string;
  initialPeriod?: string;
  navNonce?: number;
  userPermissions: Record<string, boolean>;
  userRole: string;
  appearance?: AppearanceConfig;
}

type ReportType =
  | 'income-statement'
  | 'balance-sheet'
  | 'cash-flow'
  | 'general-ledger'
  | 'trial-balance'
  | 'cash-bank'
  | 'receivables'
  | 'receipts'
  | 'expenses'
  | 'fixed-assets'
  | 'tripay-billing'
  | 'payment-methods';

const REPORT_TITLES: Record<ReportType, string> = {
  'income-statement': 'Laporan Laba Rugi',
  'balance-sheet': 'Laporan Neraca (Posisi Keuangan)',
  'cash-flow': 'Laporan Arus Kas',
  'general-ledger': 'Buku Besar Akun',
  'trial-balance': 'Neraca Saldo',
  'cash-bank': 'Laporan Posisi & Mutasi Kas / Bank (1101–1105)',
  receivables: 'Laporan Piutang & Umur Piutang',
  receipts: 'Laporan Penerimaan Pembayaran',
  expenses: 'Laporan Biaya Operasional & Belanja',
  'fixed-assets': 'Laporan Daftar Aset Tetap & Penyusutan',
  'tripay-billing': 'Laporan Khusus Tagihan & Dana Tripay',
  'payment-methods': 'Laporan Per Metode Pembayaran & Pemisahan Biaya Admin',
};

const CORE_REPORTS: Array<[ReportType, string]> = [
  ['income-statement', '1. Laba Rugi'],
  ['balance-sheet', '2. Neraca'],
  ['cash-flow', '3. Arus Kas'],
  ['general-ledger', '4. Buku Besar'],
  ['trial-balance', '5. Neraca Saldo'],
  ['cash-bank', '6. Posisi Kas & Bank'],
];

const ISP_REPORTS: Array<[ReportType, string]> = [
  ['receivables', '7. Piutang'],
  ['receipts', '8. Penerimaan'],
  ['expenses', '9. Biaya'],
  ['fixed-assets', '10. Aset Tetap'],
  ['tripay-billing', '11. Tagihan & Dana Tripay'],
  ['payment-methods', '12. Metode & Biaya Admin'],
];

export default function AccountingAndReportsView({
  initialSubTab = 'coa',
  initialCoaSubMode,
  initialSearch,
  initialReportType,
  initialCoaId,
  initialPeriod,
  navNonce,
  userPermissions,
  userRole,
  appearance,
}: AccountingAndReportsViewProps) {
  const [subTab, setSubTab] = useState<'coa' | 'journals' | 'reports'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const canManageCoa = userRole === 'SUPERADMIN' || userPermissions.manage_coa;
  const canCreateJournal = userRole === 'SUPERADMIN' || userPermissions.create_manual_journal;
  const canViewReports = userRole === 'SUPERADMIN' || userPermissions.view_reports;
  const canManageMethods = userRole === 'SUPERADMIN' || userPermissions.manage_payment_methods;

  // COA + Setup Saldo Awal + Payment Methods mapping
  const [coaList, setCoaList] = useState<any[]>([]);
  const [coaSubMode, setCoaSubMode] = useState<'accounts' | 'opening' | 'methods'>(initialCoaSubMode || 'accounts');
  const [coaSearch, setCoaSearch] = useState('');
  const [coaCatFilter, setCoaCatFilter] = useState('ALL');
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [openingDrafts, setOpeningDrafts] = useState<Record<number, string>>({});
  const [openingCutoffDate, setOpeningCutoffDate] = useState('');
  const [openingSaving, setOpeningSaving] = useState(false);

  // Journals + filters + compact view + Period Locks + Pre-Close Checklist + Year Closing
  const [journals, setJournals] = useState<any[]>([]);
  const [jrnSearch, setJrnSearch] = useState('');
  const [jrnStartDate, setJrnStartDate] = useState('');
  const [jrnEndDate, setJrnEndDate] = useState('');
  const [jrnTypeFilter, setJrnTypeFilter] = useState('ALL');
  const [jrnStatusFilter, setJrnStatusFilter] = useState('ALL');
  const [jrnSourceFilter, setJrnSourceFilter] = useState('ALL');
  const [jrnCompactMode, setJrnCompactMode] = useState(
    () => appearance?.feature_prefs?.journal_default_view !== 'expanded',
  );
  const [expandedJournalIds, setExpandedJournalIds] = useState<Record<number, boolean>>({});
  const [jrnPage, setJrnPage] = useState(1);
  const [jrnPageSize, setJrnPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));
  const [periodLocks, setPeriodLocks] = useState<any[]>([]);
  const [lockPeriodInput, setLockPeriodInput] = useState(() => getJakartaCurrentMonthYm());
  const [lockNotesInput, setLockNotesInput] = useState('');
  const [periodChecklist, setPeriodChecklist] = useState<any>(null);
  const [closeYearInput, setCloseYearInput] = useState(() => String(Number(getJakartaTodayYmd().slice(0, 4)) - 1));
  const [yearClosePreview, setYearClosePreview] = useState<any>(null);
  const [yearCloseLoading, setYearCloseLoading] = useState(false);
  const [yearCloseExecuting, setYearCloseExecuting] = useState(false);
  const [showYearCloseConfirm, setShowYearCloseConfirm] = useState(false);

  // Payment method add modal
  const [showPmModal, setShowPmModal] = useState(false);
  const [pmForm, setPmForm] = useState({
    code: '',
    name: '',
    channel_type: 'MANUAL',
    default_coa_id: '',
    description: '',
  });

  // COA modal
  const [showCoaModal, setShowCoaModal] = useState(false);
  const [editingCoa, setEditingCoa] = useState<any>(null);
  const [coaForm, setCoaForm] = useState({
    code: '',
    name: '',
    category: 'ASET',
    sub_category: 'Aset Lancar',
    parent_id: '',
    normal_balance: 'DEBIT',
    opening_balance: '0',
  });

  // Manual journal modal
  const [showJrnModal, setShowJrnModal] = useState(false);
  const [editingJournal, setEditingJournal] = useState<any>(null);
  const [jrnSubmitting, setJrnSubmitting] = useState(false);
  const [jrnForm, setJrnForm] = useState({
    journal_date: getJakartaTodayYmd(),
    reference_code: '',
    description: '',
    lines: [
      { coa_id: '', debit: '', credit: '', description: '' },
      { coa_id: '', debit: '', credit: '', description: '' },
    ],
  });

  // Reports state
  const [reportType, setReportType] = useState<ReportType>('income-statement');
  const [startDate, setStartDate] = useState(() => getJakartaMonthStartYmd());
  const [endDate, setEndDate] = useState(() => getJakartaTodayYmd());
  const [selectedGlCoaId, setSelectedGlCoaId] = useState('');
  const [hideZeroAccounts, setHideZeroAccounts] = useState(
    () => appearance?.feature_prefs?.reports_hide_zero_default ?? true,
  );
  const [hideReversedGl, setHideReversedGl] = useState(true);
  const [customerGroups, setCustomerGroups] = useState<any[]>([]);
  const [arGroupFilter, setArGroupFilter] = useState('ALL');
  const [tripayMethodFilter, setTripayMethodFilter] = useState('ALL');
  const [tripayStatusFilter, setTripayStatusFilter] = useState('ALL');
  const [reportData, setReportData] = useState<any>(null);
  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const lockedPeriodSet = useMemo(() => new Set(periodLocks.map((p: any) => String(p.period))), [periodLocks]);

  useEffect(() => {
    if (!navNonce) return;
    setSubTab(initialSubTab);
    if (initialCoaSubMode) {
      setCoaSubMode(initialCoaSubMode);
    }
    if (initialSearch !== undefined) {
      setJrnSearch(initialSearch);
      setCoaSearch('');
      if (initialSubTab === 'journals' && initialSearch.trim()) {
        setJrnStartDate('');
        setJrnEndDate('');
        setJrnTypeFilter('ALL');
        setJrnStatusFilter('ALL');
        setJrnSourceFilter('ALL');
      }
    }
    if (initialReportType) {
      setReportType(initialReportType);
    }
    if (initialCoaId) {
      setSelectedGlCoaId(String(initialCoaId));
    }
    if (initialPeriod && /^\d{4}-\d{2}$/.test(initialPeriod)) {
      const [y, m] = initialPeriod.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      setStartDate(`${initialPeriod}-01`);
      setEndDate(`${initialPeriod}-${String(lastDay).padStart(2, '0')}`);
    }
  }, [navNonce, initialSubTab, initialCoaSubMode, initialSearch, initialReportType, initialCoaId, initialPeriod]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowCoaModal(false);
      setShowPmModal(false);
      setShowJrnModal(false);
      setEditingJournal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadAccountingData = async () => {
    try {
      const jQs = new URLSearchParams();
      if (jrnStartDate) jQs.set('startDate', jrnStartDate);
      if (jrnEndDate) jQs.set('endDate', jrnEndDate);
      if (jrnStatusFilter !== 'ALL') jQs.set('status', jrnStatusFilter);
      if (jrnTypeFilter !== 'ALL') jQs.set('referenceType', jrnTypeFilter);
      if (jrnSourceFilter !== 'ALL') jQs.set('sourceChannel', jrnSourceFilter);
      if (jrnSearch.trim()) jQs.set('search', jrnSearch.trim());

      const [cRes, pmRes, jRes, plRes, grpRes, obRes] = await Promise.all([
        apiFetch('/api/coa'),
        apiFetch('/api/payment-methods'),
        apiFetch(`/api/journals?${jQs.toString()}`),
        apiFetch('/api/accounting/period-locks'),
        apiFetch('/api/customer-groups'),
        apiFetch('/api/coa/opening-balances'),
      ]);
      setCoaList(cRes);
      setPaymentMethods(pmRes);
      setJournals(jRes);
      if (jrnSearch.trim() && Array.isArray(jRes) && jRes.length > 0 && jRes.length <= 5) {
        const autoExp: Record<number, boolean> = {};
        for (const item of jRes) autoExp[item.id] = true;
        setExpandedJournalIds(autoExp);
      }
      setPeriodLocks(plRes);
      setCustomerGroups(Array.isArray(grpRes) ? grpRes : []);
      if (obRes) {
        setOpeningCutoffDate(obRes.cutoff_date || '');
        const draftMap: Record<number, string> = {};
        for (const acc of cRes) {
          draftMap[acc.id] = String(Number(acc.opening_balance || 0));
        }
        setOpeningDrafts(draftMap);
      }
      if (!selectedGlCoaId && cRes.length > 0) {
        setSelectedGlCoaId(String(cRes[0].id));
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const loadChecklist = async (period: string) => {
    if (!period) return;
    try {
      const res = await apiFetch(`/api/accounting/period-checklist?period=${encodeURIComponent(period)}`);
      setPeriodChecklist(res);
    } catch {
      // ignore
    }
  };

  const loadYearClosePreview = async (yearStr = closeYearInput) => {
    if (!/^\d{4}$/.test(yearStr)) return;
    setYearCloseLoading(true);
    try {
      const res = await apiFetch(`/api/accounting/year-close/preview?year=${encodeURIComponent(yearStr)}`);
      setYearClosePreview(res);
    } catch (err: any) {
      setYearClosePreview(null);
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setYearCloseLoading(false);
    }
  };

  useEffect(() => {
    setJrnPage(1);
    loadAccountingData();
  }, [jrnStartDate, jrnEndDate, jrnStatusFilter, jrnTypeFilter, jrnSourceFilter, jrnSearch]);

  useEffect(() => {
    if (subTab === 'journals') {
      loadChecklist(lockPeriodInput);
      loadYearClosePreview(closeYearInput);
    }
  }, [subTab, lockPeriodInput]);

  const loadReport = async () => {
    if (!canViewReports) return;
    try {
      let url = '';
      if (reportType === 'income-statement') {
        url = `/api/reports/income-statement?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'balance-sheet') {
        url = `/api/reports/balance-sheet?asOfDate=${endDate}`;
      } else if (reportType === 'cash-flow') {
        url = `/api/reports/cash-flow?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'trial-balance') {
        url = `/api/reports/trial-balance?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'general-ledger') {
        if (!selectedGlCoaId) return;
        url = `/api/reports/general-ledger?coaId=${selectedGlCoaId}&startDate=${startDate}&endDate=${endDate}&excludeReversed=${hideReversedGl ? '1' : '0'}`;
      } else if (reportType === 'cash-bank') {
        url = `/api/reports/cash-bank?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'receivables') {
        url = `/api/reports/receivables?groupId=${encodeURIComponent(arGroupFilter)}`;
      } else if (reportType === 'receipts') {
        url = `/api/reports/receipts?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'expenses') {
        url = `/api/reports/expenses?startDate=${startDate}&endDate=${endDate}`;
      } else if (reportType === 'fixed-assets') {
        url = `/api/reports/fixed-assets`;
      } else if (reportType === 'tripay-billing') {
        const qs = new URLSearchParams();
        if (startDate && endDate) {
          qs.set('startDate', startDate);
          qs.set('endDate', endDate);
        }
        if (tripayMethodFilter !== 'ALL') qs.set('method', tripayMethodFilter);
        if (tripayStatusFilter !== 'ALL') qs.set('status', tripayStatusFilter);
        url = `/api/reports/tripay-billing?${qs.toString()}`;
      } else if (reportType === 'payment-methods') {
        const qs = new URLSearchParams();
        if (startDate && endDate) {
          qs.set('startDate', startDate);
          qs.set('endDate', endDate);
        }
        url = `/api/reports/payment-methods?${qs.toString()}`;
      }
      const res = await apiFetch(url);
      setReportData(res);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    setReportPage(1);
    if (subTab === 'reports') {
      loadReport();
    }
  }, [subTab, reportType, startDate, endDate, selectedGlCoaId, arGroupFilter, tripayMethodFilter, tripayStatusFilter, hideReversedGl]);

  useEffect(() => {
    const onRefresh = () => {
      loadAccountingData();
      if (subTab === 'reports') {
        loadReport();
      }
    };
    window.addEventListener('perwira:refresh-alerts', onRefresh);
    return () => window.removeEventListener('perwira:refresh-alerts', onRefresh);
  }, [subTab, reportType, startDate, endDate, selectedGlCoaId, arGroupFilter, tripayMethodFilter, tripayStatusFilter, hideReversedGl]);

  const applyPreset = (preset: 'this-month' | 'last-month' | '3-months' | 'this-year') => {
    const today = getJakartaTodayYmd();
    const [y, mIdx] = today.split('-').map(Number);
    const m = mIdx - 1;
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'this-month') {
      setStartDate(fmt(new Date(y, m, 1)));
      setEndDate(today);
    } else if (preset === 'last-month') {
      setStartDate(fmt(new Date(y, m - 1, 1)));
      setEndDate(fmt(new Date(y, m, 0)));
    } else if (preset === '3-months') {
      setStartDate(fmt(new Date(y, m - 2, 1)));
      setEndDate(today);
    } else if (preset === 'this-year') {
      setStartDate(`${y}-01-01`);
      setEndDate(today);
    }
  };

  const filteredCoa = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return coaList.filter((c) => {
      if (coaCatFilter !== 'ALL' && c.category !== coaCatFilter) return false;
      if (q && !`${c.code} ${c.name} ${c.sub_category || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [coaList, coaSearch, coaCatFilter]);

  const openingAccounts = useMemo(
    () => coaList.filter((c) => ['ASET', 'KEWAJIBAN', 'EKUITAS'].includes(c.category)),
    [coaList],
  );

  const openingSummary = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    for (const acc of coaList) {
      const val = Number(openingDrafts[acc.id] ?? acc.opening_balance ?? 0);
      const safe = Number.isFinite(val) ? val : 0;
      if (acc.normal_balance === 'DEBIT') totalDebit += safe;
      else totalCredit += safe;
    }
    const rDebit = Math.round(totalDebit * 100) / 100;
    const rCredit = Math.round(totalCredit * 100) / 100;
    const diff = Math.round((rDebit - rCredit) * 100) / 100;
    return {
      totalDebit: rDebit,
      totalCredit: rCredit,
      diff,
      isBalanced: Math.abs(diff) < 0.05,
    };
  }, [coaList, openingDrafts]);

  const handleAutoBalanceOpening = (targetCode: '3101' | '3103') => {
    const targetAcc = coaList.find((c) => c.code === targetCode);
    if (!targetAcc) {
      setFeedback({ type: 'err', text: `Akun ${targetCode} tidak ditemukan.` });
      return;
    }
    const curVal = Number(openingDrafts[targetAcc.id] ?? targetAcc.opening_balance ?? 0) || 0;
    const nextVal = Math.round((curVal + openingSummary.diff) * 100) / 100;
    if (nextVal < 0 && targetCode !== '3103') {
      setFeedback({
        type: 'err',
        text: `Nilai penyeimbang ke ${targetCode} menjadi negatif (${formatRp(nextVal)}). Gunakan akun 3103 Saldo Laba atau sesuaikan saldo kewajiban/aset terlebih dahulu.`,
      });
      return;
    }
    setOpeningDrafts((prev) => ({
      ...prev,
      [targetAcc.id]: String(nextVal),
    }));
  };

  const handleResetOpeningDrafts = () => {
    const draftMap: Record<number, string> = {};
    for (const acc of coaList) {
      draftMap[acc.id] = String(Number(acc.opening_balance || 0));
    }
    setOpeningDrafts(draftMap);
  };

  const handleSaveOpeningBalances = async () => {
    setFeedback(null);
    setOpeningSaving(true);
    try {
      const items = openingAccounts.map((acc) => ({
        coa_id: acc.id,
        opening_balance: Number(openingDrafts[acc.id] ?? acc.opening_balance ?? 0) || 0,
      }));
      const res = await apiFetch('/api/coa/opening-balances', {
        method: 'PUT',
        body: JSON.stringify({
          cutoff_date: openingCutoffDate,
          items,
        }),
      });
      setFeedback({
        type: 'ok',
        text: `Setup Saldo Awal tersimpan (${res.updatedCount} akun diperbarui · Total Debit/Kredit ${formatRp(res.totalDebit)}).`,
      });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setOpeningSaving(false);
    }
  };

  const pagedJournals = useMemo(() => {
    const start = (jrnPage - 1) * jrnPageSize;
    return journals.slice(start, start + jrnPageSize);
  }, [journals, jrnPage, jrnPageSize]);

  const handleSaveCoa = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingCoa) {
        await apiFetch(`/api/coa/${editingCoa.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...coaForm,
            opening_balance: Number(coaForm.opening_balance || 0),
          }),
        });
        setFeedback({ type: 'ok', text: `Akun ${coaForm.code} berhasil diperbarui.` });
      } else {
        await apiFetch('/api/coa', {
          method: 'POST',
          body: JSON.stringify({
            ...coaForm,
            parent_id: coaForm.parent_id ? Number(coaForm.parent_id) : null,
            opening_balance: Number(coaForm.opening_balance || 0),
          }),
        });
        setFeedback({ type: 'ok', text: `Akun ${coaForm.code} - ${coaForm.name} berhasil ditambahkan.` });
      }
      setShowCoaModal(false);
      setEditingCoa(null);
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleToggleCoaActive = async (c: any) => {
    try {
      await apiFetch(`/api/coa/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !c.is_active }),
      });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleUpdatePaymentMethodCoa = async (pmId: number, defaultCoaId: number) => {
    try {
      await apiFetch(`/api/payment-methods/${pmId}`, {
        method: 'PATCH',
        body: JSON.stringify({ default_coa_id: defaultCoaId }),
      });
      setFeedback({ type: 'ok', text: 'Akun COA default metode pembayaran diperbarui.' });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleTogglePaymentMethodActive = async (pm: any) => {
    try {
      await apiFetch(`/api/payment-methods/${pm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !pm.is_active }),
      });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleCreatePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/payment-methods', {
        method: 'POST',
        body: JSON.stringify({
          ...pmForm,
          default_coa_id: Number(pmForm.default_coa_id),
        }),
      });
      setShowPmModal(false);
      setPmForm({ code: '', name: '', channel_type: 'MANUAL', default_coa_id: '', description: '' });
      setFeedback({ type: 'ok', text: `Metode pembayaran ${pmForm.name} berhasil ditambahkan.` });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleLockPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/accounting/period-locks', {
        method: 'POST',
        body: JSON.stringify({ period: lockPeriodInput, notes: lockNotesInput }),
      });
      setLockNotesInput('');
      setFeedback({
        type: 'ok',
        text: `Periode ${formatBillingPeriodID(lockPeriodInput)} berhasil dikunci (Tutup Buku).`,
      });
      loadAccountingData();
      loadChecklist(lockPeriodInput);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleUnlockPeriod = async (period: string) => {
    try {
      await apiFetch(`/api/accounting/period-locks/${encodeURIComponent(period)}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Kunci periode ${formatBillingPeriodID(period)} telah dibuka.` });
      loadAccountingData();
      loadChecklist(lockPeriodInput);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleExecuteYearClose = async () => {
    if (!/^\d{4}$/.test(closeYearInput)) return;
    setYearCloseExecuting(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/accounting/year-close', {
        method: 'POST',
        body: JSON.stringify({ year: closeYearInput }),
      });
      setShowYearCloseConfirm(false);
      setFeedback({
        type: 'ok',
        text: `Tutup Tahun Buku ${closeYearInput} berhasil (${formatRp(res.netProfit)} dipindahkan ke 3103 Saldo Laba).`,
      });
      loadAccountingData();
      loadYearClosePreview(closeYearInput);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setYearCloseExecuting(false);
    }
  };

  const jrnTotalDebit = jrnForm.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const jrnTotalCredit = jrnForm.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const jrnBalanced = jrnTotalDebit > 0 && Math.abs(jrnTotalDebit - jrnTotalCredit) < 0.01;

  const resetJrnForm = () => ({
    journal_date: getJakartaTodayYmd(),
    reference_code: '',
    description: '',
    lines: [
      { coa_id: '', debit: '', credit: '', description: '' },
      { coa_id: '', debit: '', credit: '', description: '' },
    ],
  });

  const openCreateManualJournalModal = () => {
    setEditingJournal(null);
    setJrnForm(resetJrnForm());
    setShowJrnModal(true);
  };

  const openEditManualJournalModal = (j: any) => {
    const mappedLines = Array.isArray(j.lines) && j.lines.length >= 2
      ? j.lines.map((l: any) => ({
          coa_id: String(l.coa_id || ''),
          debit: Number(l.debit || 0) > 0 ? String(l.debit) : '',
          credit: Number(l.credit || 0) > 0 ? String(l.credit) : '',
          description: l.description || '',
        }))
      : resetJrnForm().lines;
    setEditingJournal(j);
    setJrnForm({
      journal_date: j.journal_date || getJakartaTodayYmd(),
      reference_code: j.reference_code || '',
      description: j.description || '',
      lines: mappedLines,
    });
    setShowJrnModal(true);
  };

  const handleCreateManualJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (jrnSubmitting) return;
    setJrnSubmitting(true);
    try {
      const payload = {
        journal_date: jrnForm.journal_date,
        reference_code: jrnForm.reference_code,
        description: jrnForm.description,
        lines: jrnForm.lines.map((l) => ({
          coa_id: Number(l.coa_id),
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
          description: l.description,
        })),
      };
      if (editingJournal) {
        const res = await apiFetch(`/api/journals/${editingJournal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setShowJrnModal(false);
        setEditingJournal(null);
        setJrnForm(resetJrnForm());
        setFeedback({
          type: 'ok',
          text: `Jurnal ${editingJournal.journal_number} diperbarui & digantikan jurnal #${res.journal_number || res.id}.`,
        });
      } else {
        await apiFetch('/api/journals', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShowJrnModal(false);
        setJrnForm(resetJrnForm());
        setFeedback({ type: 'ok', text: 'Jurnal manual double-entry berhasil dibukukan.' });
      }
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setJrnSubmitting(false);
    }
  };

  const handleReverseJournal = async (j: any) => {
    const reason = `Koreksi pembalikan ${j.journal_number}`;
    try {
      const res = await apiFetch(`/api/journals/${j.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setFeedback({
        type: 'ok',
        text: `Jurnal ${j.journal_number} berhasil dibalik dengan jurnal pembalik #${res.reversal_journal_id}.`,
      });
      loadAccountingData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const getExportRowsForCurrentReport = (): Record<string, any>[] => {
    if (!reportData) return [];
    if (reportType === 'income-statement') {
      const revs = (reportData.revenues || []).filter((r: any) => !hideZeroAccounts || Math.abs(r.amount) > 0.01);
      const exps = (reportData.expenses || []).filter((e: any) => !hideZeroAccounts || Math.abs(e.amount) > 0.01);
      return [
        ...revs.map((r: any) => ({ Kelompok: 'PENDAPATAN', Kode: r.code, Akun: r.name, Nominal: r.amount })),
        { Kelompok: 'SUBTOTAL', Kode: '', Akun: 'Total Pendapatan', Nominal: reportData.totalRevenue },
        ...exps.map((e: any) => ({ Kelompok: 'BEBAN', Kode: e.code, Akun: e.name, Nominal: -e.amount })),
        { Kelompok: 'SUBTOTAL', Kode: '', Akun: 'Total Beban', Nominal: -reportData.totalExpense },
        { Kelompok: 'RINGKASAN', Kode: '', Akun: 'LABA / (RUGI) BERSIH', Nominal: reportData.netProfit },
      ];
    }
    if (reportType === 'balance-sheet') {
      const filterZero = (arr: any[]) =>
        (arr || []).filter((x: any) => !hideZeroAccounts || Math.abs(Number(x.amount || 0)) > 0.01);
      return [
        ...filterZero(reportData.currentAssets).map((a: any) => ({
          Seksi: 'ASET LANCAR',
          Kode: a.code,
          Akun: a.name,
          Saldo: a.amount,
        })),
        ...filterZero(reportData.fixedAssets).map((a: any) => ({
          Seksi: 'ASET TETAP',
          Kode: a.code,
          Akun: a.name,
          Saldo: a.amount,
        })),
        { Seksi: 'TOTAL ASET', Kode: '', Akun: 'TOTAL ASET', Saldo: reportData.totalAssets },
        ...filterZero(reportData.liabilities).map((l: any) => ({
          Seksi: 'KEWAJIBAN',
          Kode: l.code,
          Akun: l.name,
          Saldo: l.amount,
        })),
        ...filterZero(reportData.equity).map((e: any) => ({
          Seksi: 'EKUITAS',
          Kode: e.code,
          Akun: e.name,
          Saldo: e.amount,
        })),
        {
          Seksi: 'TOTAL KEWAJIBAN & EKUITAS',
          Kode: '',
          Akun: 'TOTAL KEWAJIBAN & EKUITAS',
          Saldo: reportData.totalLiabilitiesAndEquity,
        },
      ];
    }
    if (reportType === 'trial-balance') {
      return (reportData.rows || [])
        .filter(
          (r: any) =>
            !hideZeroAccounts ||
            Math.abs(r.period_debit) > 0.01 ||
            Math.abs(r.period_credit) > 0.01 ||
            Math.abs(r.ending_debit) > 0.01 ||
            Math.abs(r.ending_credit) > 0.01,
        )
        .map((r: any) => ({
          Kode: r.code,
          Nama: r.name,
          Kategori: r.category,
          Mutasi_Debit: r.period_debit,
          Mutasi_Kredit: r.period_credit,
          Debit_Akhir: r.ending_debit,
          Kredit_Akhir: r.ending_credit,
        }));
    }
    if (reportType === 'general-ledger') {
      return (reportData.entries || []).map((e: any) => ({
        Tanggal: e.journal_date,
        No_Jurnal: e.journal_number,
        Keterangan: e.line_description || e.journal_description,
        Debit: e.debit,
        Kredit: e.credit,
        Saldo: e.running_balance,
      }));
    }
    if (reportType === 'cash-flow') {
      return (reportData.items || []).map((i: any) => ({
        Tanggal: i.journal_date,
        No_Jurnal: i.journal_number,
        Aktivitas: i.activity,
        Akun: i.coa_name,
        Keterangan: i.description,
        Arus_Kas_Bersih: i.net_cash,
      }));
    }
    if (reportType === 'cash-bank') {
      return (reportData.accounts || []).map((a: any) => ({
        Kode: a.code,
        Rekening: a.name,
        Saldo_Awal: a.opening_balance,
        Dana_Masuk: a.cash_in,
        Dana_Keluar: a.cash_out,
        Mutasi_Bersih: a.net_change,
        Saldo_Akhir: a.ending_balance,
      }));
    }
    if (reportType === 'receivables') {
      return (reportData.rows || []).map((r: any) => ({
        Invoice: r.invoice_number,
        Pelanggan: r.customer_name_snapshot,
        Kelompok: r.group_name || '-',
        Jatuh_Tempo: r.due_date,
        Umur_Hari: r.overdue_days,
        Sisa_Tagihan: r.remaining_amount,
      }));
    }
    if (reportType === 'receipts') {
      return (reportData.rows || []).map((r: any) => ({
        Tanggal: r.receipt_date,
        Kanal: r.channel,
        Referensi: r.ref_code,
        Pelanggan: r.customer_name,
        Kelompok: r.group_name,
        Metode: r.payment_method,
        Dana_Bersih: r.net_amount,
      }));
    }
    if (reportType === 'expenses') {
      return (reportData.rows || []).map((r: any) => ({
        No_Bukti: r.expense_number,
        Tanggal: r.transaction_date,
        Periode: r.accounting_period,
        Kategori: r.category_name,
        Jenis: r.is_fixed_asset ? 'Aset Tetap' : 'Operasional',
        Vendor: r.vendor_name || '-',
        Deskripsi: r.description,
        Akun_Sumber: `${r.source_coa_code} — ${r.source_coa_name}`,
        Status_Bayar: r.payment_status || 'LUNAS',
        Nominal: r.amount,
      }));
    }
    if (reportType === 'fixed-assets') {
      return (reportData.rows || []).map((fa: any) => ({
        Kode: fa.asset_code,
        Nama_Aset: fa.name,
        COA: `${fa.asset_coa_code} — ${fa.asset_coa_name}`,
        Tgl_Perolehan: fa.acquisition_date,
        Harga_Perolehan: fa.acquisition_cost,
        Umur_Bulan: fa.useful_life_months,
        Susut_Per_Bulan: fa.monthly_depreciation,
        Akumulasi_Penyusutan: fa.accumulated_depreciation,
        Nilai_Buku: fa.net_book_value,
        Status: fa.status,
      }));
    }
    if (reportType === 'tripay-billing') {
      return (reportData.rows || []).map((r: any) => ({
        Waktu: r.tx_time,
        Reference: r.reference,
        Merchant_Ref: r.merchant_ref || '-',
        Invoice: r.matched_invoice_number || '-',
        Bulan_Tagihan: r.billing_period ? formatBillingPeriodID(r.billing_period) : '-',
        Pelanggan: r.customer_name || '-',
        Metode: r.payment_name,
        Dana_Masuk: r.dana_masuk,
        Biaya_Pelanggan: r.fee_customer,
        Biaya_Merchant: r.fee_merchant,
        Diterima_Rekening_Tripay: r.diterima_rekening_tripay,
        Status: r.status,
      }));
    }
    if (reportType === 'payment-methods') {
      return (reportData.methods || []).map((m: any) => ({
        Metode_Pembayaran: m.name,
        Kanal: m.channel_type,
        Jumlah_Tx: m.tx_count,
        Tagihan_ISP: m.total_bill_isp,
        Biaya_Pelanggan: m.total_fee_customer,
        Total_Dibayar: m.total_paid_customer,
        Biaya_Merchant: m.total_fee_merchant,
        Rata_Rata_Biaya: m.avg_fee_merchant,
        Dana_Bersih_Diterima: m.total_net_received,
      }));
    }
    return [];
  };

  const paginateList = <T,>(arr: T[]): T[] => {
    const start = (reportPage - 1) * reportPageSize;
    return arr.slice(start, start + reportPageSize);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Akuntansi Double-Entry & Laporan Keuangan</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Daftar akun (COA) dengan saldo akhir, jurnal umum berimbang, tutup buku, dan 12 laporan keuangan tervalidasi
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            onClick={() => setSubTab('coa')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'coa' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Chart of Accounts ({coaList.length})
          </button>
          <button
            onClick={() => setSubTab('journals')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'journals' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Jurnal Double-Entry ({journals.length})
          </button>
          {canViewReports && (
            <button
              onClick={() => setSubTab('reports')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subTab === 'reports' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Laporan Keuangan (12)
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between no-print ${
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

      {/* SUBTAB 1: COA */}
      {subTab === 'coa' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setCoaSubMode('accounts')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                  coaSubMode === 'accounts' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                Daftar Akun COA ({coaList.length})
              </button>
              <button
                type="button"
                onClick={() => setCoaSubMode('opening')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                  coaSubMode === 'opening' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                Setup Saldo Awal
              </button>
              <button
                type="button"
                onClick={() => setCoaSubMode('methods')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
                  coaSubMode === 'methods' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                Mapping Metode Bayar ({paymentMethods.length})
              </button>
            </div>

            {coaSubMode === 'accounts' && canManageCoa && (
              <button
                onClick={() => {
                  setEditingCoa(null);
                  setCoaForm({
                    code: '',
                    name: '',
                    category: 'ASET',
                    sub_category: 'Aset Lancar',
                    parent_id: '',
                    normal_balance: 'DEBIT',
                    opening_balance: '0',
                  });
                  setShowCoaModal(true);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Akun / Subakun
              </button>
            )}

            {coaSubMode === 'methods' && canManageMethods && (
              <button
                type="button"
                onClick={() => setShowPmModal(true)}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Metode Pembayaran
              </button>
            )}
          </div>

          {coaSubMode === 'accounts' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative min-w-[220px] flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={coaSearch}
                    onChange={(e) => setCoaSearch(e.target.value)}
                    placeholder="Cari kode atau nama akun..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['ALL', 'Semua'],
                    ['ASET', 'Aset'],
                    ['KEWAJIBAN', 'Kewajiban'],
                    ['EKUITAS', 'Ekuitas'],
                    ['PENDAPATAN', 'Pendapatan'],
                    ['BEBAN', 'Beban'],
                  ].map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setCoaCatFilter(k)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border ${
                        coaCatFilter === k
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2 px-2 font-medium">Kode</th>
                      <th className="py-2 px-2 font-medium">Nama Akun</th>
                      <th className="py-2 px-2 font-medium">Kategori / Sub</th>
                      <th className="py-2 px-2 font-medium">Normal</th>
                      <th className="py-2 px-2 font-medium text-right">Saldo Awal</th>
                      <th className="py-2 px-2 font-medium text-right">Mutasi Debit</th>
                      <th className="py-2 px-2 font-medium text-right">Mutasi Kredit</th>
                      <th className="py-2 px-2 font-medium text-right">Saldo Akhir</th>
                      <th className="py-2 px-2 font-medium">Status</th>
                      {(canManageCoa || canViewReports) && <th className="py-2 px-2 font-medium text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCoa.map((c) => {
                      const endBal = Number(c.ending_balance ?? 0);
                      return (
                        <tr key={c.id} className={`hover:bg-slate-50 ${!c.is_active ? 'opacity-50' : ''}`}>
                          <td className="py-2 px-2 font-mono font-semibold text-slate-900">{c.code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">{c.name}</td>
                          <td className="py-2 px-2 text-slate-600">
                            {c.category} · {c.sub_category}
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-600">{c.normal_balance}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{formatRp(c.opening_balance)}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{formatRp(c.total_debit)}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{formatRp(c.total_credit)}</td>
                          <td
                            className={`py-2 px-2 text-right font-mono font-semibold tabular-nums ${
                              endBal < 0 ? 'text-red-700' : 'text-slate-900'
                            }`}
                          >
                            {formatRp(endBal)}
                          </td>
                          <td className="py-2 px-2">{c.is_active ? 'Aktif' : 'Nonaktif'}</td>
                          {(canManageCoa || canViewReports) && (
                            <td className="py-2 px-2 text-right whitespace-nowrap">
                              <RowActionsMenu
                                triggerTitle={`Aksi akun ${c.code}`}
                                items={[
                                  {
                                    key: 'gl',
                                    label: 'Lihat Buku Besar',
                                    icon: <BookOpen className="w-3.5 h-3.5" />,
                                    tone: 'primary',
                                    hidden: !canViewReports,
                                    onClick: () => {
                                      setSelectedGlCoaId(String(c.id));
                                      setReportType('general-ledger');
                                      setSubTab('reports');
                                    },
                                  },
                                  {
                                    key: 'edit',
                                    label: 'Ubah Akun COA',
                                    icon: <Settings2 className="w-3.5 h-3.5" />,
                                    hidden: !canManageCoa,
                                    onClick: () => {
                                      setEditingCoa(c);
                                      setCoaForm({
                                        code: c.code,
                                        name: c.name,
                                        category: c.category,
                                        sub_category: c.sub_category,
                                        parent_id: c.parent_id ? String(c.parent_id) : '',
                                        normal_balance: c.normal_balance,
                                        opening_balance: String(c.opening_balance || 0),
                                      });
                                      setShowCoaModal(true);
                                    },
                                  },
                                  {
                                    key: 'toggle',
                                    label: c.is_active ? 'Nonaktifkan Akun' : 'Aktifkan Akun',
                                    tone: c.is_active ? 'warning' : 'success',
                                    hidden: !canManageCoa,
                                    onClick: () => handleToggleCoaActive(c),
                                  },
                                ]}
                              />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {coaSubMode === 'opening' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="space-y-1 max-w-xl">
                  <h3 className="text-sm font-semibold text-slate-900">Setup Saldo Awal Neraca (Cut-Off Pembukuan)</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Masukkan saldo awal Kas, Bank, Clearing Tripay, Piutang, Utang, dan Modal sekaligus dalam satu layar.
                    Total Debit dan Total Kredit harus seimbang (<strong>Selisih Rp 0</strong>) sebelum disimpan agar Neraca selalu balance.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="font-medium text-slate-700 whitespace-nowrap">Tanggal Cut-Off:</label>
                  <input
                    type="date"
                    value={openingCutoffDate}
                    disabled={!canManageCoa}
                    onChange={(e) => setOpeningCutoffDate(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-medium text-slate-500">Total Saldo Awal Debit</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {formatRp(openingSummary.totalDebit)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-medium text-slate-500">Total Saldo Awal Kredit</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {formatRp(openingSummary.totalCredit)}
                  </div>
                </div>
                <div
                  className={`p-3.5 rounded-xl border ${
                    openingSummary.isBalanced
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="text-[11px] font-medium">Status Keseimbangan</div>
                  <div className="text-base font-bold font-mono tabular-nums mt-1">
                    {openingSummary.isBalanced
                      ? 'Seimbang (Rp 0)'
                      : `Selisih ${formatRp(Math.abs(openingSummary.diff))}`}
                  </div>
                </div>
              </div>

              {canManageCoa && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {!openingSummary.isBalanced && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAutoBalanceOpening('3101')}
                          className="px-3 py-1.5 text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200 rounded-lg hover:bg-sky-100"
                        >
                          Seimbangkan ke 3101 Modal Pemilik
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAutoBalanceOpening('3103')}
                          className="px-3 py-1.5 text-xs font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                        >
                          Seimbangkan ke 3103 Saldo Laba
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={handleResetOpeningDrafts}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset ke Tersimpan
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!openingSummary.isBalanced || openingSaving}
                    onClick={handleSaveOpeningBalances}
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {openingSaving ? 'Menyimpan...' : 'Simpan Setup Saldo Awal'}
                  </button>
                </div>
              )}

              <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
                Catatan: Aset tetap lama yang dicatat melalui menu <strong>Pengeluaran &amp; Aset Tetap → + Saldo Awal Aset</strong> sudah otomatis membuat jurnal ke akun 1201/1202 dan 3103, sehingga tidak perlu dimasukkan ganda di tabel ini.
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2 px-2 font-medium">Kode</th>
                      <th className="py-2 px-2 font-medium">Nama Akun</th>
                      <th className="py-2 px-2 font-medium">Kategori / Sub</th>
                      <th className="py-2 px-2 font-medium">Posisi Normal</th>
                      <th className="py-2 px-2 font-medium text-right">Saldo Awal (Rp)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {openingAccounts.map((acc) => {
                      const valStr = openingDrafts[acc.id] ?? String(Number(acc.opening_balance || 0));
                      const isCashHighlight = ['1101', '1102', '1103', '1104', '1105'].includes(acc.code);
                      return (
                        <tr
                          key={acc.id}
                          className={`hover:bg-slate-50 ${isCashHighlight ? 'bg-sky-50/40' : ''} ${
                            !acc.is_active ? 'opacity-50' : ''
                          }`}
                        >
                          <td className="py-2 px-2 font-mono font-semibold text-slate-900">{acc.code}</td>
                          <td className="py-2 px-2 font-medium text-slate-900">{acc.name}</td>
                          <td className="py-2 px-2 text-slate-600">
                            {acc.category} · {acc.sub_category}
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-600">{acc.normal_balance}</td>
                          <td className="py-1.5 px-2 text-right">
                            {canManageCoa ? (
                              <input
                                type="number"
                                step="1"
                                min={acc.code === '3103' ? undefined : '0'}
                                value={valStr}
                                onChange={(e) =>
                                  setOpeningDrafts((prev) => ({
                                    ...prev,
                                    [acc.id]: e.target.value,
                                  }))
                                }
                                className="w-44 px-2.5 py-1 text-right font-mono tabular-nums border border-slate-200 rounded-md bg-white focus:border-slate-400 focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono tabular-nums">{formatRp(Number(valStr || 0))}</span>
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

          {coaSubMode === 'methods' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Sesuaikan akun Kas/Bank/Clearing default yang otomatis didebit/dikredit oleh masing-masing metode pembayaran.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2.5 px-4 font-medium">Kode</th>
                      <th className="py-2.5 px-4 font-medium">Metode Pembayaran</th>
                      <th className="py-2.5 px-4 font-medium">Kanal</th>
                      <th className="py-2.5 px-4 font-medium">Akun Kas / Bank / Clearing Default</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      {canManageMethods && <th className="py-2.5 px-4 font-medium text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paymentMethods.map((pm) => (
                      <tr key={pm.id} className={!pm.is_active ? 'opacity-50' : ''}>
                        <td className="py-2.5 px-4 font-mono">{pm.code}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{pm.name}</td>
                        <td className="py-2.5 px-4 text-slate-600">{pm.channel_type}</td>
                        <td className="py-2.5 px-4">
                          {canManageMethods ? (
                            <select
                              value={pm.default_coa_id}
                              onChange={(e) => handleUpdatePaymentMethodCoa(pm.id, Number(e.target.value))}
                              className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                            >
                              {coaList
                                .filter((c) => c.category === 'ASET' && c.is_active)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.code} — {c.name}
                                  </option>
                                ))}
                            </select>
                          ) : (
                            <span>
                              {pm.default_coa_code} — {pm.default_coa_name}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={pm.is_active ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                            {pm.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        {canManageMethods && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleTogglePaymentMethodActive(pm)}
                              className="text-amber-700 hover:underline font-medium"
                            >
                              {pm.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: JURNAL DOUBLE-ENTRY */}
      {subTab === 'journals' && (
        <div className="space-y-4">
          {/* Tutup Buku Bulanan + Checklist Pra-Tutup Buku */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex flex-wrap items-center gap-1.5">
                  <Lock className="w-4 h-4 text-slate-700" />
                  <span>Tutup Buku Bulanan & Checklist Pra-Kunci Periode</span>
                  {lockedPeriodSet.has(lockPeriodInput) ? (
                    <span className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-medium">
                      <Lock className="w-3 h-3" />
                      Terkunci ({lockPeriodInput})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-medium">
                      <Unlock className="w-3 h-3" />
                      Terbuka ({lockPeriodInput})
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  Periksa kesiapan pembukuan sebelum mengunci bulan agar tidak ada transaksi tertunda atau penyusutan terlewat
                </p>
              </div>
              {canCreateJournal && (
                <form onSubmit={handleLockPeriod} className="flex flex-wrap items-center gap-2">
                  <input
                    type="month"
                    required
                    value={lockPeriodInput}
                    onChange={(e) => setLockPeriodInput(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <input
                    type="text"
                    value={lockNotesInput}
                    onChange={(e) => setLockNotesInput(e.target.value)}
                    placeholder="Catatan tutup buku..."
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg w-44"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Kunci Periode
                  </button>
                </form>
              )}
            </div>

            {periodChecklist && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-xs">
                <div
                  className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                    periodChecklist.pendingManual === 0
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {periodChecklist.pendingManual === 0 ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Manual pending: {periodChecklist.pendingManual}</span>
                </div>
                <div
                  className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                    periodChecklist.unreconciledTripay === 0
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {periodChecklist.unreconciledTripay === 0 ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Tripay PAID blm rekonsiliasi: {periodChecklist.unreconciledTripay}</span>
                </div>
                <div
                  className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                    periodChecklist.undepreciatedAssets === 0
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {periodChecklist.undepreciatedAssets === 0 ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Aset blm disusutkan: {periodChecklist.undepreciatedAssets}</span>
                </div>
                <div
                  className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                    periodChecklist.unpaidBills === 0
                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                      : 'bg-sky-50 border-sky-200 text-sky-900'
                  }`}
                >
                  <span>Hutang vendor aktif: {periodChecklist.unpaidBills}</span>
                </div>
              </div>
            )}

            {periodLocks.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                {periodLocks.map((pl) => (
                  <div
                    key={pl.period}
                    className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-700" />
                    <span className="font-semibold">{formatBillingPeriodID(pl.period)}</span>
                    <span className="text-amber-700 font-mono">({pl.period})</span>
                    {canCreateJournal && (
                      <button
                        type="button"
                        onClick={() => handleUnlockPeriod(pl.period)}
                        className="ml-1 text-red-700 hover:underline inline-flex items-center gap-0.5 font-medium"
                        title="Buka kunci periode ini"
                      >
                        <Unlock className="w-3 h-3" />
                        Buka
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tutup Tahun Buku (Jurnal Penutup Tahunan) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-slate-700" />
                  Tutup Tahun Buku (Jurnal Penutup Tahunan ke 3103 Saldo Laba)
                </h3>
                <p className="text-xs text-slate-500">
                  Menutup akumulasi akun Pendapatan (4xxx) &amp; Beban (5xxx) akhir tahun ke akun 3103 Saldo Laba pada tanggal 31 Desember.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={2020}
                  max={2099}
                  value={closeYearInput}
                  onChange={(e) => setCloseYearInput(e.target.value)}
                  className="w-24 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowYearCloseConfirm(false);
                    loadYearClosePreview(closeYearInput);
                  }}
                  disabled={yearCloseLoading}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  {yearCloseLoading ? 'Menghitung...' : 'Hitung Pratinjau'}
                </button>
              </div>
            </div>

            {yearClosePreview && (
              <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <span className="text-slate-500">Pendapatan {yearClosePreview.year}:</span>{' '}
                    <strong className="font-mono text-slate-900">{formatRp(yearClosePreview.totalRevenue)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Beban {yearClosePreview.year}:</span>{' '}
                    <strong className="font-mono text-slate-900">{formatRp(yearClosePreview.totalExpense)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Laba/Rugi Bersih → 3103:</span>{' '}
                    <strong
                      className={`font-mono ${
                        Number(yearClosePreview.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatRp(yearClosePreview.netProfit)}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {yearClosePreview.alreadyClosed ? (
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                      Sudah Ditutup ({yearClosePreview.existingJournal?.journal_number})
                    </span>
                  ) : yearClosePreview.revenues?.length === 0 && yearClosePreview.expenses?.length === 0 ? (
                    <span className="text-slate-400">Tidak ada mutasi Pendapatan/Beban tahun {yearClosePreview.year}.</span>
                  ) : canCreateJournal ? (
                    showYearCloseConfirm ? (
                      <div className="flex items-center gap-2">
                        <span className="text-amber-800 font-medium">
                          Buat jurnal penutup {yearClosePreview.closingDate}?
                        </span>
                        <button
                          type="button"
                          onClick={handleExecuteYearClose}
                          disabled={yearCloseExecuting}
                          className="px-3 py-1.5 bg-slate-900 text-white rounded-lg font-medium hover:bg-slate-800 disabled:opacity-50"
                        >
                          {yearCloseExecuting ? 'Memproses...' : 'Ya, Tutup Tahun'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowYearCloseConfirm(false)}
                          className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowYearCloseConfirm(true)}
                        className="px-3.5 py-1.5 bg-slate-900 text-white rounded-lg font-medium hover:bg-slate-800"
                      >
                        Eksekusi Tutup Tahun {yearClosePreview.year}
                      </button>
                    )
                  ) : null}
                </div>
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
                    value={jrnSearch}
                    onChange={(e) => setJrnSearch(e.target.value)}
                    placeholder="Cari no. jurnal, ref, keterangan..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <input
                  type="date"
                  value={jrnStartDate}
                  onChange={(e) => setJrnStartDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  type="date"
                  value={jrnEndDate}
                  onChange={(e) => setJrnEndDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <select
                  value={jrnTypeFilter}
                  onChange={(e) => setJrnTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Jenis Jurnal</option>
                  <option value="TRIPAY_PAYMENT">Tripay Masuk</option>
                  <option value="TRIPAY_SETTLEMENT">Settlement Bank</option>
                  <option value="MANUAL_PAYMENT">Bayar Manual</option>
                  <option value="INVOICE">Tagihan / Invoice</option>
                  <option value="EXPENSE_ALL">Pengeluaran & Hutang</option>
                  <option value="CASH_TRANSFER">Transfer Kas/Bank</option>
                  <option value="ASSET">Aset & Penyusutan</option>
                  <option value="MANUAL_JOURNAL">Jurnal Manual</option>
                  <option value="YEAR_CLOSING">Tutup Tahun Buku</option>
                  <option value="REVERSAL">Jurnal Pembalik</option>
                </select>
                <select
                  value={jrnSourceFilter}
                  onChange={(e) => setJrnSourceFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Sumber Input</option>
                  <option value="AI_ALL">Semua AI &amp; Bot Telegram</option>
                  <option value="WEB_AI">Input via AI Web</option>
                  <option value="TELEGRAM">Input via Bot Telegram</option>
                  <option value="SYSTEM">Input Manual / Sistem</option>
                </select>
                <select
                  value={jrnStatusFilter}
                  onChange={(e) => setJrnStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="POSTED">POSTED</option>
                  <option value="REVERSED">REVERSED</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setJrnCompactMode((p) => !p)}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  {jrnCompactMode ? 'Mode Kartu Lengkap' : 'Mode Tabel Ringkas'}
                </button>
                {canCreateJournal && (
                  <button
                    onClick={openCreateManualJournalModal}
                    className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Buat Jurnal Manual
                  </button>
                )}
              </div>
            </div>

            {pagedJournals.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">Belum ada jurnal sesuai filter.</div>
            ) : jrnCompactMode ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2 px-2 w-6"></th>
                      <th className="py-2 px-3 font-medium whitespace-nowrap">Tanggal</th>
                      <th className="py-2 px-3 font-medium whitespace-nowrap">No. Jurnal & Tipe</th>
                      <th className="py-2 px-3 font-medium">Keterangan</th>
                      <th className="py-2 px-3 font-medium text-right whitespace-nowrap">Nominal (D/K)</th>
                      <th className="py-2 px-3 font-medium whitespace-nowrap">Status</th>
                      <th className="py-2 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedJournals.map((j) => {
                      const isExpanded = Boolean(expandedJournalIds[j.id]);
                      return (
                        <React.Fragment key={j.id}>
                          <tr
                            onClick={() =>
                              setExpandedJournalIds((prev) => ({ ...prev, [j.id]: !prev[j.id] }))
                            }
                            className="cursor-pointer hover:bg-sky-50/40"
                          >
                            <td className="py-2.5 px-2 text-slate-400">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                              {formatDateID(j.journal_date)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-900">{j.journal_number}</div>
                              <div className="text-[10px] text-slate-500">{j.reference_type}</div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-800">
                              <div>{j.description}</div>
                              {j.source_channel === 'WEB_AI' && (
                                <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-medium">
                                  Input via AI Web
                                </div>
                              )}
                              {j.source_channel === 'TELEGRAM' && (
                                <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-medium">
                                  Input via Bot Telegram{j.source_meta ? ` · ${j.source_meta}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                              {formatRp(j.total_debit)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={j.status === 'REVERSED' ? 'text-amber-700 font-medium' : 'text-emerald-700 font-medium'}>
                                {j.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-2.5">
                                {canCreateJournal && j.status === 'POSTED' && j.reference_type === 'MANUAL_JOURNAL' && (
                                  <button
                                    type="button"
                                    onClick={() => openEditManualJournalModal(j)}
                                    className="text-sky-700 hover:underline inline-flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    Edit
                                  </button>
                                )}
                                {canCreateJournal && j.status === 'POSTED' && j.reference_type !== 'REVERSAL' && (
                                  <button
                                    type="button"
                                    onClick={() => handleReverseJournal(j)}
                                    className="text-amber-700 hover:underline inline-flex items-center gap-1"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Balik
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr data-no-zebra="1" className="bg-slate-50/90">
                              <td colSpan={7} className="px-8 py-2.5">
                                <table data-no-zebra="1" className="w-full text-xs">
                                  <tbody>
                                    {(j.lines || []).map((l: any) => (
                                      <tr key={l.id}>
                                        <td className="py-1 font-mono text-slate-600 w-20">{l.coa_code}</td>
                                        <td
                                          className={`py-1 ${
                                            l.credit > 0 ? 'pl-6 text-slate-600' : 'text-slate-900 font-medium'
                                          }`}
                                        >
                                          {l.coa_name}
                                          {l.description && l.description !== j.description && (
                                            <span className="text-slate-400 ml-2">({l.description})</span>
                                          )}
                                        </td>
                                        <td className="py-1 text-right font-mono tabular-nums w-32">
                                          {l.debit > 0 ? formatRp(l.debit) : ''}
                                        </td>
                                        <td className="py-1 text-right font-mono tabular-nums w-32">
                                          {l.credit > 0 ? formatRp(l.credit) : ''}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-3">
                {pagedJournals.map((j) => (
                  <div
                    key={j.id}
                    className="border border-slate-200 rounded-lg p-4 space-y-2 odd:bg-white even:bg-slate-100/70 hover:border-sky-300 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="text-xs flex flex-wrap items-center gap-y-1">
                        <span className="font-mono font-semibold text-slate-900">{j.journal_number}</span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="tabular-nums text-slate-600">{formatDateID(j.journal_date)}</span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="font-medium text-slate-800">{j.description}</span>
                        {j.source_channel === 'WEB_AI' && (
                          <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-medium">
                            Input via AI Web
                          </span>
                        )}
                        {j.source_channel === 'TELEGRAM' && (
                          <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-medium">
                            Input via Bot Telegram{j.source_meta ? ` · ${j.source_meta}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-slate-500">
                          Status:{' '}
                          <strong className={j.status === 'REVERSED' ? 'text-amber-700' : 'text-emerald-700'}>
                            {j.status}
                          </strong>
                        </span>
                        {canCreateJournal && j.status === 'POSTED' && j.reference_type === 'MANUAL_JOURNAL' && (
                          <button
                            type="button"
                            onClick={() => openEditManualJournalModal(j)}
                            className="text-sky-700 hover:underline flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                        )}
                        {canCreateJournal && j.status === 'POSTED' && j.reference_type !== 'REVERSAL' && (
                          <button
                            onClick={() => handleReverseJournal(j)}
                            className="text-amber-700 hover:underline flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Jurnal Pembalik
                          </button>
                        )}
                      </div>
                    </div>
                    <table data-no-zebra="1" className="w-full text-xs">
                      <tbody>
                        {(j.lines || []).map((l: any) => (
                          <tr key={l.id}>
                            <td className="py-1 font-mono text-slate-700 w-20">{l.coa_code}</td>
                            <td className={`py-1 ${l.credit > 0 ? 'pl-6 text-slate-600' : 'text-slate-900 font-medium'}`}>
                              {l.coa_name}
                            </td>
                            <td className="py-1 text-right font-mono tabular-nums w-32">
                              {l.debit > 0 ? formatRp(l.debit) : ''}
                            </td>
                            <td className="py-1 text-right font-mono tabular-nums w-32">
                              {l.credit > 0 ? formatRp(l.credit) : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}

            <PaginationBar
              total={journals.length}
              page={jrnPage}
              pageSize={jrnPageSize}
              onPageChange={setJrnPage}
              onPageSizeChange={setJrnPageSize}
              pageSizeOptions={[25, 50, 100]}
            />
          </div>
        </div>
      )}

      {/* SUBTAB 3: 12 LAPORAN KEUANGAN LENGKAP */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
            {/* Pemilih 12 Laporan Keuangan (Dropdown Terkelompok + Akses Cepat Inti) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <label
                  htmlFor="report-type-select"
                  className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap"
                >
                  Jenis Laporan:
                </label>
                <select
                  id="report-type-select"
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as ReportType)}
                  className="w-full sm:w-80 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                >
                  <optgroup label="Akuntansi Inti (1–6)">
                    {CORE_REPORTS.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Operasional ISP & Pembayaran (7–12)">
                    {ISP_REPORTS.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-0.5 hidden sm:inline">Akses Cepat:</span>
                {(
                  [
                    ['income-statement', 'Laba Rugi'],
                    ['balance-sheet', 'Neraca'],
                    ['cash-flow', 'Arus Kas'],
                    ['receivables', 'Piutang'],
                  ] as Array<[ReportType, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setReportType(key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      reportType === key
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {reportType !== 'receivables' && reportType !== 'fixed-assets' && (
                  <div className="flex flex-wrap items-center gap-1 mr-1">
                    <button
                      type="button"
                      onClick={() => applyPreset('this-month')}
                      className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50 hover:bg-slate-100"
                    >
                      Bulan Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('last-month')}
                      className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50 hover:bg-slate-100"
                    >
                      Bulan Lalu
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('3-months')}
                      className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50 hover:bg-slate-100"
                    >
                      3 Bulan
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('this-year')}
                      className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50 hover:bg-slate-100"
                    >
                      Tahun Ini
                    </button>
                  </div>
                )}

                {reportType !== 'balance-sheet' && reportType !== 'receivables' && reportType !== 'fixed-assets' && (
                  <>
                    <span className="text-slate-500">Dari:</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
                    />
                  </>
                )}
                {reportType !== 'receivables' && reportType !== 'fixed-assets' && (
                  <>
                    <span className="text-slate-500">{reportType === 'balance-sheet' ? 'Per Tanggal:' : 'Sampai:'}</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
                    />
                    {endDate &&
                      (lockedPeriodSet.has(endDate.slice(0, 7)) ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-medium">
                          <Lock className="w-3 h-3" />
                          Periode Terkunci (Tutup Buku)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-medium">
                          <Unlock className="w-3 h-3" />
                          Periode Terbuka
                        </span>
                      ))}
                  </>
                )}

                {reportType === 'general-ledger' && (
                  <select
                    value={selectedGlCoaId}
                    onChange={(e) => setSelectedGlCoaId(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                  >
                    {coaList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                )}

                {reportType === 'receivables' && (
                  <select
                    value={arGroupFilter}
                    onChange={(e) => setArGroupFilter(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">Semua Kelompok Pelanggan</option>
                    {customerGroups.map((g) => (
                      <option key={g.id} value={String(g.id)}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}

                {reportType === 'tripay-billing' && (
                  <>
                    <select
                      value={tripayMethodFilter}
                      onChange={(e) => setTripayMethodFilter(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
                    >
                      <option value="ALL">Semua Metode Tripay</option>
                      {(reportData?.availableMethods || []).map((m: any) => (
                        <option key={m.code} value={m.code}>
                          {m.name} ({m.code})
                        </option>
                      ))}
                    </select>
                    <select
                      value={tripayStatusFilter}
                      onChange={(e) => setTripayStatusFilter(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="PAID">PAID</option>
                      <option value="UNPAID">UNPAID</option>
                      <option value="EXPIRED">EXPIRED</option>
                    </select>
                  </>
                )}

                {['income-statement', 'balance-sheet', 'trial-balance'].includes(reportType) && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 ml-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideZeroAccounts}
                      onChange={(e) => setHideZeroAccounts(e.target.checked)}
                    />
                    Sembunyikan akun Rp0
                  </label>
                )}

                {reportType === 'general-ledger' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 ml-1 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={hideReversedGl}
                      onChange={(e) => setHideReversedGl(e.target.checked)}
                    />
                    Sembunyikan jurnal dikoreksi/dibalik
                  </label>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadReport}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  title="Muat ulang data laporan terbaru"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Muat Ulang
                </button>
                <button
                  onClick={() => exportToExcel(getExportRowsForCurrentReport(), `laporan-${reportType}.xlsx`, reportType)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Excel
                </button>
                <button
                  onClick={() => exportToCsv(getExportRowsForCurrentReport(), `laporan-${reportType}.csv`)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  onClick={exportReportPdfPrint}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak / PDF
                </button>
              </div>
            </div>
          </div>

          {/* REPORT CANVAS */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-sky-900 text-white px-5 py-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-sky-200 font-medium">
                  Sistem Akuntansi Double-Entry ISP
                </div>
                <h3 className="text-lg font-semibold text-white mt-0.5">{REPORT_TITLES[reportType]}</h3>
              </div>
              <div className="text-xs text-sky-100 sm:text-right tabular-nums bg-white/10 px-3 py-1.5 rounded-lg border border-white/15">
                {reportType === 'balance-sheet'
                  ? `Per Tanggal: ${formatDateID(endDate)}`
                  : reportType === 'receivables' || reportType === 'fixed-assets'
                  ? `Posisi Real-Time: ${formatDateID(getJakartaTodayYmd())}`
                  : `Periode: ${formatDateID(startDate)} — ${formatDateID(endDate)}`}
              </div>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
            {reportData && reportType === 'income-statement' && (
              <div className="space-y-6 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-emerald-800 font-medium">Total Pendapatan</div>
                    <div className="text-base font-mono font-bold text-emerald-900 mt-1 tabular-nums">
                      {formatRp(reportData.totalRevenue)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-rose-800 font-medium">Total Beban &amp; Biaya</div>
                    <div className="text-base font-mono font-bold text-rose-900 mt-1 tabular-nums">
                      {formatRp(reportData.totalExpense)}
                    </div>
                  </div>
                  <div
                    className={`p-3.5 rounded-xl border ${
                      reportData.netProfit >= 0
                        ? 'bg-sky-50 border-sky-200 text-sky-950'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="font-medium">Laba / (Rugi) Bersih</div>
                    <div
                      className={`text-base font-mono font-bold mt-1 tabular-nums ${
                        reportData.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatRp(reportData.netProfit)}
                    </div>
                  </div>
                </div>

                <div className="border border-emerald-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-emerald-700 text-white font-semibold tracking-wide flex justify-between items-center">
                    <span>PENDAPATAN</span>
                    <span className="font-mono text-[11px] text-emerald-100">Kredit (+)</span>
                  </div>
                  <div className="divide-y divide-emerald-100">
                    {(reportData.revenues || [])
                      .filter((r: any) => !hideZeroAccounts || Math.abs(r.amount) > 0.01)
                      .map((r: any) => (
                        <div
                          key={r.code}
                          className="px-4 py-2.5 flex justify-between items-center odd:bg-white even:bg-emerald-50/55 hover:bg-emerald-100/50 transition-colors"
                        >
                          <span>
                            <span className="font-mono font-semibold text-emerald-800 mr-2.5">{r.code}</span>
                            <span className="text-slate-800">{r.name}</span>
                          </span>
                          <span className="font-mono font-medium text-emerald-900 tabular-nums">{formatRp(r.amount)}</span>
                        </div>
                      ))}
                  </div>
                  <div className="px-4 py-2.5 bg-emerald-100/90 border-t-2 border-emerald-300 flex justify-between font-semibold text-emerald-950">
                    <span>Total Pendapatan</span>
                    <span className="font-mono tabular-nums">{formatRp(reportData.totalRevenue)}</span>
                  </div>
                </div>

                <div className="border border-rose-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-rose-700 text-white font-semibold tracking-wide flex justify-between items-center">
                    <span>BEBAN &amp; BIAYA</span>
                    <span className="font-mono text-[11px] text-rose-100">Debit (-)</span>
                  </div>
                  <div className="divide-y divide-rose-100">
                    {(reportData.expenses || [])
                      .filter((e: any) => !hideZeroAccounts || Math.abs(e.amount) > 0.01)
                      .map((e: any) => (
                        <div
                          key={e.code}
                          className="px-4 py-2.5 flex justify-between items-center odd:bg-white even:bg-rose-50/55 hover:bg-rose-100/50 transition-colors"
                        >
                          <span>
                            <span className="font-mono font-semibold text-rose-800 mr-2.5">{e.code}</span>
                            <span className="text-slate-800">{e.name}</span>
                          </span>
                          <span className="font-mono font-medium text-rose-900 tabular-nums">{formatRp(e.amount)}</span>
                        </div>
                      ))}
                  </div>
                  <div className="px-4 py-2.5 bg-rose-100/90 border-t-2 border-rose-300 flex justify-between font-semibold text-rose-950">
                    <span>Total Beban</span>
                    <span className="font-mono tabular-nums">{formatRp(reportData.totalExpense)}</span>
                  </div>
                </div>

                <div
                  className={`p-4 rounded-xl border-2 flex flex-wrap justify-between items-center gap-3 text-sm font-semibold ${
                    reportData.netProfit >= 0
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : 'bg-rose-50 border-rose-300 text-rose-950'
                  }`}
                >
                  <div>
                    <span>LABA / (RUGI) BERSIH PERIODE</span>
                    {reportData.totalRevenue > 0 && (
                      <span className="ml-2 text-xs font-normal text-slate-600">
                        (Margin: {((reportData.netProfit / reportData.totalRevenue) * 100).toFixed(1)}%)
                      </span>
                    )}
                  </div>
                  <span className={`font-mono text-base tabular-nums ${reportData.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatRp(reportData.netProfit)}
                  </span>
                </div>
              </div>
            )}

            {reportData && reportType === 'balance-sheet' && (
              <div className="space-y-6 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="border border-sky-200 rounded-xl overflow-hidden flex flex-col">
                    <div className="px-4 py-2.5 bg-sky-700 text-white font-semibold tracking-wide">
                      ASET LANCAR &amp; ASET TETAP
                    </div>
                    <div className="flex-1">
                      <div className="px-4 py-1.5 bg-sky-100/70 text-[11px] font-semibold text-sky-900 uppercase tracking-wider">
                        Aset Lancar
                      </div>
                      <div className="divide-y divide-sky-100">
                        {(reportData.currentAssets || [])
                          .filter((a: any) => !hideZeroAccounts || Math.abs(a.amount) > 0.01)
                          .map((a: any) => (
                            <div
                              key={a.code}
                              className="px-4 py-2 flex justify-between odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/50"
                            >
                              <span>
                                <span className="font-mono font-semibold text-sky-800 mr-2">{a.code}</span>
                                <span className="text-slate-800">{a.name}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900">{formatRp(a.amount)}</span>
                            </div>
                          ))}
                      </div>
                      <div className="px-4 py-1.5 bg-sky-100/70 text-[11px] font-semibold text-sky-900 uppercase tracking-wider border-t border-sky-200">
                        Aset Tetap
                      </div>
                      <div className="divide-y divide-sky-100">
                        {(reportData.fixedAssets || [])
                          .filter((a: any) => !hideZeroAccounts || Math.abs(a.amount) > 0.01)
                          .map((a: any) => (
                            <div
                              key={a.code}
                              className="px-4 py-2 flex justify-between odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/50"
                            >
                              <span>
                                <span className="font-mono font-semibold text-sky-800 mr-2">{a.code}</span>
                                <span className="text-slate-800">{a.name}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900">{formatRp(a.amount)}</span>
                            </div>
                          ))}
                      </div>
                    </div>
                    <div className="px-4 py-2.5 bg-sky-100 border-t-2 border-sky-300 flex justify-between font-semibold text-sm text-sky-950">
                      <span>TOTAL ASET</span>
                      <span className="font-mono tabular-nums">{formatRp(reportData.totalAssets)}</span>
                    </div>
                  </div>

                  <div className="border border-indigo-200 rounded-xl overflow-hidden flex flex-col">
                    <div className="px-4 py-2.5 bg-indigo-700 text-white font-semibold tracking-wide">
                      KEWAJIBAN &amp; EKUITAS
                    </div>
                    <div className="flex-1">
                      <div className="px-4 py-1.5 bg-amber-100/80 text-[11px] font-semibold text-amber-950 uppercase tracking-wider">
                        Kewajiban
                      </div>
                      <div className="divide-y divide-amber-100">
                        {(reportData.liabilities || [])
                          .filter((l: any) => !hideZeroAccounts || Math.abs(l.amount) > 0.01)
                          .map((l: any) => (
                            <div
                              key={l.code}
                              className="px-4 py-2 flex justify-between odd:bg-white even:bg-amber-50/55 hover:bg-amber-100/50"
                            >
                              <span>
                                <span className="font-mono font-semibold text-amber-800 mr-2">{l.code}</span>
                                <span className="text-slate-800">{l.name}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900">{formatRp(l.amount)}</span>
                            </div>
                          ))}
                      </div>
                      <div className="px-4 py-1.5 bg-indigo-100/80 text-[11px] font-semibold text-indigo-950 uppercase tracking-wider border-t border-indigo-200">
                        Ekuitas &amp; Saldo Laba
                      </div>
                      <div className="divide-y divide-indigo-100">
                        {(reportData.equity || [])
                          .filter((e: any) => !hideZeroAccounts || Math.abs(e.amount) > 0.01)
                          .map((e: any) => (
                            <div
                              key={e.code}
                              className="px-4 py-2 flex justify-between odd:bg-white even:bg-indigo-50/55 hover:bg-indigo-100/50"
                            >
                              <span>
                                <span className="font-mono font-semibold text-indigo-800 mr-2">{e.code}</span>
                                <span className="text-slate-800">{e.name}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900">{formatRp(e.amount)}</span>
                            </div>
                          ))}
                      </div>
                    </div>
                    <div className="px-4 py-2.5 bg-indigo-100 border-t-2 border-indigo-300 flex justify-between font-semibold text-sm text-indigo-950">
                      <span>TOTAL KEWAJIBAN &amp; EKUITAS</span>
                      <span className="font-mono tabular-nums">{formatRp(reportData.totalLiabilitiesAndEquity)}</span>
                    </div>
                  </div>
                </div>
                <div
                  className={`p-3 rounded-lg border text-xs font-medium ${
                    reportData.isBalanced ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  Validasi Neraca: {reportData.isBalanced ? 'SEIMBANG (Aset == Kewajiban + Ekuitas)' : 'TIDAK SEIMBANG'}
                </div>
              </div>
            )}

            {reportData && reportType === 'cash-flow' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg">
                    <div className="text-sky-800 font-medium">Saldo Kas Awal</div>
                    <div className="font-mono font-semibold text-sky-950 mt-1 tabular-nums">{formatRp(reportData.openingCash)}</div>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-emerald-800 font-medium">Arus Operasi</div>
                    <div className="font-mono font-semibold text-emerald-950 mt-1 tabular-nums">{formatRp(reportData.netOperating)}</div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <div className="text-amber-800 font-medium">Arus Investasi</div>
                    <div className="font-mono font-semibold text-amber-950 mt-1 tabular-nums">{formatRp(reportData.netInvesting)}</div>
                  </div>
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <div className="text-indigo-800 font-medium">Arus Pendanaan</div>
                    <div className="font-mono font-semibold text-indigo-950 mt-1 tabular-nums">{formatRp(reportData.netFinancing)}</div>
                  </div>
                  <div className="p-3 bg-slate-900 text-white rounded-lg">
                    <div className="text-sky-200">Saldo Kas Akhir</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">{formatRp(reportData.endingCash)}</div>
                  </div>
                </div>
                <div className="overflow-x-auto border border-sky-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-sky-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Tanggal</th>
                        <th className="py-2.5 px-3 font-medium">No. Jurnal</th>
                        <th className="py-2.5 px-3 font-medium">Aktivitas</th>
                        <th className="py-2.5 px-3 font-medium">Akun Kas/Bank</th>
                        <th className="py-2.5 px-3 font-medium">Keterangan</th>
                        <th className="py-2.5 px-3 font-medium text-right">Arus Kas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {paginateList(reportData.items || []).map((i: any, idx: number) => (
                        <tr key={idx} className="odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/60">
                          <td className="py-2 px-3 tabular-nums whitespace-nowrap">{formatDateID(i.journal_date)}</td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap text-sky-900">{i.journal_number}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{i.activity}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{i.coa_name}</td>
                          <td className="py-2 px-3">{i.description}</td>
                          <td className={`py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${i.net_cash >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {formatRp(i.net_cash)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.items || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportData && reportType === 'trial-balance' && (
              <div className="space-y-4 overflow-x-auto border border-indigo-200 rounded-xl">
                <table data-no-zebra="1" className="w-full text-xs">
                  <thead>
                    <tr className="bg-indigo-700 text-white text-left">
                      <th className="py-2.5 px-3 font-medium">Kode</th>
                      <th className="py-2.5 px-3 font-medium">Nama Akun</th>
                      <th className="py-2.5 px-3 font-medium text-right">Mutasi Debit</th>
                      <th className="py-2.5 px-3 font-medium text-right">Mutasi Kredit</th>
                      <th className="py-2.5 px-3 font-medium text-right">Saldo Akhir Debit</th>
                      <th className="py-2.5 px-3 font-medium text-right">Saldo Akhir Kredit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-indigo-100">
                    {(reportData.rows || [])
                      .filter(
                        (r: any) =>
                          !hideZeroAccounts ||
                          Math.abs(r.period_debit) > 0.01 ||
                          Math.abs(r.period_credit) > 0.01 ||
                          Math.abs(r.ending_debit) > 0.01 ||
                          Math.abs(r.ending_credit) > 0.01,
                      )
                      .map((r: any) => (
                        <tr key={r.coa_id} className="odd:bg-white even:bg-indigo-50/55 hover:bg-indigo-100/50">
                          <td className="py-2 px-3 font-mono font-semibold text-indigo-900">{r.code}</td>
                          <td className="py-2 px-3 text-slate-800">{r.name}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(r.period_debit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(r.period_credit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-800">{formatRp(r.ending_debit)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-sky-800">{formatRp(r.ending_credit)}</td>
                        </tr>
                      ))}
                    <tr className="bg-indigo-100 border-t-2 border-indigo-300 font-semibold text-indigo-950">
                      <td colSpan={4} className="py-2.5 px-3">
                        TOTAL NERACA SALDO
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRp(reportData.totalDebit)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRp(reportData.totalCredit)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportData && reportType === 'general-ledger' && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap justify-between gap-2 p-3.5 bg-indigo-50 rounded-xl border border-indigo-200 text-indigo-950">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      Akun: <strong>{reportData.account?.code} — {reportData.account?.name}</strong>
                    </span>
                    {Number(reportData.hiddenReversedCount || 0) > 0 && (
                      <span className="text-[11px] text-indigo-700 bg-white/80 border border-indigo-200 px-2 py-0.5 rounded">
                        {reportData.hiddenReversedCount} baris jurnal dikoreksi/pembalik disembunyikan
                      </span>
                    )}
                  </div>
                  <span className="font-mono">
                    Saldo Awal: <strong>{formatRp(reportData.openingBalance)}</strong> · Saldo Akhir:{' '}
                    <strong className="text-emerald-800">{formatRp(reportData.endingBalance)}</strong>
                  </span>
                </div>
                <div className="overflow-x-auto border border-indigo-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-indigo-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Tanggal</th>
                        <th className="py-2.5 px-3 font-medium">No. Jurnal</th>
                        <th className="py-2.5 px-3 font-medium">Keterangan</th>
                        <th className="py-2.5 px-3 font-medium text-right">Debit</th>
                        <th className="py-2.5 px-3 font-medium text-right">Kredit</th>
                        <th className="py-2.5 px-3 font-medium text-right">Saldo Berjalan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-indigo-100">
                      {paginateList(reportData.entries || []).map((e: any, idx: number) => {
                        const isReversed = e.status === 'REVERSED';
                        const isReversal = e.reference_type === 'REVERSAL';
                        return (
                          <tr
                            key={idx}
                            className={
                              isReversed
                                ? 'bg-slate-50 text-slate-400'
                                : isReversal
                                ? 'bg-amber-50/45 hover:bg-amber-50'
                                : 'odd:bg-white even:bg-indigo-50/55 hover:bg-indigo-100/50'
                            }
                          >
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap">{formatDateID(e.journal_date)}</td>
                            <td className="py-2 px-3 font-mono whitespace-nowrap text-indigo-900">
                              <span className={isReversed ? 'line-through text-slate-400' : ''}>{e.journal_number}</span>
                              {isReversed && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-slate-200 text-slate-700 rounded">
                                  Dikoreksi
                                </span>
                              )}
                              {isReversal && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-amber-100 text-amber-800 rounded">
                                  Pembalik
                                </span>
                              )}
                            </td>
                            <td className={`py-2 px-3 ${isReversed ? 'line-through' : ''}`}>
                              {e.line_description || e.journal_description}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono tabular-nums ${
                                isReversed ? 'line-through text-slate-400' : 'text-emerald-700'
                              }`}
                            >
                              {e.debit > 0 ? formatRp(e.debit) : '-'}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono tabular-nums ${
                                isReversed ? 'line-through text-slate-400' : 'text-rose-700'
                              }`}
                            >
                              {e.credit > 0 ? formatRp(e.credit) : '-'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {formatRp(e.running_balance)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.entries || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportData && reportType === 'cash-bank' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg">
                    <div className="text-sky-800 font-medium">Total Saldo Awal</div>
                    <div className="font-mono font-semibold text-sky-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_opening)}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-emerald-800 font-medium">Total Dana Masuk</div>
                    <div className="font-mono font-semibold text-emerald-900 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_in)}
                    </div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                    <div className="text-rose-800 font-medium">Total Dana Keluar</div>
                    <div className="font-mono font-semibold text-rose-900 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_out)}
                    </div>
                  </div>
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <div className="text-indigo-800 font-medium">Mutasi Bersih</div>
                    <div className="font-mono font-semibold text-indigo-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_net_change)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-900 text-white rounded-lg">
                    <div className="text-sky-200">Total Saldo Akhir</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_ending)}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto border border-sky-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-sky-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Kode</th>
                        <th className="py-2.5 px-3 font-medium">Rekening Kas / Bank</th>
                        <th className="py-2.5 px-3 font-medium text-right">Saldo Awal</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dana Masuk (Debit)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dana Keluar (Kredit)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Mutasi Bersih</th>
                        <th className="py-2.5 px-3 font-medium text-right">Saldo Akhir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {(reportData.accounts || []).map((a: any) => (
                        <tr key={a.coa_id} className="odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/60">
                          <td className="py-2.5 px-3 font-mono font-semibold text-sky-900">{a.code}</td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">{a.name}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRp(a.opening_balance)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRp(a.cash_in)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">{formatRp(a.cash_out)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRp(a.net_change)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-sky-950 tabular-nums">
                            {formatRp(a.ending_balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportData && reportType === 'receivables' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-3 bg-slate-900 text-white rounded-lg">
                    <div className="text-amber-200">Total Piutang</div>
                    <div className="font-mono font-semibold text-sm mt-1 tabular-nums">{formatRp(reportData.summary?.totalReceivable)}</div>
                  </div>
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg text-sky-950">
                    <div>Belum Jatuh Tempo</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">{formatRp(reportData.summary?.aging?.notDue)}</div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-950">
                    <div>Terlambat 1-30 Hari</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">{formatRp(reportData.summary?.aging?.days1to30)}</div>
                  </div>
                  <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-orange-950">
                    <div>Terlambat 31-60 Hari</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">{formatRp(reportData.summary?.aging?.days31to60)}</div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-900">
                    <div>&gt; 60 Hari</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">{formatRp(reportData.summary?.aging?.over60)}</div>
                  </div>
                </div>

                {(reportData.byGroup || []).length > 0 && (
                  <div>
                    <h4 className="font-semibold text-slate-900 mb-2">Piutang per Kelompok Pelanggan</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {(reportData.byGroup || []).map((g: any) => (
                        <div key={g.group_name} className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg">
                          <div className="font-medium text-amber-950">{g.group_name}</div>
                          <div className="font-mono font-semibold text-rose-700 mt-1 tabular-nums">
                            {formatRp(g.total_remaining)}
                          </div>
                          <div className="text-amber-800/80">{g.count} tagihan</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto border border-amber-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-amber-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Invoice</th>
                        <th className="py-2.5 px-3 font-medium">Pelanggan</th>
                        <th className="py-2.5 px-3 font-medium">Kelompok</th>
                        <th className="py-2.5 px-3 font-medium">Jatuh Tempo</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium text-right">Sisa Piutang</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {paginateList(reportData.rows || []).map((r: any) => (
                        <tr key={r.id} className="odd:bg-white even:bg-amber-50/55 hover:bg-amber-100/50">
                          <td className="py-2 px-3 font-mono text-amber-950">{r.invoice_number}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.customer_name_snapshot}</td>
                          <td className="py-2 px-3">{r.group_name || '-'}</td>
                          <td className="py-2 px-3 tabular-nums">
                            {formatDateID(r.due_date)} ({r.overdue_days}h)
                          </td>
                          <td className="py-2 px-3">{r.status}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-rose-700 tabular-nums">
                            {formatRp(r.remaining_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.rows || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportData && reportType === 'receipts' && (
              <div className="space-y-5 text-xs">
                <div>
                  <h4 className="font-semibold text-slate-900 mb-2">Penerimaan per Kelompok Pelanggan</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {(reportData.byGroup || []).map((g: any) => (
                      <div key={g.group_name} className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-lg">
                        <div className="font-medium text-emerald-950">{g.group_name}</div>
                        <div className="font-mono font-semibold text-emerald-700 mt-1 tabular-nums">{formatRp(g.net_amount)}</div>
                        <div className="text-emerald-800/80">{g.count} transaksi</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto border border-emerald-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-emerald-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Tanggal</th>
                        <th className="py-2.5 px-3 font-medium">Kanal / Ref</th>
                        <th className="py-2.5 px-3 font-medium">Pelanggan</th>
                        <th className="py-2.5 px-3 font-medium">Kelompok</th>
                        <th className="py-2.5 px-3 font-medium">Metode</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dana Bersih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-100">
                      {paginateList(reportData.rows || []).map((r: any, idx: number) => (
                        <tr key={idx} className="odd:bg-white even:bg-emerald-50/55 hover:bg-emerald-100/50">
                          <td className="py-2 px-3 tabular-nums">{formatDateID(r.receipt_date)}</td>
                          <td className="py-2 px-3 font-mono text-emerald-900">
                            {r.channel} · {r.ref_code}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.customer_name}</td>
                          <td className="py-2 px-3">{r.group_name}</td>
                          <td className="py-2 px-3">{r.payment_method}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRp(r.net_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.rows || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportData && reportType === 'expenses' && (
              <div className="space-y-6 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-rose-800 text-white rounded-lg">
                    <div className="text-rose-100">Total Biaya &amp; Belanja</div>
                    <div className="font-mono font-semibold text-sm mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_amount)}
                    </div>
                    <div className="text-rose-200 text-[11px]">{reportData.summary?.tx_count || 0} transaksi</div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-950">
                    <div className="text-rose-700">Biaya Operasional</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">
                      {formatRp(reportData.summary?.operational_total)}
                    </div>
                  </div>
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg text-sky-950">
                    <div className="text-sky-700">Pembelian Aset Tetap</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">
                      {formatRp(reportData.summary?.asset_total)}
                    </div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
                    <div>Hutang Vendor Belum Bayar</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">
                      {formatRp(reportData.summary?.unpaid_total)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div className="border border-rose-200 rounded-xl overflow-hidden">
                    <div className="px-3 py-2 bg-rose-700 text-white font-semibold">Biaya per Kategori</div>
                    <table data-no-zebra="1" className="w-full">
                      <thead>
                        <tr className="bg-rose-100/80 text-rose-950 text-left">
                          <th className="py-2 px-3">Kategori</th>
                          <th className="py-2 px-2 text-right">Tx</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100">
                        {(reportData.byCategory || []).map((c: any) => (
                          <tr key={c.category_name} className="odd:bg-white even:bg-rose-50/55">
                            <td className="py-2 px-3">{c.category_name}</td>
                            <td className="py-2 px-2 text-right font-mono">{c.tx_count}</td>
                            <td className="py-2 px-3 text-right font-mono font-medium text-rose-800 tabular-nums">{formatRp(c.total_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="border border-amber-200 rounded-xl overflow-hidden">
                    <div className="px-3 py-2 bg-amber-700 text-white font-semibold">Per Rekening Sumber / Utang</div>
                    <table data-no-zebra="1" className="w-full">
                      <thead>
                        <tr className="bg-amber-100/80 text-amber-950 text-left">
                          <th className="py-2 px-3">Rekening</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {(reportData.byAccount || []).map((a: any) => (
                          <tr key={a.code} className="odd:bg-white even:bg-amber-50/55">
                            <td className="py-2 px-3">
                              {a.code} — {a.account_name}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-medium tabular-nums">{formatRp(a.total_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="border border-indigo-200 rounded-xl overflow-hidden">
                    <div className="px-3 py-2 bg-indigo-700 text-white font-semibold">Perbandingan Bulanan</div>
                    <table data-no-zebra="1" className="w-full">
                      <thead>
                        <tr className="bg-indigo-100/80 text-indigo-950 text-left">
                          <th className="py-2 px-3">Bulan</th>
                          <th className="py-2 px-2 text-right">Tx</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-indigo-100">
                        {(reportData.monthlyComparison || []).map((m: any) => (
                          <tr key={m.month} className="odd:bg-white even:bg-indigo-50/55">
                            <td className="py-2 px-3">{formatBillingPeriodID(m.month)}</td>
                            <td className="py-2 px-2 text-right font-mono">{m.tx_count}</td>
                            <td className="py-2 px-3 text-right font-mono font-medium tabular-nums">{formatRp(m.total_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold text-slate-900 mb-2">Rincian Transaksi Pengeluaran</h4>
                  <div className="overflow-x-auto border border-rose-200 rounded-xl">
                    <table data-no-zebra="1" className="w-full text-xs">
                      <thead>
                        <tr className="bg-rose-700 text-white text-left">
                          <th className="py-2.5 px-3 font-medium">Tanggal</th>
                          <th className="py-2.5 px-3 font-medium">No. Bukti</th>
                          <th className="py-2.5 px-3 font-medium">Kategori</th>
                          <th className="py-2.5 px-3 font-medium">Deskripsi &amp; Vendor</th>
                          <th className="py-2.5 px-3 font-medium">Sumber / Utang</th>
                          <th className="py-2.5 px-3 font-medium">Status</th>
                          <th className="py-2.5 px-3 font-medium text-right">Nominal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100">
                        {paginateList(reportData.rows || []).map((r: any) => (
                          <tr key={r.id} className="odd:bg-white even:bg-rose-50/55 hover:bg-rose-100/50">
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap">{formatDateID(r.transaction_date)}</td>
                            <td className="py-2 px-3 font-mono whitespace-nowrap text-rose-900">{r.expense_number}</td>
                            <td className="py-2 px-3">{r.category_name}</td>
                            <td className="py-2 px-3">
                              {r.description}
                              {r.vendor_name ? <span className="text-slate-500"> · {r.vendor_name}</span> : ''}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {r.source_coa_code} — {r.source_coa_name}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span className={r.payment_status === 'BELUM_DIBAYAR' ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                                {r.payment_status === 'BELUM_DIBAYAR' ? 'HUTANG' : 'LUNAS'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-rose-800 tabular-nums">{formatRp(r.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    total={(reportData.rows || []).length}
                    page={reportPage}
                    pageSize={reportPageSize}
                    onPageChange={setReportPage}
                    onPageSizeChange={setReportPageSize}
                  />
                </div>
              </div>
            )}

            {reportData && reportType === 'fixed-assets' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg">
                    <div className="text-sky-800 font-medium">Total Harga Perolehan</div>
                    <div className="font-mono font-semibold text-sky-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_acquisition_cost)}
                    </div>
                    <div className="text-[11px] text-sky-700">{reportData.summary?.active_count || 0} aset aktif</div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <div className="text-amber-800 font-medium">Total Susut / Bulan</div>
                    <div className="font-mono font-semibold text-amber-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_monthly_depreciation)}
                    </div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                    <div className="text-rose-800 font-medium">Total Akum. Penyusutan</div>
                    <div className="font-mono font-semibold text-rose-800 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_accumulated_depreciation)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-900 text-white rounded-lg">
                    <div className="text-sky-200">Total Nilai Buku Bersih</div>
                    <div className="font-mono font-semibold mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_net_book_value)}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto border border-sky-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-sky-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Kode</th>
                        <th className="py-2.5 px-3 font-medium">Nama Aset &amp; Akun COA</th>
                        <th className="py-2.5 px-3 font-medium">Tgl Perolehan</th>
                        <th className="py-2.5 px-3 font-medium text-right">Harga Perolehan</th>
                        <th className="py-2.5 px-3 font-medium text-right">Susut/Bln</th>
                        <th className="py-2.5 px-3 font-medium text-right">Akum. Susut</th>
                        <th className="py-2.5 px-3 font-medium text-right">Nilai Buku</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {paginateList(reportData.rows || []).map((fa: any) => (
                        <tr key={fa.id} className="odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/50">
                          <td className="py-2 px-3 font-mono text-sky-900">{fa.asset_code}</td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-slate-900">{fa.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {fa.asset_coa_code} — {fa.asset_coa_name}
                            </div>
                          </td>
                          <td className="py-2 px-3 tabular-nums">{formatDateID(fa.acquisition_date)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(fa.acquisition_cost)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(fa.monthly_depreciation)}</td>
                          <td className="py-2 px-3 text-right font-mono text-rose-700 tabular-nums">
                            {formatRp(fa.accumulated_depreciation)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-800 tabular-nums">
                            {formatRp(fa.status === 'DIHAPUSBUKUKAN' ? 0 : fa.net_book_value)}
                          </td>
                          <td className="py-2 px-3">{fa.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.rows || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportData && reportType === 'tripay-billing' && (
              <div className="space-y-5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-lg">
                    <div className="text-sky-800 font-medium">Total Dana Masuk (PAID)</div>
                    <div className="font-mono font-semibold text-base text-sky-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_dana_masuk)}
                    </div>
                    <div className="text-sky-700 mt-0.5 tabular-nums">
                      {reportData.summary?.transaksi_paid || 0} transaksi lunas
                    </div>
                  </div>
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg">
                    <div className="text-rose-800 font-medium">Total Biaya Merchant</div>
                    <div className="font-mono font-semibold text-base text-rose-800 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_biaya_merchant)}
                    </div>
                    <div className="text-rose-700 mt-0.5 tabular-nums">
                      Biaya pelanggan: {formatRp(reportData.summary?.total_biaya_pelanggan)}
                    </div>
                  </div>
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-emerald-800 font-medium">Diterima di Rekening Tripay</div>
                    <div className="font-mono font-semibold text-base text-emerald-800 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.total_diterima_tripay)}
                    </div>
                    <div className="text-emerald-700 mt-0.5">Dana bersih setelah biaya merchant</div>
                  </div>
                  <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <div className="text-indigo-800 font-medium">Saldo Clearing Tripay (1105)</div>
                    <div className="font-mono font-semibold text-base text-indigo-950 mt-1 tabular-nums">
                      {formatRp(reportData.summary?.saldo_clearing_tripay)}
                    </div>
                    <div className="text-indigo-700 mt-0.5">Saldo belum dicairkan ke bank</div>
                  </div>
                </div>
                <div className="overflow-x-auto border border-sky-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-sky-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Waktu</th>
                        <th className="py-2.5 px-3 font-medium">Reference / Merchant Ref</th>
                        <th className="py-2.5 px-3 font-medium">Invoice &amp; Bulan</th>
                        <th className="py-2.5 px-3 font-medium">Pelanggan</th>
                        <th className="py-2.5 px-3 font-medium">Metode</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dana Masuk</th>
                        <th className="py-2.5 px-3 font-medium text-right">Biaya Merchant</th>
                        <th className="py-2.5 px-3 font-medium text-right">Diterima Rek. Tripay</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {(reportData.rows || []).length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400">
                            Tidak ada transaksi Tripay pada periode / filter yang dipilih.
                          </td>
                        </tr>
                      ) : (
                        paginateList(reportData.rows || []).map((r: any) => (
                          <tr key={r.id} className="odd:bg-white even:bg-sky-50/55 hover:bg-sky-100/50">
                            <td className="py-2 px-3 tabular-nums text-slate-600">{formatDateTimeID(r.tx_time)}</td>
                            <td className="py-2 px-3 font-mono text-sky-900">{r.reference}</td>
                            <td className="py-2 px-3">
                              <span className="font-mono">{r.matched_invoice_number || '-'}</span>
                              {r.billing_period && (
                                <span className="text-slate-500 ml-1">({formatBillingPeriodID(r.billing_period)})</span>
                              )}
                            </td>
                            <td className="py-2 px-3">{r.customer_name || '-'}</td>
                            <td className="py-2 px-3 font-medium text-sky-700">{r.payment_name}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(r.dana_masuk)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">{formatRp(r.fee_merchant)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                              {formatRp(r.diterima_rekening_tripay)}
                            </td>
                            <td className="py-2 px-3 font-medium">{r.status}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  total={(reportData.rows || []).length}
                  page={reportPage}
                  pageSize={reportPageSize}
                  onPageChange={setReportPage}
                  onPageSizeChange={setReportPageSize}
                />
              </div>
            )}

            {reportType === 'payment-methods' && reportData && (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                  Dana Bersih Diterima = Total Dibayar Pelanggan - Biaya Merchant
                </p>
                <div className="overflow-x-auto border border-emerald-200 rounded-xl">
                  <table data-no-zebra="1" className="w-full text-xs">
                    <thead>
                      <tr className="bg-emerald-700 text-white text-left">
                        <th className="py-2.5 px-3 font-medium">Metode Pembayaran</th>
                        <th className="py-2.5 px-3 font-medium">Kanal</th>
                        <th className="py-2.5 px-3 font-medium text-right">Jml Tx</th>
                        <th className="py-2.5 px-3 font-medium text-right">Tagihan ISP</th>
                        <th className="py-2.5 px-3 font-medium text-right">Biaya Pelanggan</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total Dibayar</th>
                        <th className="py-2.5 px-3 font-medium text-right">Biaya Merchant</th>
                        <th className="py-2.5 px-3 font-medium text-right">Rata-rata Biaya</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dana Bersih Diterima</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-100">
                      {(reportData.methods || []).length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400">
                            Belum ada transaksi terverifikasi per metode pembayaran pada periode ini.
                          </td>
                        </tr>
                      ) : (
                        (reportData.methods || []).map((m: any) => (
                          <tr key={`${m.channel_type}-${m.code}`} className="odd:bg-white even:bg-emerald-50/55 hover:bg-emerald-100/50">
                            <td className="py-2 px-3 font-medium text-slate-900">{m.name}</td>
                            <td className="py-2 px-3 text-slate-600">{m.channel_type}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{m.tx_count}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(m.total_bill_isp)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                              {formatRp(m.total_fee_customer)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(m.total_paid_customer)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">
                              {formatRp(m.total_fee_merchant)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatRp(m.avg_fee_merchant)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                              {formatRp(m.total_net_received)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL COA */}
      {showCoaModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">{editingCoa ? 'Ubah Akun COA' : 'Tambah Akun COA'}</h3>
            <form onSubmit={handleSaveCoa} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kode Akun</label>
                  <input
                    type="text"
                    required
                    value={coaForm.code}
                    onChange={(e) => setCoaForm({ ...coaForm, code: e.target.value })}
                    placeholder="1106"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                  <select
                    value={coaForm.category}
                    onChange={(e) => {
                      const cat = e.target.value;
                      setCoaForm({
                        ...coaForm,
                        category: cat,
                        normal_balance: cat === 'ASET' || cat === 'BEBAN' ? 'DEBIT' : 'KREDIT',
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ASET">ASET</option>
                    <option value="KEWAJIBAN">KEWAJIBAN</option>
                    <option value="EKUITAS">EKUITAS</option>
                    <option value="PENDAPATAN">PENDAPATAN</option>
                    <option value="BEBAN">BEBAN</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Akun</label>
                <input
                  type="text"
                  required
                  value={coaForm.name}
                  onChange={(e) => setCoaForm({ ...coaForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sub Kelompok</label>
                  <input
                    type="text"
                    value={coaForm.sub_category}
                    onChange={(e) => setCoaForm({ ...coaForm, sub_category: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Saldo Awal (Rp)</label>
                  <input
                    type="number"
                    value={coaForm.opening_balance}
                    onChange={(e) => setCoaForm({ ...coaForm, opening_balance: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowCoaModal(false)} className="px-4 py-2 text-xs border border-slate-200 rounded-lg">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Simpan Akun
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL JURNAL MANUAL */}
      {showJrnModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <h3 className="text-base font-semibold text-slate-900">
              {editingJournal
                ? `Edit Jurnal Manual · ${editingJournal.journal_number}`
                : 'Buat Jurnal Manual (Double-Entry)'}
            </h3>
            {editingJournal && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                Menyimpan perubahan akan membuat jurnal pembalik otomatis untuk {editingJournal.journal_number}, lalu memposting jurnal pengganti yang seimbang.
              </div>
            )}
            <form onSubmit={handleCreateManualJournal} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={jrnForm.journal_date}
                    onChange={(e) => setJrnForm({ ...jrnForm, journal_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Referensi</label>
                  <input
                    type="text"
                    value={jrnForm.reference_code}
                    onChange={(e) => setJrnForm({ ...jrnForm, reference_code: e.target.value })}
                    placeholder="ADJ-001"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan Umum</label>
                  <input
                    type="text"
                    required
                    value={jrnForm.description}
                    onChange={(e) => setJrnForm({ ...jrnForm, description: e.target.value })}
                    placeholder="Setoran modal awal / penyesuaian"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2">
                {jrnForm.lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 sm:p-0 bg-slate-50 sm:bg-transparent border border-slate-200 sm:border-0 rounded-lg sm:rounded-none"
                  >
                    <select
                      required
                      value={line.coa_id}
                      onChange={(e) => {
                        const next = [...jrnForm.lines];
                        next[idx].coa_id = e.target.value;
                        setJrnForm({ ...jrnForm, lines: next });
                      }}
                      className="sm:col-span-4 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Pilih Akun...</option>
                      {coaList
                        .filter((c) => c.is_active)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Catatan baris (opsional)"
                      value={line.description}
                      onChange={(e) => {
                        const next = [...jrnForm.lines];
                        next[idx].description = e.target.value;
                        setJrnForm({ ...jrnForm, lines: next });
                      }}
                      className="sm:col-span-3 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Debit"
                      value={line.debit}
                      onChange={(e) => {
                        const next = [...jrnForm.lines];
                        next[idx].debit = e.target.value;
                        if (Number(e.target.value) > 0) next[idx].credit = '';
                        setJrnForm({ ...jrnForm, lines: next });
                      }}
                      className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-right font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Kredit"
                      value={line.credit}
                      onChange={(e) => {
                        const next = [...jrnForm.lines];
                        next[idx].credit = e.target.value;
                        if (Number(e.target.value) > 0) next[idx].debit = '';
                        setJrnForm({ ...jrnForm, lines: next });
                      }}
                      className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-right font-mono"
                    />
                    {jrnForm.lines.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setJrnForm({ ...jrnForm, lines: jrnForm.lines.filter((_, i) => i !== idx) })
                        }
                        className="sm:col-span-1 text-red-600 flex justify-end sm:justify-center py-1"
                        title="Hapus baris"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setJrnForm({
                      ...jrnForm,
                      lines: [...jrnForm.lines, { coa_id: '', debit: '', credit: '', description: '' }],
                    })
                  }
                  className="text-xs text-slate-700 font-medium hover:underline"
                >
                  + Tambah Baris
                </button>
              </div>

              <div
                className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 font-mono ${
                  jrnBalanced ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <span>Total Debit: {formatRp(jrnTotalDebit)}</span>
                <span>Total Kredit: {formatRp(jrnTotalCredit)}</span>
                <span>{jrnBalanced ? 'SEIMBANG' : 'BELUM SEIMBANG'}</span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowJrnModal(false);
                    setEditingJournal(null);
                  }}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!jrnBalanced || jrnSubmitting}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-40"
                >
                  {jrnSubmitting ? 'Menyimpan...' : editingJournal ? 'Simpan Perubahan' : 'Posting Jurnal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH METODE PEMBAYARAN */}
      {showPmModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Tambah Metode Pembayaran Baru</h3>
            <form onSubmit={handleCreatePaymentMethod} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kode Unik</label>
                  <input
                    type="text"
                    required
                    value={pmForm.code}
                    onChange={(e) => setPmForm({ ...pmForm, code: e.target.value.toUpperCase() })}
                    placeholder="TRANSFER_BSI"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kanal</label>
                  <select
                    value={pmForm.channel_type}
                    onChange={(e) => setPmForm({ ...pmForm, channel_type: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="MANUAL">MANUAL (Tunai / Bank)</option>
                    <option value="TRIPAY">TRIPAY</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Metode Pembayaran</label>
                <input
                  type="text"
                  required
                  value={pmForm.name}
                  onChange={(e) => setPmForm({ ...pmForm, name: e.target.value })}
                  placeholder="Contoh: Transfer Bank BSI"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Akun Kas / Bank Default (COA)</label>
                <select
                  required
                  value={pmForm.default_coa_id}
                  onChange={(e) => setPmForm({ ...pmForm, default_coa_id: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pilih Akun Kas/Bank...</option>
                  {coaList
                    .filter((c) => c.category === 'ASET' && c.is_active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan (Opsional)</label>
                <input
                  type="text"
                  value={pmForm.description}
                  onChange={(e) => setPmForm({ ...pmForm, description: e.target.value })}
                  placeholder="No. Rekening a.n. Perwira Media"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPmModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Simpan Metode
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
