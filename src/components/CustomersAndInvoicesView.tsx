import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  FolderInput,
  FolderKanban,
  Info,
  Plus,
  Search,
  ShieldBan,
  Trash2,
  Upload,
  UserCheck,
  Users,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportToCsv,
  exportToExcel,
  formatBillingPeriodID,
  formatDateID,
  formatDateTimeID,
  formatRp,
  getJakartaTodayYmd,
  parseSpreadsheetFile,
} from '../lib/api.ts';
import PaginationBar from './PaginationBar.tsx';

interface CustomersAndInvoicesViewProps {
  initialSubTab?: 'customers' | 'groups';
  initialSearch?: string;
  initialStatusFilter?: string;
  initialBalanceFilter?: string;
  navNonce?: number;
  canManageCustomers: boolean;
  canManageInvoices: boolean;
  appearance?: AppearanceConfig;
  onNavigate?: (tab: string, context?: { search?: string; subTab?: string; statusFilter?: string }) => void;
}

const SAMPLE_CUSTOMER_IMPORT_ROWS = [
  {
    'Nama Pelanggan': 'Budi Santoso',
    'Nomor HP': '081234567890',
    Alamat: 'Jl. Merpati No. 12 RT 02',
    Wilayah: 'Kecamatan Timur',
    'Paket Internet': 'Home 20 Mbps',
    'Harga Paket': 185000,
    'Tanggal Berlangganan': '2026-12-01',
    Status: 'Aktif',
    'Kelompok (Opsional)': 'Cluster Melati',
    'Keterangan (Opsional)': 'Modem ONT milik perusahaan',
    'ID Pelanggan (Opsional)': '',
  },
  {
    'Nama Pelanggan': 'Siti Aminah',
    'Nomor HP': '085611223344',
    Alamat: 'Perum Griya Indah Blok B-5',
    Wilayah: 'Kecamatan Barat',
    'Paket Internet': 'Home 30 Mbps',
    'Harga Paket': 250000,
    'Tanggal Berlangganan': '2026-12-05',
    Status: 'Aktif',
    'Kelompok (Opsional)': 'ODP-Barat-04',
    'Keterangan (Opsional)': '',
    'ID Pelanggan (Opsional)': 'VIP-02',
  },
];

const formatOptionalCustCode = (code?: string | null) =>
  code && !String(code).startsWith('AUTO-') ? String(code) : '';

export default function CustomersAndInvoicesView({
  initialSubTab = 'customers',
  initialSearch = '',
  initialStatusFilter = 'ALL',
  initialBalanceFilter = 'ALL',
  navNonce = 0,
  canManageCustomers,
  canManageInvoices,
  appearance,
  onNavigate,
}: CustomersAndInvoicesViewProps) {
  const [subTab, setSubTab] = useState<'customers' | 'groups'>(initialSubTab);

  // Customers state
  const [allCustomersMeta, setAllCustomersMeta] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [groupPeriodFilter, setGroupPeriodFilter] = useState<string>('ALL');

  const [custSearch, setCustSearch] = useState(initialSearch);
  const [custStatus, setCustStatus] = useState(initialStatusFilter);
  const [custGroup, setCustGroup] = useState('ALL');
  const [custBalanceFilter, setCustBalanceFilter] = useState(initialBalanceFilter);
  const [custPackage, setCustPackage] = useState('ALL');
  const [custRegion, setCustRegion] = useState('ALL');
  const [custPage, setCustPage] = useState(1);
  const [custPageSize, setCustPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>([]);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkMoveGroupId, setBulkMoveGroupId] = useState('');
  const [confirmDeleteCustomerId, setConfirmDeleteCustomerId] = useState<number | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showCustModal, setShowCustModal] = useState(false);
  const [showCustImportGuide, setShowCustImportGuide] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<any>(null);
  const [custForm, setCustForm] = useState({
    customer_code: '',
    name: '',
    phone: '',
    address: '',
    region: '',
    internet_package: '',
    package_price: '',
    subscription_date: getJakartaTodayYmd(),
    status: 'Aktif',
    notes: '',
    group_id: '',
  });

  // Customer 360 Detail Modal
  const [customerDetail, setCustomerDetail] = useState<any>(null);
  const [customerDetailLoading, setCustomerDetailLoading] = useState(false);
  const [customerDetailTab, setCustomerDetailTab] = useState<'invoices' | 'payments' | 'credits'>('invoices');

  // Apply Customer Deposit Balance Modal
  const [creditTarget, setCreditTarget] = useState<any>(null);
  const [creditInvoices, setCreditInvoices] = useState<any[]>([]);
  const [creditLoading, setCreditLoading] = useState(false);
  const [creditForm, setCreditForm] = useState({ invoice_id: '', amount: '' });

  // Groups state
  const [groupForm, setGroupForm] = useState({ name: '', category_type: 'ODP', description: '' });
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [groupDetail, setGroupDetail] = useState<any>(null);
  const [groupDetailLoading, setGroupDetailLoading] = useState(false);
  const [groupInvoiceFilter, setGroupInvoiceFilter] = useState<'ALL' | 'PAID' | 'UNPAID'>('ALL');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
    if (navNonce > 0) {
      if (initialSearch !== undefined) setCustSearch(initialSearch);
      if (initialStatusFilter !== undefined) setCustStatus(initialStatusFilter || 'ALL');
      if (initialBalanceFilter !== undefined) setCustBalanceFilter(initialBalanceFilter || 'ALL');
    }
  }, [initialSubTab, initialSearch, initialStatusFilter, initialBalanceFilter, navNonce]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowCustModal(false);
      setCustomerDetail(null);
      setCreditTarget(null);
      setGroupDetail(null);
      setShowExportMenu(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadMetaSummary = async () => {
    try {
      const all = await apiFetch('/api/customers');
      setAllCustomersMeta(Array.isArray(all) ? all : []);
    } catch {
      // non-fatal
    }
  };

  const loadAll = async () => {
    try {
      const custParams = new URLSearchParams();
      if (custSearch.trim()) custParams.set('search', custSearch.trim());
      if (custStatus !== 'ALL') custParams.set('status', custStatus);
      if (custGroup !== 'ALL') custParams.set('groupId', custGroup);
      if (custPackage !== 'ALL') custParams.set('pkg', custPackage);
      if (custRegion !== 'ALL') custParams.set('region', custRegion);
      if (custBalanceFilter !== 'ALL') custParams.set('balanceFilter', custBalanceFilter);

      const grpParams = new URLSearchParams();
      if (groupPeriodFilter !== 'ALL') grpParams.set('period', groupPeriodFilter);

      const [cRes, gRes] = await Promise.all([
        apiFetch(`/api/customers?${custParams.toString()}`),
        apiFetch(`/api/customer-groups?${grpParams.toString()}`),
      ]);
      const custArr = Array.isArray(cRes) ? cRes : [];
      setCustomers(custArr);
      setGroups(Array.isArray(gRes) ? gRes : []);
      setSelectedCustomerIds((prev) => prev.filter((id) => custArr.some((c: any) => c.id === id)));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    loadMetaSummary();
  }, []);

  useEffect(() => {
    setCustPage(1);
    loadAll();
  }, [custSearch, custStatus, custGroup, custBalanceFilter, custPackage, custRegion, groupPeriodFilter]);

  const customerSummary = useMemo(() => {
    const src = allCustomersMeta;
    const unpaidCust = src.filter((c) => Number(c.total_unpaid || 0) > 0.01);
    const creditCust = src.filter((c) => Number(c.credit_balance || 0) > 0.01);
    return {
      total: src.length,
      aktif: src.filter((c) => c.status === 'Aktif').length,
      isolir: src.filter((c) => c.status === 'Isolir').length,
      berhenti: src.filter((c) => c.status === 'Berhenti').length,
      unpaidCount: unpaidCust.length,
      unpaidTotal: unpaidCust.reduce((s, c) => s + Number(c.total_unpaid || 0), 0),
      creditCount: creditCust.length,
      creditTotal: creditCust.reduce((s, c) => s + Number(c.credit_balance || 0), 0),
    };
  }, [allCustomersMeta]);

  const packageOptions = useMemo(() => {
    return Array.from(
      new Set(allCustomersMeta.map((c) => String(c.internet_package || '').trim()).filter(Boolean)),
    ).sort();
  }, [allCustomersMeta]);

  const regionOptions = useMemo(() => {
    return Array.from(
      new Set(allCustomersMeta.map((c) => String(c.region || '').trim()).filter(Boolean)),
    ).sort();
  }, [allCustomersMeta]);

  const pagedCustomers = useMemo(() => {
    const start = (custPage - 1) * custPageSize;
    return customers.slice(start, start + custPageSize);
  }, [customers, custPage, custPageSize]);

  const openCustomerDetail = async (custId: number) => {
    setCustomerDetailLoading(true);
    setCustomerDetailTab('invoices');
    try {
      const detail = await apiFetch(`/api/customers/${custId}/detail`);
      setCustomerDetail(detail);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setCustomerDetailLoading(false);
    }
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingCustomer) {
        await apiFetch(`/api/customers/${editingCustomer.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...custForm,
            package_price: Number(custForm.package_price || 0),
            group_id: custForm.group_id ? Number(custForm.group_id) : null,
          }),
        });
        setFeedback({ type: 'ok', text: `Data pelanggan ${custForm.name} berhasil diperbarui.` });
      } else {
        await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify({
            ...custForm,
            package_price: Number(custForm.package_price || 0),
            group_id: custForm.group_id ? Number(custForm.group_id) : null,
          }),
        });
        setFeedback({ type: 'ok', text: `Pelanggan ${custForm.name} berhasil ditambahkan.` });
      }
      setShowCustModal(false);
      setEditingCustomer(null);
      loadAll();
      loadMetaSummary();
      if (customerDetail?.customer?.id === editingCustomer?.id) {
        openCustomerDetail(editingCustomer.id);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleDeactivateCustomer = async (c: any) => {
    try {
      await apiFetch(`/api/customers/${c.id}/deactivate`, { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `Pelanggan ${c.name} dinonaktifkan. Histori transaksi tetap dipertahankan.`,
      });
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleImportCustomers = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = await apiFetch('/api/customers/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setFeedback({
        type: 'ok',
        text: `Import pelanggan selesai: ${res.inserted} baru, ${res.updated} diperbarui, ${res.errors.length} dilewati.`,
      });
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      e.target.value = '';
    }
  };

  const handleOpenApplyCredit = async (c: any) => {
    setCreditTarget(c);
    setCreditLoading(true);
    setCreditForm({ invoice_id: '', amount: String(c.credit_balance || '') });
    try {
      const allInv = await apiFetch(`/api/invoices?customerId=${encodeURIComponent(String(c.id))}`);
      const unpaid = (allInv || []).filter(
        (inv: any) =>
          inv.customer_id === c.id &&
          inv.status !== 'Lunas' &&
          inv.status !== 'Dibatalkan' &&
          Number(inv.remaining_amount || 0) > 0,
      );
      setCreditInvoices(unpaid);
      if (unpaid.length > 0) {
        const firstInv = unpaid[0];
        const suggested = Math.min(Number(c.credit_balance || 0), Number(firstInv.remaining_amount || 0));
        setCreditForm({ invoice_id: String(firstInv.id), amount: String(suggested) });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
      setCreditTarget(null);
    } finally {
      setCreditLoading(false);
    }
  };

  const handleSubmitApplyCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditTarget || !creditForm.invoice_id) return;
    try {
      const res = await apiFetch(`/api/customers/${creditTarget.id}/apply-credit`, {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: Number(creditForm.invoice_id),
          amount: Number(creditForm.amount || 0),
        }),
      });
      setFeedback({
        type: 'ok',
        text: `Saldo deposit ${creditTarget.name} sebesar ${formatRp(res.applied)} berhasil dialokasikan (Jurnal #${res.journalId}).`,
      });
      const updatedCustId = creditTarget.id;
      setCreditTarget(null);
      loadAll();
      loadMetaSummary();
      if (customerDetail?.customer?.id === updatedCustId) {
        openCustomerDetail(updatedCustId);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingGroupId) {
        await apiFetch(`/api/customer-groups/${editingGroupId}`, {
          method: 'PATCH',
          body: JSON.stringify(groupForm),
        });
        setFeedback({ type: 'ok', text: 'Kelompok pelanggan diperbarui.' });
      } else {
        await apiFetch('/api/customer-groups', {
          method: 'POST',
          body: JSON.stringify(groupForm),
        });
        setFeedback({ type: 'ok', text: 'Kelompok pelanggan berhasil dibuat.' });
      }
      setGroupForm({ name: '', category_type: 'ODP', description: '' });
      setEditingGroupId(null);
      loadAll();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleDeleteGroup = async (id: number) => {
    try {
      await apiFetch(`/api/customer-groups/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Kelompok dihapus. Pelanggan dipindahkan ke Tanpa Kelompok.' });
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const handleOpenGroupDetail = async (id: number) => {
    setGroupDetailLoading(true);
    setGroupInvoiceFilter('ALL');
    try {
      const qs = groupPeriodFilter !== 'ALL' ? `?period=${encodeURIComponent(groupPeriodFilter)}` : '';
      const detail = await apiFetch(`/api/customer-groups/${id}/detail${qs}`);
      setGroupDetail(detail);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setGroupDetailLoading(false);
    }
  };

  const allPagedSelected =
    pagedCustomers.length > 0 && pagedCustomers.every((c) => selectedCustomerIds.includes(c.id));

  const toggleSelectAllPaged = () => {
    if (allPagedSelected) {
      const pagedIds = new Set(pagedCustomers.map((c) => c.id));
      setSelectedCustomerIds((prev) => prev.filter((id) => !pagedIds.has(id)));
    } else {
      const merged = new Set([...selectedCustomerIds, ...pagedCustomers.map((c) => c.id)]);
      setSelectedCustomerIds(Array.from(merged));
    }
  };

  const toggleSelectCustomer = (id: number) => {
    setSelectedCustomerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleBulkStatus = async (status: 'Isolir' | 'Aktif' | 'Berhenti') => {
    if (selectedCustomerIds.length === 0) return;
    setBulkUpdating(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/customers/bulk-status', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedCustomerIds, status }),
      });
      setFeedback({
        type: 'ok',
        text: `${res.updated} pelanggan terpilih berhasil diubah statusnya menjadi "${res.status}".`,
      });
      setSelectedCustomerIds([]);
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleBulkMoveGroup = async () => {
    if (selectedCustomerIds.length === 0 || !bulkMoveGroupId) return;
    setBulkUpdating(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/customers/bulk-group', {
        method: 'POST',
        body: JSON.stringify({
          ids: selectedCustomerIds,
          group_id: bulkMoveGroupId === 'NONE' ? null : Number(bulkMoveGroupId),
        }),
      });
      setFeedback({
        type: 'ok',
        text: `${res.updated} pelanggan terpilih berhasil dipindahkan ke "${res.group_name}".`,
      });
      setSelectedCustomerIds([]);
      setBulkMoveGroupId('');
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleDeleteCustomer = async (c: any) => {
    setBulkUpdating(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/customers/${c.id}`, { method: 'DELETE' });
      setFeedback({
        type: 'ok',
        text: `Pelanggan "${c.name}" berhasil dihapus permanen.`,
      });
      setConfirmDeleteCustomerId(null);
      setSelectedCustomerIds((prev) => prev.filter((id) => id !== c.id));
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
      setConfirmDeleteCustomerId(null);
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleBulkDeleteCustomers = async () => {
    if (selectedCustomerIds.length === 0) return;
    setBulkUpdating(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        skippedCount: number;
        skipped: Array<{ id: number; name: string; reason: string }>;
      }>('/api/customers/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedCustomerIds }),
      });
      const skippedDetail =
        res.skippedCount > 0
          ? ` ${res.skippedCount} pelanggan dilewati karena memiliki histori transaksi (${res.skipped
              .slice(0, 3)
              .map((s) => `${s.name}: ${s.reason}`)
              .join('; ')}${res.skipped.length > 3 ? '; ...' : ''}).`
          : '';
      setFeedback({
        type: res.deletedCount > 0 ? 'ok' : 'err',
        text:
          res.deletedCount > 0
            ? `${res.deletedCount} pelanggan terpilih berhasil dihapus permanen.${skippedDetail}`
            : `Tidak ada pelanggan yang dapat dihapus.${skippedDetail}`,
      });
      setConfirmBulkDelete(false);
      setSelectedCustomerIds([]);
      loadAll();
      loadMetaSummary();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
      setConfirmBulkDelete(false);
    } finally {
      setBulkUpdating(false);
    }
  };

  const resetCustomerFilters = () => {
    setCustSearch('');
    setCustStatus('ALL');
    setCustGroup('ALL');
    setCustBalanceFilter('ALL');
    setCustPackage('ALL');
    setCustRegion('ALL');
  };

  const hasActiveFilter =
    custSearch.trim() !== '' ||
    custStatus !== 'ALL' ||
    custGroup !== 'ALL' ||
    custBalanceFilter !== 'ALL' ||
    custPackage !== 'ALL' ||
    custRegion !== 'ALL';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Pelanggan & Kelompok Pelanggan</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Database pelanggan ISP, riwayat 360°, tunggakan, saldo deposit, dan pengelompokan ODP/perumahan/wilayah
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            onClick={() => setSubTab('customers')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'customers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Database Pelanggan ({customerSummary.total})
          </button>
          <button
            onClick={() => setSubTab('groups')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'groups' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderKanban className="w-3.5 h-3.5" />
            Kelompok ({groups.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {feedback.text}
          </span>
          <button onClick={() => setFeedback(null)} className="font-medium underline">
            Tutup
          </button>
        </div>
      )}

      {/* SUBTAB 1: PELANGGAN */}
      {subTab === 'customers' && (
        <div className="space-y-4">
          {/* Strip Ringkasan Klik-Cepat */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <button
              type="button"
              onClick={resetCustomerFilters}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                !hasActiveFilter ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className={`text-[11px] font-medium ${!hasActiveFilter ? 'text-slate-300' : 'text-slate-500'}`}>
                Semua Pelanggan
              </div>
              <div className="text-lg font-bold tabular-nums mt-0.5">{customerSummary.total}</div>
              <div className={`text-[11px] ${!hasActiveFilter ? 'text-slate-300' : 'text-slate-400'}`}>
                {customerSummary.berhenti} berhenti
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCustBalanceFilter('ALL');
                setCustStatus((v) => (v === 'Aktif' ? 'ALL' : 'Aktif'));
              }}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                custStatus === 'Aktif'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950 hover:border-emerald-300'
              }`}
            >
              <div className={`text-[11px] font-medium ${custStatus === 'Aktif' ? 'text-emerald-100' : 'text-emerald-800'}`}>
                Status Aktif
              </div>
              <div className="text-lg font-bold tabular-nums mt-0.5">{customerSummary.aktif}</div>
              <div className={`text-[11px] ${custStatus === 'Aktif' ? 'text-emerald-100' : 'text-emerald-700'}`}>
                Klik untuk saring
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCustBalanceFilter('ALL');
                setCustStatus((v) => (v === 'Isolir' ? 'ALL' : 'Isolir'));
              }}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                custStatus === 'Isolir'
                  ? 'bg-amber-700 text-white border-amber-700'
                  : 'bg-amber-50/70 border-amber-200 text-amber-950 hover:border-amber-300'
              }`}
            >
              <div className={`text-[11px] font-medium ${custStatus === 'Isolir' ? 'text-amber-100' : 'text-amber-800'}`}>
                Status Isolir
              </div>
              <div className="text-lg font-bold tabular-nums mt-0.5">{customerSummary.isolir}</div>
              <div className={`text-[11px] ${custStatus === 'Isolir' ? 'text-amber-100' : 'text-amber-700'}`}>
                Perlu tindak lanjut
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCustBalanceFilter((v) => (v === 'UNPAID' ? 'ALL' : 'UNPAID'))}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                custBalanceFilter === 'UNPAID'
                  ? 'bg-rose-700 text-white border-rose-700'
                  : 'bg-rose-50/70 border-rose-200 text-rose-950 hover:border-rose-300'
              }`}
            >
              <div className={`text-[11px] font-medium ${custBalanceFilter === 'UNPAID' ? 'text-rose-100' : 'text-rose-800'}`}>
                Punya Tunggakan ({customerSummary.unpaidCount})
              </div>
              <div className="text-base font-bold font-mono tabular-nums mt-0.5">
                {formatRp(customerSummary.unpaidTotal)}
              </div>
              <div className={`text-[11px] ${custBalanceFilter === 'UNPAID' ? 'text-rose-100' : 'text-rose-700'}`}>
                Total piutang aktif
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCustBalanceFilter((v) => (v === 'CREDIT' ? 'ALL' : 'CREDIT'))}
              className={`text-left rounded-xl border p-3.5 transition-colors ${
                custBalanceFilter === 'CREDIT'
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-teal-50/70 border-teal-200 text-teal-950 hover:border-teal-300'
              }`}
            >
              <div className={`text-[11px] font-medium ${custBalanceFilter === 'CREDIT' ? 'text-teal-100' : 'text-teal-800'}`}>
                Saldo Deposit ({customerSummary.creditCount})
              </div>
              <div className="text-base font-bold font-mono tabular-nums mt-0.5">
                {formatRp(customerSummary.creditTotal)}
              </div>
              <div className={`text-[11px] ${custBalanceFilter === 'CREDIT' ? 'text-teal-100' : 'text-teal-700'}`}>
                Akun 2105 tersedia
              </div>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative min-w-[200px] flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                    placeholder="Cari ID, nama, HP, wilayah..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <select
                  value={custStatus}
                  onChange={(e) => setCustStatus(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Belum aktif">Belum aktif</option>
                  <option value="Isolir">Isolir</option>
                  <option value="Berhenti">Berhenti</option>
                </select>
                <select
                  value={custBalanceFilter}
                  onChange={(e) => setCustBalanceFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
                >
                  <option value="ALL">Semua Tagihan/Saldo</option>
                  <option value="UNPAID">Ada Tunggakan</option>
                  <option value="OVERDUE">Tagihan Terlambat</option>
                  <option value="CREDIT">Punya Saldo Deposit</option>
                </select>
                <select
                  value={custGroup}
                  onChange={(e) => setCustGroup(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Kelompok</option>
                  <option value="NONE">Tanpa Kelompok</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {packageOptions.length > 0 && (
                  <select
                    value={custPackage}
                    onChange={(e) => setCustPackage(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">Semua Paket</option>
                    {packageOptions.map((pkg) => (
                      <option key={pkg} value={pkg}>
                        {pkg}
                      </option>
                    ))}
                  </select>
                )}
                {regionOptions.length > 0 && (
                  <select
                    value={custRegion}
                    onChange={(e) => setCustRegion(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">Semua Wilayah</option>
                    {regionOptions.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>
                )}
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetCustomerFilters}
                    className="px-2 py-1 text-xs text-slate-500 hover:text-slate-900 underline"
                  >
                    Reset Filter
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowExportMenu((v) => !v)}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>
                  {showExportMenu && (
                    <div
                      onMouseLeave={() => setShowExportMenu(false)}
                      className="absolute right-0 mt-1 w-40 bg-white border border-slate-200 rounded-lg shadow-lg z-30 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowExportMenu(false);
                          exportToExcel(
                            customers.map((c) => ({
                              'Nama Pelanggan': c.name,
                              'Nomor HP': c.phone,
                              Alamat: c.address,
                              Wilayah: c.region,
                              'Paket Internet': c.internet_package,
                              'Harga Paket': c.package_price,
                              'Tanggal Berlangganan': c.subscription_date,
                              Status: c.status,
                              Kelompok: c.group_name || '',
                              Keterangan: c.notes,
                              'ID Pelanggan (Opsional)': formatOptionalCustCode(c.customer_code),
                            })),
                            'data-pelanggan-isp.xlsx',
                            'Pelanggan',
                          );
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-700" />
                        Export Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowExportMenu(false);
                          exportToCsv(
                            customers.map((c) => ({
                              'Nama Pelanggan': c.name,
                              'Nomor HP': c.phone,
                              Alamat: c.address,
                              Wilayah: c.region,
                              'Paket Internet': c.internet_package,
                              'Harga Paket': c.package_price,
                              'Tanggal Berlangganan': c.subscription_date,
                              Status: c.status,
                              'Kelompok (Opsional)': c.group_name || '',
                              'ID Pelanggan (Opsional)': formatOptionalCustCode(c.customer_code),
                            })),
                            'data-pelanggan-isp.csv',
                          );
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
                        Export CSV (.csv)
                      </button>
                    </div>
                  )}
                </div>

                {canManageCustomers && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowCustImportGuide(!showCustImportGuide)}
                      className={`px-3 py-1.5 text-xs font-medium border rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        showCustImportGuide
                          ? 'bg-blue-50 border-blue-300 text-blue-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Info className="w-3.5 h-3.5" />
                      Template
                    </button>
                    <label className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      Import
                      <input type="file" accept=".xlsx,.xls,.csv" onChange={handleImportCustomers} className="hidden" />
                    </label>
                    <button
                      onClick={() => {
                        setEditingCustomer(null);
                        setCustForm({
                          customer_code: '',
                          name: '',
                          phone: '',
                          address: '',
                          region: '',
                          internet_package: '',
                          package_price: '',
                          subscription_date: getJakartaTodayYmd(),
                          status: 'Aktif',
                          notes: '',
                          group_id: '',
                        });
                        setShowCustModal(true);
                      }}
                      className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Pelanggan
                    </button>
                  </>
                )}
              </div>
            </div>

            {showCustImportGuide && (
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-blue-950 flex items-center gap-1.5">
                      <Info className="w-4 h-4 text-blue-700" />
                      Template & Contoh Format Import Data Pelanggan (Excel / CSV)
                    </h3>
                    <p className="text-xs text-blue-800 mt-0.5">
                      Cukup isi kolom <strong>Nama Pelanggan</strong> sebagai kolom wajib. Kolom <strong>ID Pelanggan (Opsional)</strong> dan <strong>Kelompok (Opsional)</strong> boleh dikosongkan.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        exportToExcel(SAMPLE_CUSTOMER_IMPORT_ROWS, 'template-import-pelanggan.xlsx', 'Pelanggan')
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 text-blue-900 rounded-lg hover:bg-blue-50 flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Template Excel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportToCsv(SAMPLE_CUSTOMER_IMPORT_ROWS, 'template-import-pelanggan.csv')
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 text-blue-900 rounded-lg hover:bg-blue-50 flex items-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Download Template CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCustImportGuide(false)}
                      className="p-1 text-blue-800 hover:text-blue-950"
                      aria-label="Tutup template import pelanggan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto bg-white border border-blue-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <tr>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Nama Pelanggan</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Nomor HP</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Alamat</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Wilayah</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Paket Internet</th>
                        <th className="py-2 px-3 font-medium text-right whitespace-nowrap">Harga Paket</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Tanggal Berlangganan</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Status</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Kelompok (Opsional)</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">ID Pelanggan (Opsional)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {SAMPLE_CUSTOMER_IMPORT_ROWS.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">{row['Nama Pelanggan']}</td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">{row['Nomor HP']}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{row.Alamat}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{row.Wilayah}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{row['Paket Internet']}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{row['Harga Paket']}</td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">{row['Tanggal Berlangganan']}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{row.Status}</td>
                          <td className="py-2 px-3 whitespace-nowrap">{row['Kelompok (Opsional)']}</td>
                          <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">
                            {row['ID Pelanggan (Opsional)'] || '(kosong)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedCustomerIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg">
                <div className="text-xs font-medium text-amber-900">
                  <strong>{selectedCustomerIds.length}</strong> pelanggan dipilih
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canManageCustomers && (
                    <>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('Isolir')}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <ShieldBan className="w-3.5 h-3.5" />
                        Isolir
                      </button>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('Aktif')}
                        className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Aktifkan
                      </button>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('Berhenti')}
                        className="px-3 py-1.5 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Berhenti
                      </button>

                      <div className="flex items-center gap-1 bg-white border border-amber-200 rounded-lg px-2 py-0.5">
                        <FolderInput className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <select
                          value={bulkMoveGroupId}
                          onChange={(e) => setBulkMoveGroupId(e.target.value)}
                          className="text-xs py-1 bg-transparent text-slate-800 focus:outline-none"
                        >
                          <option value="">Pindah Kelompok...</option>
                          <option value="NONE">Tanpa Kelompok</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                        {bulkMoveGroupId && (
                          <button
                            type="button"
                            disabled={bulkUpdating}
                            onClick={handleBulkMoveGroup}
                            className="px-2 py-1 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                          >
                            Pindah
                          </button>
                        )}
                      </div>

                      {confirmBulkDelete ? (
                        <div className="flex items-center gap-1.5 bg-rose-100 border border-rose-300 rounded-lg px-2.5 py-1">
                          <span className="text-[11px] font-medium text-rose-900 whitespace-nowrap">
                            Hapus {selectedCustomerIds.length} pelanggan?
                          </span>
                          <button
                            type="button"
                            disabled={bulkUpdating}
                            onClick={handleBulkDeleteCustomers}
                            className="px-2 py-0.5 text-[11px] font-semibold bg-rose-700 text-white rounded hover:bg-rose-800 disabled:opacity-50"
                          >
                            {bulkUpdating ? 'Menghapus...' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            disabled={bulkUpdating}
                            onClick={() => setConfirmBulkDelete(false)}
                            className="px-2 py-0.5 text-[11px] font-medium bg-white border border-rose-200 text-slate-700 rounded hover:bg-slate-50"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={bulkUpdating}
                          onClick={() => setConfirmBulkDelete(true)}
                          className="px-3 py-1.5 text-xs font-medium bg-rose-700 text-white rounded-lg hover:bg-rose-800 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Terpilih
                        </button>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerIds([]);
                      setBulkMoveGroupId('');
                      setConfirmBulkDelete(false);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-amber-200 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    Batal Pilih
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua pelanggan di halaman ini"
                        checked={allPagedSelected}
                        onChange={toggleSelectAllPaged}
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                    </th>
                    <th className="py-2.5 px-4 font-medium whitespace-nowrap">Nama & HP</th>
                    <th className="py-2.5 px-4 font-medium whitespace-nowrap">Wilayah / Kelompok</th>
                    <th className="py-2.5 px-4 font-medium whitespace-nowrap">Paket Internet</th>
                    <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Harga Paket</th>
                    <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tgl Langganan</th>
                    <th className="py-2.5 px-4 font-medium whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Piutang / Saldo</th>
                    <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        Belum ada data pelanggan sesuai filter ini. Tambahkan manual atau import Excel/CSV dari BayarInternet.
                      </td>
                    </tr>
                  ) : (
                    pagedCustomers.map((c) => {
                      const isChecked = selectedCustomerIds.includes(c.id);
                      const optCode = formatOptionalCustCode(c.customer_code);
                      return (
                        <tr key={c.id} className={`hover:bg-slate-50 ${isChecked ? 'bg-amber-50/50' : ''}`}>
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${c.name}`}
                              checked={isChecked}
                              onChange={() => toggleSelectCustomer(c.id)}
                              className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => openCustomerDetail(c.id)}
                              className="font-medium text-slate-900 hover:text-blue-700 hover:underline text-left"
                            >
                              {c.name}
                            </button>
                            <div className="text-slate-500 font-mono">
                              {c.phone || '-'}
                              {optCode ? ` · Kode: ${optCode}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">
                            <div>{c.region || '-'}</div>
                            <div className="text-slate-500">{c.group_name || 'Tanpa Kelompok'}</div>
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                            {c.internet_package || '-'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatRp(c.package_price)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatDateID(c.subscription_date)}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                c.status === 'Aktif'
                                  ? 'text-emerald-700'
                                  : c.status === 'Isolir'
                                  ? 'text-amber-700'
                                  : c.status === 'Berhenti'
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            <div className={Number(c.total_unpaid || 0) > 0 ? 'text-rose-700 font-semibold' : ''}>
                              {formatRp(c.total_unpaid)}
                            </div>
                            {c.credit_balance > 0 && (
                              <div className="text-emerald-700 font-medium">
                                Saldo: {formatRp(c.credit_balance)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCustomerDetail(c.id)}
                                title="Lihat Detail 360° Pelanggan"
                                className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                Detail
                              </button>
                              {c.credit_balance > 0 && canManageInvoices && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenApplyCredit(c)}
                                  className="px-2 py-1 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100 inline-flex items-center gap-1"
                                  title="Alokasikan saldo deposit pelanggan untuk melunasi tagihan"
                                >
                                  <Wallet className="w-3 h-3" />
                                  Gunakan Saldo
                                </button>
                              )}
                              {canManageCustomers && (
                                <>
                                  <button
                                    onClick={() => {
                                      setEditingCustomer(c);
                                      setCustForm({
                                        customer_code: formatOptionalCustCode(c.customer_code),
                                        name: c.name,
                                        phone: c.phone || '',
                                        address: c.address || '',
                                        region: c.region || '',
                                        internet_package: c.internet_package || '',
                                        package_price: String(c.package_price || 0),
                                        subscription_date: c.subscription_date || '',
                                        status: c.status,
                                        notes: c.notes || '',
                                        group_id: c.group_id ? String(c.group_id) : '',
                                      });
                                      setShowCustModal(true);
                                    }}
                                    title="Edit Pelanggan"
                                    className="p-1 text-slate-600 hover:text-slate-900"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  {c.status !== 'Berhenti' && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeactivateCustomer(c)}
                                      title="Nonaktifkan Pelanggan"
                                      className="p-1 text-amber-600 hover:text-amber-800"
                                    >
                                      <UserX className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {confirmDeleteCustomerId === c.id ? (
                                    <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                                      <button
                                        type="button"
                                        disabled={bulkUpdating}
                                        onClick={() => handleDeleteCustomer(c)}
                                        className="text-[11px] font-semibold text-rose-700 hover:text-rose-900"
                                      >
                                        Ya
                                      </button>
                                      <span className="text-slate-300">|</span>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteCustomerId(null)}
                                        className="text-[11px] text-slate-600 hover:text-slate-900"
                                      >
                                        Batal
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteCustomerId(c.id)}
                                      title="Hapus Pelanggan Permanen"
                                      className="p-1 text-rose-600 hover:text-rose-800"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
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
              total={customers.length}
              page={custPage}
              pageSize={custPageSize}
              onPageChange={setCustPage}
              onPageSizeChange={setCustPageSize}
            />
          </div>
        </div>
      )}

      {/* SUBTAB 2: KELOMPOK PELANGGAN */}
      {subTab === 'groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {canManageCustomers && (
            <form onSubmit={handleSaveGroup} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingGroupId ? 'Ubah Kelompok Pelanggan' : 'Buat Kelompok Baru (Opsional)'}
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kelompok</label>
                <input
                  type="text"
                  required
                  value={groupForm.name}
                  onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                  placeholder="Contoh: ODP-Pasar-01 / Cluster Melati"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kategori Pengelompokan</label>
                <select
                  value={groupForm.category_type}
                  onChange={(e) => setGroupForm({ ...groupForm, category_type: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ODP">Berdasarkan ODP</option>
                  <option value="Perumahan">Berdasarkan Perumahan</option>
                  <option value="Wilayah">Berdasarkan Wilayah</option>
                  <option value="Desa">Berdasarkan Desa</option>
                  <option value="Cluster">Berdasarkan Cluster</option>
                  <option value="Lainnya">Kategori Lainnya</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan</label>
                <textarea
                  rows={2}
                  value={groupForm.description}
                  onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                >
                  {editingGroupId ? 'Simpan Perubahan' : 'Simpan Kelompok'}
                </button>
                {editingGroupId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGroupId(null);
                      setGroupForm({ name: '', category_type: 'ODP', description: '' });
                    }}
                    className="py-2 px-3 border border-slate-200 text-xs rounded-lg"
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>
          )}

          <div className={`${canManageCustomers ? 'lg:col-span-2' : 'lg:col-span-3'} bg-white border border-slate-200 rounded-xl p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Daftar Kelompok, Tagihan & Pendapatan</h3>
                <p className="text-xs text-slate-500">
                  {groupPeriodFilter === 'ALL'
                    ? 'Menampilkan akumulasi seluruh bulan tagihan.'
                    : `Periode tagihan: ${formatBillingPeriodID(groupPeriodFilter)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="month"
                  aria-label="Filter bulan kelompok"
                  value={groupPeriodFilter === 'ALL' ? '' : groupPeriodFilter}
                  onChange={(e) => setGroupPeriodFilter(e.target.value || 'ALL')}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
                {groupPeriodFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setGroupPeriodFilter('ALL')}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                  >
                    Semua Bulan
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2.5 px-4 font-medium">Nama Kelompok</th>
                    <th className="py-2.5 px-4 font-medium">Kategori</th>
                    <th className="py-2.5 px-4 font-medium text-right">Pelanggan</th>
                    <th className="py-2.5 px-4 font-medium text-right">Tagihan</th>
                    <th className="py-2.5 px-4 font-medium text-right">Nominal Tagihan</th>
                    <th className="py-2.5 px-4 font-medium text-right">Sudah Bayar</th>
                    <th className="py-2.5 px-4 font-medium text-right">Belum Bayar</th>
                    <th className="py-2.5 px-4 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {groups.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        Belum ada kelompok pelanggan. Fitur ini bersifat opsional.
                      </td>
                    </tr>
                  ) : (
                    groups.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{g.name}</td>
                        <td className="py-2.5 px-4 text-slate-600">{g.category_type}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{g.customer_count}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {g.invoice_count ?? 0}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                          {formatRp(g.total_billed)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                          {formatRp(g.total_revenue)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700 font-medium">
                          {formatRp(g.total_receivable)}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenGroupDetail(g.id)}
                            className="inline-flex items-center gap-1 text-blue-700 font-medium hover:underline"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lihat Detail
                          </button>
                          {canManageCustomers && (
                            <>
                              <button
                                onClick={() => {
                                  setEditingGroupId(g.id);
                                  setGroupForm({
                                    name: g.name,
                                    category_type: g.category_type,
                                    description: g.description || '',
                                  });
                                }}
                                className="text-slate-700 hover:underline"
                              >
                                Ubah
                              </button>
                              <button onClick={() => handleDeleteGroup(g.id)} className="text-red-600 hover:underline">
                                Hapus
                              </button>
                            </>
                          )}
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

      {/* MODAL DETAIL 360 PELANGGAN */}
      {(customerDetail || customerDetailLoading) && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-xl">
            {customerDetailLoading || !customerDetail ? (
              <div className="py-12 text-center text-xs text-slate-500">Memuat profil lengkap pelanggan...</div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-slate-900">{customerDetail.customer.name}</h3>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                          customerDetail.customer.status === 'Aktif'
                            ? 'bg-emerald-100 text-emerald-800'
                            : customerDetail.customer.status === 'Isolir'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {customerDetail.customer.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      HP: <span className="font-mono text-slate-700">{customerDetail.customer.phone || '-'}</span>
                      {formatOptionalCustCode(customerDetail.customer.customer_code)
                        ? ` · Kode: ${customerDetail.customer.customer_code}`
                        : ''}
                      {' · '}Paket: <strong className="text-slate-700">{customerDetail.customer.internet_package || '-'}</strong> (
                      {formatRp(customerDetail.customer.package_price)})
                      {' · '}Kelompok: <strong className="text-slate-700">{customerDetail.customer.group_name || 'Tanpa Kelompok'}</strong>
                    </p>
                    {(customerDetail.customer.address || customerDetail.customer.region || customerDetail.customer.notes) && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {[customerDetail.customer.address, customerDetail.customer.region, customerDetail.customer.notes]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onNavigate && customerDetail.summary.total_unpaid > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const cname = customerDetail.customer.name;
                          setCustomerDetail(null);
                          onNavigate('transactions', { subTab: 'all', search: cname });
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                      >
                        Catat Bayar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCustomerDetail(null)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
                      aria-label="Tutup detail pelanggan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">Total Tagihan ({customerDetail.summary.total_invoices})</div>
                    <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatRp(customerDetail.summary.total_billed)}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg">
                    <div className="text-[11px] text-emerald-800">Sudah Dibayar ({customerDetail.summary.paid_invoices} Lunas)</div>
                    <div className="text-base font-bold text-emerald-800 font-mono tabular-nums mt-0.5">
                      {formatRp(customerDetail.summary.total_paid)}
                    </div>
                  </div>
                  <div className="p-3 bg-rose-50/70 border border-rose-200 rounded-lg">
                    <div className="text-[11px] text-rose-800">Sisa Piutang ({customerDetail.summary.unpaid_invoices} Aktif)</div>
                    <div className="text-base font-bold text-rose-800 font-mono tabular-nums mt-0.5">
                      {formatRp(customerDetail.summary.total_unpaid)}
                    </div>
                  </div>
                  <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-lg">
                    <div className="text-[11px] text-teal-800">Saldo Deposit (2105)</div>
                    <div className="text-base font-bold text-teal-900 font-mono tabular-nums mt-0.5">
                      {formatRp(customerDetail.summary.credit_balance)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  {[
                    ['invoices', `Tagihan (${customerDetail.invoices.length})`],
                    ['payments', `Riwayat Pembayaran (${customerDetail.payments.length})`],
                    ['credits', `Saldo Deposit (${customerDetail.credits.length})`],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setCustomerDetailTab(k as any)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                        customerDetailTab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {customerDetailTab === 'invoices' && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-72">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-2 px-3 font-medium">No. Invoice</th>
                          <th className="py-2 px-3 font-medium">Periode</th>
                          <th className="py-2 px-3 font-medium">Jatuh Tempo</th>
                          <th className="py-2 px-3 font-medium text-right">Nominal</th>
                          <th className="py-2 px-3 font-medium text-right">Dibayar</th>
                          <th className="py-2 px-3 font-medium text-right">Sisa</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {customerDetail.invoices.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-6 text-center text-slate-400">
                              Belum ada tagihan tercatat untuk pelanggan ini.
                            </td>
                          </tr>
                        ) : (
                          customerDetail.invoices.map((inv: any) => (
                            <tr key={inv.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-mono text-slate-900">{inv.invoice_number}</td>
                              <td className="py-2 px-3">{formatBillingPeriodID(inv.billing_period)}</td>
                              <td className="py-2 px-3 tabular-nums text-slate-600">{formatDateID(inv.due_date)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(inv.amount)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRp(inv.paid_amount)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">{formatRp(inv.remaining_amount)}</td>
                              <td className="py-2 px-3 font-medium">{inv.status}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {customerDetailTab === 'payments' && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-72">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-2 px-3 font-medium">Waktu</th>
                          <th className="py-2 px-3 font-medium">Sumber</th>
                          <th className="py-2 px-3 font-medium">Referensi</th>
                          <th className="py-2 px-3 font-medium">Metode</th>
                          <th className="py-2 px-3 font-medium">Invoice</th>
                          <th className="py-2 px-3 font-medium text-right">Diterima</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {customerDetail.payments.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-6 text-center text-slate-400">
                              Belum ada riwayat pembayaran.
                            </td>
                          </tr>
                        ) : (
                          customerDetail.payments.map((p: any, idx: number) => (
                            <tr key={`${p.source}-${p.id}-${idx}`} className="hover:bg-slate-50">
                              <td className="py-2 px-3 tabular-nums text-slate-600">{formatDateTimeID(p.pay_date)}</td>
                              <td className="py-2 px-3 font-semibold">{p.source}</td>
                              <td className="py-2 px-3 font-mono">{p.ref_code}</td>
                              <td className="py-2 px-3">{p.method_name}</td>
                              <td className="py-2 px-3 font-mono text-slate-600">{p.invoice_number || '-'}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {formatRp(p.amount)}
                              </td>
                              <td className="py-2 px-3 font-medium">{p.status}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {customerDetailTab === 'credits' && (
                  <div className="space-y-3">
                    <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-56">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 sticky top-0">
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 px-3 font-medium">Tanggal</th>
                            <th className="py-2 px-3 font-medium">Sumber</th>
                            <th className="py-2 px-3 font-medium text-right">Nominal Awal</th>
                            <th className="py-2 px-3 font-medium text-right">Sisa Saldo</th>
                            <th className="py-2 px-3 font-medium">Catatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {customerDetail.credits.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-6 text-center text-slate-400">
                                Belum ada catatan saldo deposit.
                              </td>
                            </tr>
                          ) : (
                            customerDetail.credits.map((cb: any) => (
                              <tr key={cb.id}>
                                <td className="py-2 px-3 tabular-nums">{formatDateTimeID(cb.created_at)}</td>
                                <td className="py-2 px-3 font-mono">{cb.source_type}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(cb.amount)}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-teal-700">
                                  {formatRp(cb.remaining_credit)}
                                </td>
                                <td className="py-2 px-3 text-slate-600">{cb.notes || '-'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL TAMBAH/EDIT PELANGGAN */}
      {showCustModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-semibold text-slate-900">
              {editingCustomer ? 'Edit Data Pelanggan' : 'Tambah Pelanggan Baru'}
            </h3>
            <form onSubmit={handleSaveCustomer} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Pelanggan *</label>
                  <input
                    type="text"
                    required
                    value={custForm.name}
                    onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ID / Kode Pelanggan <span className="text-slate-400 font-normal">(Tambahan Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={custForm.customer_code}
                    onChange={(e) => setCustForm({ ...custForm, customer_code: e.target.value })}
                    placeholder="Boleh dikosongkan"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor HP</label>
                  <input
                    type="text"
                    value={custForm.phone}
                    onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                    placeholder="0812..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Wilayah</label>
                  <input
                    type="text"
                    value={custForm.region}
                    onChange={(e) => setCustForm({ ...custForm, region: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alamat</label>
                <input
                  type="text"
                  value={custForm.address}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Paket Internet</label>
                  <input
                    type="text"
                    value={custForm.internet_package}
                    onChange={(e) => setCustForm({ ...custForm, internet_package: e.target.value })}
                    placeholder="Home 20 Mbps"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Harga Paket (Rp)</label>
                  <input
                    type="number"
                    value={custForm.package_price}
                    onChange={(e) => setCustForm({ ...custForm, package_price: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Langganan</label>
                  <input
                    type="date"
                    value={custForm.subscription_date}
                    onChange={(e) => setCustForm({ ...custForm, subscription_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status Pelanggan</label>
                  <select
                    value={custForm.status}
                    onChange={(e) => setCustForm({ ...custForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Belum aktif">Belum aktif</option>
                    <option value="Isolir">Isolir</option>
                    <option value="Berhenti">Berhenti</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelompok (Opsional)</label>
                  <select
                    value={custForm.group_id}
                    onChange={(e) => setCustForm({ ...custForm, group_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Tanpa Kelompok</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan</label>
                <input
                  type="text"
                  value={custForm.notes}
                  onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCustModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg">
                  Simpan Pelanggan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL GUNAKAN SALDO DEPOSIT PELANGGAN */}
      {creditTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Alokasikan Saldo Deposit Pelanggan</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {creditTarget.name} · Saldo tersedia:{' '}
                  <strong className="text-emerald-700 font-mono">{formatRp(creditTarget.credit_balance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreditTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {creditLoading ? (
              <div className="py-6 text-center text-xs text-slate-500">Memuat daftar tagihan belum lunas...</div>
            ) : creditInvoices.length === 0 ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                Pelanggan ini saat ini tidak memiliki tagihan yang belum lunas. Saldo deposit tetap aman tersimpan di akun 2105.
              </div>
            ) : (
              <form onSubmit={handleSubmitApplyCredit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pilih Tagihan Tujuan</label>
                  <select
                    required
                    value={creditForm.invoice_id}
                    onChange={(e) => {
                      const inv = creditInvoices.find((i) => String(i.id) === e.target.value);
                      const maxApply = inv
                        ? Math.min(Number(creditTarget.credit_balance || 0), Number(inv.remaining_amount || 0))
                        : Number(creditTarget.credit_balance || 0);
                      setCreditForm({ invoice_id: e.target.value, amount: String(maxApply) });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {creditInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} ({formatBillingPeriodID(inv.billing_period)}) — Sisa{' '}
                        {formatRp(inv.remaining_amount)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal Saldo Dialokasikan (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={Number(creditTarget.credit_balance || 0)}
                    value={creditForm.amount}
                    onChange={(e) => setCreditForm({ ...creditForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Jurnal otomatis: Debit 2105 Saldo Lebih Bayar Pelanggan, Kredit 1110 Piutang Usaha Pelanggan.
                </p>
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setCreditTarget(null)}
                    className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                  >
                    Terapkan Saldo
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL DETAIL KELOMPOK PELANGGAN */}
      {(groupDetail || groupDetailLoading) && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            {groupDetailLoading || !groupDetail ? (
              <div className="py-12 text-center text-xs text-slate-500">Memuat rincian tagihan kelompok...</div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <div className="text-xs font-medium text-blue-700">
                      {groupDetail.group.category_type}
                      {groupDetail.summary?.period && groupDetail.summary.period !== 'ALL'
                        ? ` · Periode ${formatBillingPeriodID(groupDetail.summary.period)}`
                        : ' · Semua Periode'}
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                      Detail Kelompok: {groupDetail.group.name}
                    </h3>
                    {groupDetail.group.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{groupDetail.group.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        exportToExcel(
                          (groupDetail.invoices || []).map((inv: any) => ({
                            'No. Invoice': inv.invoice_number,
                            'Nama Pelanggan': inv.customer_name_snapshot,
                            'ID Pelanggan (Opsional)': formatOptionalCustCode(inv.customer_code),
                            'Bulan Tagihan': formatBillingPeriodID(inv.billing_period),
                            Nominal: inv.amount,
                            'Sudah Bayar': inv.paid_amount,
                            'Belum Bayar': inv.remaining_amount,
                            Status: inv.status,
                            'Jatuh Tempo': inv.due_date,
                          })),
                          `detail-kelompok-${groupDetail.group.name.toLowerCase().replace(/\s+/g, '-')}.xlsx`,
                          'Tagihan Kelompok',
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupDetail(null)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
                      aria-label="Tutup modal"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg">
                    <div className="text-xs text-blue-800">Pelanggan & Tagihan</div>
                    <div className="text-base font-semibold text-blue-950 mt-1 tabular-nums">
                      {groupDetail.summary.customer_count} Pelanggan · {groupDetail.summary.invoice_count} Tagihan
                    </div>
                  </div>
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-xs text-slate-600">Total Nominal Tagihan</div>
                    <div className="text-base font-semibold text-slate-900 mt-1 font-mono tabular-nums">
                      {formatRp(groupDetail.summary.total_billed)}
                    </div>
                  </div>
                  <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-lg">
                    <div className="text-xs text-emerald-800">Sudah Dibayar ({groupDetail.summary.paid_invoice_count} Lunas)</div>
                    <div className="text-base font-semibold text-emerald-800 mt-1 font-mono tabular-nums">
                      {formatRp(groupDetail.summary.total_paid)}
                    </div>
                  </div>
                  <div className="p-3.5 bg-rose-50/70 border border-rose-200 rounded-lg">
                    <div className="text-xs text-rose-800">Belum Dibayar ({groupDetail.summary.unpaid_invoice_count} Tagihan)</div>
                    <div className="text-base font-semibold text-rose-800 mt-1 font-mono tabular-nums">
                      {formatRp(groupDetail.summary.total_unpaid)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900">Rincian Tagihan Kelompok</h4>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {[
                        ['ALL', 'Semua'],
                        ['PAID', 'Sudah Bayar (Lunas)'],
                        ['UNPAID', 'Belum Lunas'],
                      ].map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setGroupInvoiceFilter(k as any)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                            groupInvoiceFilter === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-64">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-2 px-3 font-medium">No. Invoice</th>
                          <th className="py-2 px-3 font-medium">Pelanggan</th>
                          <th className="py-2 px-3 font-medium">Bulan Tagihan</th>
                          <th className="py-2 px-3 font-medium text-right">Nominal</th>
                          <th className="py-2 px-3 font-medium text-right">Sudah Bayar</th>
                          <th className="py-2 px-3 font-medium text-right">Belum Bayar</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(groupDetail.invoices || [])
                          .filter((inv: any) =>
                            groupInvoiceFilter === 'ALL'
                              ? true
                              : groupInvoiceFilter === 'PAID'
                              ? inv.status === 'Lunas'
                              : inv.status !== 'Lunas',
                          )
                          .map((inv: any) => (
                            <tr key={inv.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-mono text-slate-900">{inv.invoice_number}</td>
                              <td className="py-2 px-3">
                                <div className="font-medium text-slate-900">{inv.customer_name_snapshot}</div>
                                {formatOptionalCustCode(inv.customer_code) && (
                                  <div className="text-slate-400 font-mono">{inv.customer_code}</div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-slate-700">{formatBillingPeriodID(inv.billing_period)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(inv.amount)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                                {formatRp(inv.paid_amount)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">
                                {formatRp(inv.remaining_amount)}
                              </td>
                              <td className="py-2 px-3 font-medium">
                                <span
                                  className={
                                    inv.status === 'Lunas'
                                      ? 'text-emerald-700'
                                      : inv.status === 'Dibayar sebagian'
                                      ? 'text-amber-700'
                                      : 'text-rose-700'
                                  }
                                >
                                  {inv.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-slate-900">Ringkasan per Pelanggan dalam Kelompok</h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-56">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-2 px-3 font-medium">Pelanggan</th>
                          <th className="py-2 px-3 font-medium">Paket & Status</th>
                          <th className="py-2 px-3 font-medium text-right">Jml Tagihan</th>
                          <th className="py-2 px-3 font-medium text-right">Nominal</th>
                          <th className="py-2 px-3 font-medium text-right">Sudah Bayar</th>
                          <th className="py-2 px-3 font-medium text-right">Belum Bayar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(groupDetail.customers || []).map((c: any) => (
                          <tr key={c.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-medium text-slate-900">{c.name}</div>
                              {formatOptionalCustCode(c.customer_code) && (
                                <div className="text-slate-400 font-mono">{c.customer_code}</div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              {c.internet_package || '-'} ·{' '}
                              <span
                                className={
                                  c.status === 'Aktif'
                                    ? 'text-emerald-700 font-medium'
                                    : c.status === 'Isolir'
                                    ? 'text-amber-700 font-medium'
                                    : 'text-rose-700 font-medium'
                                }
                              >
                                {c.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{c.invoice_count}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(c.total_billed)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                              {formatRp(c.total_paid)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700">
                              {formatRp(c.total_unpaid)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
