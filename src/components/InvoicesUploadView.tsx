import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Edit2,
  FileSpreadsheet,
  Info,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppearanceConfig,
  apiFetch,
  exportToCsv,
  exportToExcel,
  formatBillingPeriodID,
  formatDateID,
  formatRp,
  getJakartaTodayYmd,
  parseSpreadsheetFile,
} from '../lib/api.ts';
import PaginationBar from './PaginationBar.tsx';
import SearchableCustomerSelect from './SearchableCustomerSelect.tsx';

interface InvoicesUploadViewProps {
  canManageInvoices: boolean;
  initialSearch?: string;
  initialStatusFilter?: string;
  navNonce?: number;
  defaultDueDays?: number;
  appearance?: AppearanceConfig;
  onNavigate?: (
    tab: string,
    context?: {
      search?: string;
      subTab?: string;
      statusFilter?: string;
      sourceFilter?: string;
      balanceFilter?: string;
      openModal?: boolean;
    },
  ) => void;
}

const SAMPLE_INVOICE_IMPORT_ROWS = [
  {
    'Nomor Invoice': 'INV-202612-001',
    'Nama Pelanggan': 'Budi Santoso',
    'Nomor HP': '081234567890',
    'Periode Tagihan': '2026-12',
    'Nominal Tagihan': 185000,
    'Tanggal Penerbitan': '2026-12-01',
    'Jatuh Tempo': '2026-12-10',
    'Status Pembayaran': 'Belum dibayar',
    'ID Pelanggan (Opsional)': '',
  },
  {
    'Nomor Invoice': 'INV-202612-002',
    'Nama Pelanggan': 'Siti Aminah',
    'Nomor HP': '085611223344',
    'Periode Tagihan': '2026-12',
    'Nominal Tagihan': 250000,
    'Tanggal Penerbitan': '2026-12-01',
    'Jatuh Tempo': '2026-12-10',
    'Status Pembayaran': 'Belum dibayar',
    'ID Pelanggan (Opsional)': 'VIP-02',
  },
];

const formatOptionalCustCode = (code?: string | null) =>
  code && !String(code).startsWith('AUTO-') ? String(code) : '';

const addDaysISO = (dateStr: string, days: number) => {
  const baseStr = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getJakartaTodayYmd();
  const [y, m, d] = baseStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  if (Number.isNaN(dt.getTime())) return getJakartaTodayYmd();
  return dt.toISOString().slice(0, 10);
};

export default function InvoicesUploadView({
  canManageInvoices,
  initialSearch = '',
  initialStatusFilter = 'ALL',
  navNonce = 0,
  defaultDueDays = 10,
  appearance,
  onNavigate,
}: InvoicesUploadViewProps) {
  const dueDays = Math.max(1, Math.min(60, Number(defaultDueDays || 10)));
  const [invoices, setInvoices] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerGroups, setCustomerGroups] = useState<any[]>([]);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'ALL');
  const [periodFilter, setPeriodFilter] = useState('ALL');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => Number(appearance?.feature_prefs?.default_page_size || 25));

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showSampleForm, setShowSampleForm] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [previewOnlyErrors, setPreviewOnlyErrors] = useState(false);
  const [committingImport, setCommittingImport] = useState(false);
  const [syncingOverdue, setSyncingOverdue] = useState(false);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkCancelConfirm, setBulkCancelConfirm] = useState(false);
  const [bulkCancelling, setBulkCancelling] = useState(false);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [cancelConfirmId, setCancelConfirmId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const todayISO = getJakartaTodayYmd();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submittingInv, setSubmittingInv] = useState(false);
  const [invForm, setInvForm] = useState({
    invoice_number: '',
    customer_id: '',
    billing_period: todayISO.slice(0, 7),
    amount: '',
    issue_date: todayISO,
    due_date: addDaysISO(todayISO, dueDays),
    notes: '',
  });

  const [editingInvoice, setEditingInvoice] = useState<any | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    invoice_number: '',
    billing_period: '',
    amount: '',
    issue_date: '',
    due_date: '',
    notes: '',
  });

  useEffect(() => {
    if (navNonce) {
      if (initialSearch !== undefined) setSearch(initialSearch);
      if (initialStatusFilter !== undefined) setStatusFilter(initialStatusFilter || 'ALL');
    }
  }, [navNonce, initialSearch, initialStatusFilter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowCreateModal(false);
      setEditingInvoice(null);
      setCancelConfirmId(null);
      setBulkCancelConfirm(false);
      setDeleteConfirmId(null);
      setBulkDeleteConfirm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadData = async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (periodFilter !== 'ALL') params.set('period', periodFilter);
      if (groupFilter !== 'ALL') params.set('groupId', groupFilter);

      const [iRes, cRes, gRes] = await Promise.all([
        apiFetch(`/api/invoices?${params.toString()}`),
        apiFetch('/api/customers'),
        apiFetch('/api/customer-groups'),
      ]);
      setInvoices(Array.isArray(iRes) ? iRes : []);
      setCustomers(Array.isArray(cRes) ? cRes : []);
      setCustomerGroups(Array.isArray(gRes) ? gRes : []);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    setBulkCancelConfirm(false);
    setCancelConfirmId(null);
    loadData();
  }, [search, statusFilter, periodFilter, groupFilter]);

  const metrics = useMemo(() => {
    const active = invoices.filter((i) => i.status !== 'Dibatalkan');
    const paid = active.filter((i) => i.status === 'Lunas');
    const unpaid = active.filter((i) => Number(i.remaining_amount || 0) > 0);
    const overdue = active.filter((i) => i.status === 'Terlambat');
    return {
      totalCount: active.length,
      totalBilled: active.reduce((s, i) => s + Number(i.amount || 0), 0),
      paidCount: paid.length,
      totalPaid: active.reduce((s, i) => s + Number(i.paid_amount || 0), 0),
      unpaidCount: unpaid.length,
      totalRemaining: active.reduce((s, i) => s + Number(i.remaining_amount || 0), 0),
      overdueCount: overdue.length,
      overdueRemaining: overdue.reduce((s, i) => s + Number(i.remaining_amount || 0), 0),
    };
  }, [invoices]);

  const pagedInvoices = useMemo(() => {
    const start = (page - 1) * pageSize;
    return invoices.slice(start, start + pageSize);
  }, [invoices, page, pageSize]);

  const selectedInvoices = useMemo(
    () => invoices.filter((i) => selectedIds.includes(i.id)),
    [invoices, selectedIds],
  );

  const previewRows = useMemo(() => {
    if (!importPreview?.rows) return [];
    return previewOnlyErrors ? importPreview.rows.filter((r: any) => !r.valid) : importPreview.rows;
  }, [importPreview, previewOnlyErrors]);

  const handleImportPreview = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      const preview = await apiFetch('/api/invoices/import/validate', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setImportPreview(preview);
      setPreviewOnlyErrors(preview?.invalidCount > 0 && preview?.validCount === 0);
      setFeedback(null);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      e.target.value = '';
    }
  };

  const handleCommitImport = async () => {
    if (!importPreview || committingImport) return;
    setCommittingImport(true);
    try {
      const res = await apiFetch('/api/invoices/import/commit', {
        method: 'POST',
        body: JSON.stringify({ rows: importPreview.rows }),
      });
      setImportPreview(null);
      setPreviewOnlyErrors(false);
      setFeedback({
        type: 'ok',
        text: `${res.inserted} tagihan BayarInternet berhasil diupload dan dicatat sebagai piutang.`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setCommittingImport(false);
    }
  };

  const handleExportErrorRows = () => {
    if (!importPreview?.rows) return;
    const errorRows = importPreview.rows
      .filter((r: any) => !r.valid)
      .map((r: any) => ({
        'Baris File': r.rowIndex,
        'Nomor Invoice': r.invoice_number || '',
        'Nama Pelanggan': r.customer_name || '',
        'Nomor HP': r.customer_phone || '',
        'Periode Tagihan': r.billing_period || '',
        'Nominal Tagihan': r.amount || 0,
        'Tanggal Penerbitan': r.issue_date || '',
        'Jatuh Tempo': r.due_date || '',
        'ID Pelanggan (Opsional)': r.customer_code || '',
        'Keterangan Error': Array.isArray(r.errors) ? r.errors.join('; ') : 'Data tidak valid',
      }));
    if (errorRows.length === 0) return;
    exportToExcel(errorRows, 'baris-error-upload-tagihan.xlsx', 'Baris Error');
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingInv) return;
    setSubmittingInv(true);
    try {
      await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          ...invForm,
          customer_id: Number(invForm.customer_id),
          amount: Number(invForm.amount),
        }),
      });
      const resetToday = getJakartaTodayYmd();
      setShowCreateModal(false);
      setInvForm({
        invoice_number: '',
        customer_id: '',
        billing_period: resetToday.slice(0, 7),
        amount: '',
        issue_date: resetToday,
        due_date: addDaysISO(resetToday, dueDays),
        notes: '',
      });
      setFeedback({
        type: 'ok',
        text: 'Tagihan berhasil ditambahkan sebagai piutang pelanggan.',
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmittingInv(false);
    }
  };

  const openEditInvoice = (inv: any) => {
    setEditingInvoice(inv);
    setEditForm({
      invoice_number: inv.invoice_number || '',
      billing_period: inv.billing_period || '',
      amount: String(Math.round(Number(inv.amount || 0))),
      issue_date: inv.issue_date || '',
      due_date: inv.due_date || '',
      notes: inv.notes || '',
    });
  };

  const handleSaveEditInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice || savingEdit) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/api/invoices/${editingInvoice.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          invoice_number: editForm.invoice_number,
          billing_period: editForm.billing_period,
          amount: Number(editForm.amount),
          issue_date: editForm.issue_date,
          due_date: editForm.due_date,
          notes: editForm.notes,
        }),
      });
      setEditingInvoice(null);
      setFeedback({
        type: 'ok',
        text: `Tagihan ${editForm.invoice_number} berhasil diperbarui dan jurnal piutang diselaraskan.`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSyncOverdue = async () => {
    setSyncingOverdue(true);
    try {
      const res = await apiFetch('/api/invoices/sync-overdue', { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `${res.updated} tagihan melewati jatuh tempo diperbarui ke status "Terlambat".`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSyncingOverdue(false);
    }
  };

  const handleCancelInvoice = async (id: number) => {
    if (cancellingId === id) return;
    setCancellingId(id);
    try {
      await apiFetch(`/api/invoices/${id}/cancel`, { method: 'POST' });
      setCancelConfirmId(null);
      setFeedback({ type: 'ok', text: 'Tagihan dibatalkan dan jurnal pembalik telah dibuat.' });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setCancellingId(null);
    }
  };

  const handleBulkCancel = async () => {
    if (selectedIds.length === 0 || bulkCancelling) return;
    setBulkCancelling(true);
    try {
      const res = await apiFetch('/api/invoices/bulk-cancel', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      setSelectedIds([]);
      setBulkCancelConfirm(false);
      setFeedback({
        type: 'ok',
        text: `${res.cancelledCount} tagihan berhasil dibatalkan${res.skippedCount > 0 ? ` (${res.skippedCount} dilewati karena sudah ada pembayaran)` : ''}.`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBulkCancelling(false);
    }
  };

  const handleDeleteInvoice = async (inv: any) => {
    if (deletingId === inv.id) return;
    setDeletingId(inv.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/invoices/${inv.id}`, { method: 'DELETE' });
      setDeleteConfirmId(null);
      setSelectedIds((prev) => prev.filter((item) => item !== inv.id));
      setFeedback({
        type: 'ok',
        text: `Tagihan ${inv.invoice_number} berhasil dihapus permanen.`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
      setDeleteConfirmId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        skippedCount: number;
        skipped: Array<{ id: number; invoice_number: string; reason: string }>;
      }>('/api/invoices/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      const skippedDetail =
        res.skippedCount > 0
          ? ` ${res.skippedCount} tagihan dilewati (${res.skipped
              .slice(0, 3)
              .map((s) => `${s.invoice_number}: ${s.reason}`)
              .join('; ')}${res.skipped.length > 3 ? '; ...' : ''}).`
          : '';
      setSelectedIds([]);
      setBulkDeleteConfirm(false);
      setFeedback({
        type: res.deletedCount > 0 ? 'ok' : 'err',
        text:
          res.deletedCount > 0
            ? `${res.deletedCount} tagihan terpilih berhasil dihapus permanen.${skippedDetail}`
            : `Tidak ada tagihan yang dapat dihapus.${skippedDetail}`,
      });
      loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
      setBulkDeleteConfirm(false);
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Tagihan BayarInternet</h2>
          <p className="text-xs text-slate-500">
            Menu khusus upload file tagihan dari billing BayarInternet (Excel / CSV) dan pencatatan piutang tagihan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSampleForm((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium bg-blue-50 border border-blue-200 rounded-lg text-blue-800 hover:bg-blue-100 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Info className="w-3.5 h-3.5" />
            Format & Template Upload
          </button>
          {canManageInvoices && (
            <>
              <label className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                Upload Tagihan (Excel / CSV)
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportPreview}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const nowToday = getJakartaTodayYmd();
                  setInvForm((prev) => ({
                    ...prev,
                    issue_date: prev.issue_date || nowToday,
                    due_date: addDaysISO(prev.issue_date || nowToday, dueDays),
                  }));
                  setShowCreateModal(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Catat Satuan
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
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

      {/* RINGKASAN TAGIHAN DIUPLOAD (KHUSUS TAGIHAN) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`text-left bg-white border rounded-xl p-3.5 transition-colors ${
            statusFilter === 'ALL' ? 'border-slate-900' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total Tagihan Diupload
          </div>
          <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
            {formatRp(metrics.totalBilled)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{metrics.totalCount} tagihan aktif</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Lunas')}
          className={`text-left bg-white border rounded-xl p-3.5 transition-colors ${
            statusFilter === 'Lunas' ? 'border-emerald-600' : 'border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Sudah Lunas / Terbayar</div>
          <div className="text-base font-bold text-emerald-900 font-mono tabular-nums mt-0.5">
            {formatRp(metrics.totalPaid)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{metrics.paidCount} tagihan lunas</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Belum dibayar')}
          className={`text-left bg-white border rounded-xl p-3.5 transition-colors ${
            statusFilter === 'Belum dibayar' ? 'border-rose-600' : 'border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Sisa Belum Dibayar</div>
          <div className="text-base font-bold text-rose-900 font-mono tabular-nums mt-0.5">
            {formatRp(metrics.totalRemaining)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{metrics.unpaidCount} tagihan belum lunas</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Terlambat')}
          className={`text-left bg-white border rounded-xl p-3.5 transition-colors ${
            statusFilter === 'Terlambat' ? 'border-amber-600' : 'border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Tagihan Terlambat</div>
          <div className="text-base font-bold text-amber-950 font-mono tabular-nums mt-0.5">
            {formatRp(metrics.overdueRemaining)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{metrics.overdueCount} melewati jatuh tempo</div>
        </button>
      </div>

      {/* PANEL TEMPLATE & CONTOH UPLOAD */}
      {showSampleForm && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-blue-950 flex items-center gap-1.5">
                <Info className="w-4 h-4 text-blue-700" />
                Panduan Format Kolom Upload Tagihan BayarInternet
              </h3>
              <p className="text-xs text-blue-800 mt-0.5">
                Pastikan kolom <strong>Nama Pelanggan</strong> atau <strong>Nomor HP</strong> sesuai data di menu Pelanggan &amp; Kelompok, dan format Periode menggunakan <span className="font-mono">YYYY-MM</span>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportToExcel(SAMPLE_INVOICE_IMPORT_ROWS, 'template-upload-tagihan.xlsx', 'Tagihan')}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 text-blue-900 rounded-lg hover:bg-blue-50 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Template Excel
              </button>
              <button
                type="button"
                onClick={() => exportToCsv(SAMPLE_INVOICE_IMPORT_ROWS, 'template-upload-tagihan.csv')}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 text-blue-900 rounded-lg hover:bg-blue-50 inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Template CSV
              </button>
              <button
                type="button"
                onClick={() => setShowSampleForm(false)}
                className="p-1 text-blue-800 hover:text-blue-950"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto bg-white border border-blue-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                <tr>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Nomor Invoice</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Nama Pelanggan</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Nomor HP</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Periode Tagihan</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">Nominal Tagihan</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Tanggal Penerbitan</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Jatuh Tempo</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Status Pembayaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {SAMPLE_INVOICE_IMPORT_ROWS.map((row) => (
                  <tr key={row['Nomor Invoice']}>
                    <td className="py-2 px-3 font-mono">{row['Nomor Invoice']}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{row['Nama Pelanggan']}</td>
                    <td className="py-2 px-3 font-mono">{row['Nomor HP']}</td>
                    <td className="py-2 px-3 font-mono">{row['Periode Tagihan']}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{row['Nominal Tagihan']}</td>
                    <td className="py-2 px-3 font-mono">{row['Tanggal Penerbitan']}</td>
                    <td className="py-2 px-3 font-mono">{row['Jatuh Tempo']}</td>
                    <td className="py-2 px-3">{row['Status Pembayaran']}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PREVIEW VALIDASI UPLOAD */}
      {importPreview && (
        <div className="bg-white border border-slate-300 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pratinjau & Validasi File Tagihan</h3>
              <p className="text-xs text-slate-500">
                Total {importPreview.total} baris · Valid: <strong className="text-emerald-700">{importPreview.validCount}</strong> · Perlu Perbaikan:{' '}
                <strong className="text-rose-700">{importPreview.invalidCount}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {importPreview.invalidCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setPreviewOnlyErrors((v) => !v)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                      previewOnlyErrors
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {previewOnlyErrors
                      ? `Tampilkan Semua (${importPreview.total})`
                      : `Hanya Error (${importPreview.invalidCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportErrorRows}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-50 border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Baris Error
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setPreviewOnlyErrors(false);
                }}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCommitImport}
                disabled={importPreview.validCount === 0 || committingImport}
                className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
              >
                {committingImport ? 'Menyimpan...' : `Simpan ${importPreview.validCount} Tagihan Valid`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2 px-3">Baris</th>
                  <th className="py-2 px-3">No. Invoice</th>
                  <th className="py-2 px-3">Pelanggan</th>
                  <th className="py-2 px-3">Periode</th>
                  <th className="py-2 px-3 text-right">Nominal</th>
                  <th className="py-2 px-3">Status Validasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((r: any) => (
                  <tr key={r.rowIndex} className={r.valid ? '' : 'bg-rose-50/40'}>
                    <td className="py-2 px-3 font-mono">{r.rowIndex}</td>
                    <td className="py-2 px-3 font-mono">{r.invoice_number}</td>
                    <td className="py-2 px-3">{r.customer_name || r.customer_code}</td>
                    <td className="py-2 px-3">{formatBillingPeriodID(r.billing_period)}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRp(r.amount)}</td>
                    <td className="py-2 px-3">
                      {r.valid ? (
                        <span className="text-emerald-700 font-medium">Siap Disimpan</span>
                      ) : (
                        <span className="text-red-700">{r.errors.join('; ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FILTER & TABEL TAGIHAN BAYARINTERNET */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[220px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. invoice, nama, HP, kode..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center gap-1">
              <input
                type="month"
                value={periodFilter === 'ALL' ? '' : periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value || 'ALL')}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
                title="Filter bulan tagihan"
              />
              {periodFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setPeriodFilter('ALL')}
                  className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                >
                  Semua Bulan
                </button>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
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
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Kelompok</option>
              {customerGroups.map((g: any) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canManageInvoices && (
              <button
                type="button"
                disabled={syncingOverdue}
                onClick={handleSyncOverdue}
                className="px-2.5 py-1.5 text-xs font-medium bg-amber-50 border border-amber-200 rounded-lg text-amber-800 hover:bg-amber-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Clock className="w-3.5 h-3.5" />
                {syncingOverdue ? 'Memproses...' : 'Perbarui Terlambat'}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportToExcel(
                  invoices.map((i) => ({
                    'Nomor Invoice': i.invoice_number,
                    'Nama Pelanggan': i.customer_name_snapshot,
                    'Nomor HP': i.customer_phone || '',
                    Kelompok: i.group_name || '-',
                    'Bulan Tagihan': formatBillingPeriodID(i.billing_period),
                    'Periode Kode': i.billing_period,
                    'Nominal Tagihan': i.amount,
                    'Tanggal Penerbitan': i.issue_date,
                    'Jatuh Tempo': i.due_date,
                    Dibayar: i.paid_amount,
                    'Sisa Tagihan': i.remaining_amount,
                    Status: i.status,
                  })),
                  'tagihan-bayarinternet.xlsx',
                  'Tagihan',
                )
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="bg-slate-900 text-white rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">{selectedIds.length} tagihan dipilih</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    selectedInvoices.map((i) => ({
                      'Nomor Invoice': i.invoice_number,
                      'Nama Pelanggan': i.customer_name_snapshot,
                      'Nomor HP': i.customer_phone || '',
                      'Bulan Tagihan': formatBillingPeriodID(i.billing_period),
                      'Nominal Tagihan': i.amount,
                      Dibayar: i.paid_amount,
                      'Sisa Tagihan': i.remaining_amount,
                      Status: i.status,
                    })),
                    'tagihan-terpilih.xlsx',
                    'Tagihan Terpilih',
                  )
                }
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-md font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Terpilih
              </button>
              {canManageInvoices &&
                (!bulkCancelConfirm ? (
                  <button
                    type="button"
                    onClick={() => setBulkCancelConfirm(true)}
                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-md font-medium whitespace-nowrap"
                  >
                    Batalkan Terpilih
                  </button>
                ) : (
                  <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500 rounded-md px-2 py-0.5">
                    <span className="text-[11px] text-rose-100">Yakin batalkan?</span>
                    <button
                      type="button"
                      disabled={bulkCancelling}
                      onClick={handleBulkCancel}
                      className="px-2 py-0.5 bg-rose-600 text-white rounded text-[11px] font-semibold hover:bg-rose-500"
                    >
                      {bulkCancelling ? '...' : 'Ya'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkCancelConfirm(false)}
                      className="px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-white"
                    >
                      Tidak
                    </button>
                  </div>
                ))}
              {canManageInvoices &&
                (!bulkDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBulkCancelConfirm(false);
                      setBulkDeleteConfirm(true);
                    }}
                    className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white rounded-md font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Terpilih
                  </button>
                ) : (
                  <div className="flex items-center gap-1 bg-red-950/90 border border-red-500 rounded-md px-2 py-0.5">
                    <span className="text-[11px] text-red-100">Hapus {selectedIds.length} tagihan?</span>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={handleBulkDelete}
                      className="px-2 py-0.5 bg-red-600 text-white rounded text-[11px] font-semibold hover:bg-red-500"
                    >
                      {bulkDeleting ? '...' : 'Ya'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkDeleteConfirm(false)}
                      className="px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-white"
                    >
                      Tidak
                    </button>
                  </div>
                ))}
              <button
                type="button"
                onClick={() => {
                  setSelectedIds([]);
                  setBulkCancelConfirm(false);
                  setBulkDeleteConfirm(false);
                }}
                className="px-2 py-1 text-slate-300 hover:text-white whitespace-nowrap"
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
                    aria-label="Pilih semua di halaman ini"
                    checked={pagedInvoices.length > 0 && pagedInvoices.every((i) => selectedIds.includes(i.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((prev) => Array.from(new Set([...prev, ...pagedInvoices.map((i) => i.id)])));
                      } else {
                        const pageSet = new Set(pagedInvoices.map((i) => i.id));
                        setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
                      }
                    }}
                    className="rounded border-slate-300"
                  />
                </th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">No. Invoice</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Pelanggan</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Periode</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Terbit / Jatuh Tempo</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Nominal</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Terbayar</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Sisa</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedInvoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400">
                    Belum ada data tagihan sesuai filter ini. Upload file Excel / CSV tagihan BayarInternet di atas.
                  </td>
                </tr>
              ) : (
                pagedInvoices.map((inv) => {
                  const isSelected = selectedIds.includes(inv.id);
                  const isUnpaid = Number(inv.remaining_amount || 0) > 0 && inv.status !== 'Dibatalkan';
                  const isEditable = canManageInvoices && Number(inv.paid_amount || 0) === 0 && inv.status !== 'Dibatalkan';
                  const isDeletable = canManageInvoices && Number(inv.paid_amount || 0) === 0;
                  const confirmingThis = cancelConfirmId === inv.id;
                  const confirmingDeleteThis = deleteConfirmId === inv.id;

                  return (
                    <tr key={inv.id} className={isSelected ? 'bg-sky-50/50' : 'hover:bg-slate-50'}>
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedIds((prev) => Array.from(new Set([...prev, inv.id])));
                            } else {
                              setSelectedIds((prev) => prev.filter((id) => id !== inv.id));
                            }
                          }}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="py-2 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {inv.invoice_number}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-900">{inv.customer_name_snapshot}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono">
                            {inv.customer_phone || formatOptionalCustCode(inv.customer_code) || '-'}
                          </span>
                          {inv.group_name ? ` · ${inv.group_name}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{formatBillingPeriodID(inv.billing_period)}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{inv.billing_period}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateID(inv.issue_date)} · {formatDateID(inv.due_date)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRp(inv.amount)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatRp(inv.paid_amount)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                        {formatRp(inv.remaining_amount)}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            inv.status === 'Lunas'
                              ? 'text-emerald-700'
                              : inv.status === 'Dibayar sebagian'
                              ? 'text-amber-700'
                              : inv.status === 'Dibatalkan'
                              ? 'text-slate-400'
                              : 'text-rose-700'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {isUnpaid && onNavigate && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate('transactions', {
                                  subTab: 'all',
                                  search: inv.invoice_number,
                                })
                              }
                              className="px-2 py-0.5 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                              title="Catat / cek pembayaran di menu Transaksi"
                            >
                              Bayar
                            </button>
                          )}
                          {isEditable && !confirmingThis && (
                            <button
                              type="button"
                              onClick={() => openEditInvoice(inv)}
                              className="px-1.5 py-0.5 text-[11px] border border-slate-200 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-0.5"
                              title="Edit Tagihan"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {isEditable &&
                            (!confirmingThis ? (
                              <button
                                type="button"
                                onClick={() => setCancelConfirmId(inv.id)}
                                className="text-red-600 hover:underline text-[11px] px-1"
                              >
                                Batalkan
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 text-[11px]">
                                <span className="text-rose-800">Batalkan?</span>
                                <button
                                  type="button"
                                  disabled={cancellingId === inv.id}
                                  onClick={() => handleCancelInvoice(inv.id)}
                                  className="px-1.5 py-0.5 bg-rose-600 text-white rounded font-medium hover:bg-rose-700"
                                >
                                  {cancellingId === inv.id ? '...' : 'Ya'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelConfirmId(null)}
                                  className="text-slate-600 hover:text-slate-900 px-1"
                                >
                                  Tidak
                                </button>
                              </span>
                            ))}
                          {isDeletable && !confirmingThis &&
                            (!confirmingDeleteThis ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelConfirmId(null);
                                  setDeleteConfirmId(inv.id);
                                }}
                                title="Hapus Tagihan Permanen"
                                className="p-1 text-rose-600 hover:text-rose-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 text-[11px]">
                                <span className="text-rose-800">Hapus?</span>
                                <button
                                  type="button"
                                  disabled={deletingId === inv.id}
                                  onClick={() => handleDeleteInvoice(inv)}
                                  className="px-1.5 py-0.5 bg-rose-700 text-white rounded font-medium hover:bg-rose-800"
                                >
                                  {deletingId === inv.id ? '...' : 'Ya'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(null)}
                                  className="text-slate-600 hover:text-slate-900 px-1"
                                >
                                  Tidak
                                </button>
                              </span>
                            ))}
                          {!isUnpaid && !isEditable && !isDeletable && <span className="text-slate-300">-</span>}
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
          total={invoices.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* MODAL CATAT TAGIHAN SATUAN */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Catat Tagihan BayarInternet Satuan</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInvoice} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Invoice</label>
                  <input
                    type="text"
                    required
                    value={invForm.invoice_number}
                    onChange={(e) => setInvForm({ ...invForm, invoice_number: e.target.value })}
                    placeholder="INV-202612-001"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Periode Tagihan</label>
                  <input
                    type="month"
                    required
                    value={invForm.billing_period}
                    onChange={(e) => setInvForm({ ...invForm, billing_period: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pelanggan</label>
                <SearchableCustomerSelect
                  customers={customers}
                  value={invForm.customer_id}
                  required
                  onChange={(cid) => {
                    const c = customers.find((x) => String(x.id) === cid);
                    setInvForm({
                      ...invForm,
                      customer_id: cid,
                      amount: c && c.package_price ? String(c.package_price) : invForm.amount,
                    });
                  }}
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={invForm.amount}
                    onChange={(e) => setInvForm({ ...invForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tgl Penerbitan</label>
                  <input
                    type="date"
                    required
                    value={invForm.issue_date}
                    onChange={(e) => {
                      const nextIssue = e.target.value;
                      setInvForm({
                        ...invForm,
                        issue_date: nextIssue,
                        due_date: nextIssue ? addDaysISO(nextIssue, dueDays) : invForm.due_date,
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jatuh Tempo</label>
                  <input
                    type="date"
                    required
                    value={invForm.due_date}
                    onChange={(e) => setInvForm({ ...invForm, due_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={invForm.notes}
                  onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })}
                  placeholder="Contoh: Penyesuaian tagihan billing"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingInv}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
                >
                  {submittingInv ? 'Menyimpan...' : 'Simpan Tagihan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT TAGIHAN BELUM DIBAYAR */}
      {editingInvoice && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Edit Tagihan Belum Dibayar</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pelanggan: <strong className="text-slate-800">{editingInvoice.customer_name_snapshot}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInvoice(null)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-[11px] text-blue-900">
              Mengubah nominal, nomor invoice, atau periode tagihan akan membalik dan memperbarui jurnal piutang (1110 / 2104) secara otomatis.
            </div>
            <form onSubmit={handleSaveEditInvoice} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Invoice</label>
                  <input
                    type="text"
                    required
                    value={editForm.invoice_number}
                    onChange={(e) => setEditForm({ ...editForm, invoice_number: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Periode Tagihan</label>
                  <input
                    type="month"
                    required
                    value={editForm.billing_period}
                    onChange={(e) => setEditForm({ ...editForm, billing_period: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editForm.amount}
                    onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tgl Penerbitan</label>
                  <input
                    type="date"
                    required
                    value={editForm.issue_date}
                    onChange={(e) => setEditForm({ ...editForm, issue_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jatuh Tempo</label>
                  <input
                    type="date"
                    required
                    value={editForm.due_date}
                    onChange={(e) => setEditForm({ ...editForm, due_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingInvoice(null)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
