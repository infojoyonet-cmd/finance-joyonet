import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, fileToDataUrl, formatRp, getJakartaTodayYmd } from '../lib/api.ts';

export type AiEntryType = 'PENGELUARAN' | 'PEMASUKAN_UMUM' | 'PEMBAYARAN_PELANGGAN';

export interface AiParsedDraftItem {
  entry_type: AiEntryType;
  description: string;
  amount: number;
  transaction_date: string;
  payment_status: 'LUNAS' | 'BELUM_DIBAYAR';
  due_date: string;
  party_name: string;
  cash_coa_id: number | null;
  category_id: number | null;
  target_coa_id: number | null;
  customer_id: number | null;
  invoice_ids: number[];
  payment_method_id: number | null;
  reference_number: string;
  notes: string;
  confidence_note: string;
}

interface EntryOptionsData {
  cashCoas: Array<{ id: number; code: string; name: string }>;
  revenueCoas: Array<{ id: number; code: string; name: string; category: string }>;
  expenseCategories: Array<{
    id: number;
    name: string;
    default_coa_id: number;
    is_fixed_asset: number;
    coa_code: string;
    coa_name: string;
  }>;
  manualMethods: Array<{ id: number; code: string; name: string }>;
  customers: Array<{ id: number; customer_code: string; name: string; phone: string }>;
}

interface AiTransactionInputModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (summaryText: string) => void;
}

const QUICK_EXAMPLES = [
  'Bayar listrik kantor 350rb dari BCA',
  'Pasang baru Budi Santoso 250rb masuk kas tunai',
  'Beli kabel FO 1,2jt belum dibayar ke Vendor Jaya',
  'Bayar bensin teknisi 60rb tunai dan makan siang 45rb tunai',
];

export default function AiTransactionInputModal({ open, onClose, onSuccess }: AiTransactionInputModalProps) {
  const [options, setOptions] = useState<EntryOptionsData | null>(null);
  const [loadingOpts, setLoadingOpts] = useState(false);

  const [inputText, setInputText] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [imageFilename, setImageFilename] = useState('');

  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [aiMeta, setAiMeta] = useState<{ provider: string; model: string } | null>(null);
  const [draftItems, setDraftItems] = useState<AiParsedDraftItem[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setLoadingOpts(true);
    apiFetch<EntryOptionsData>('/api/ai/entry-options')
      .then((res) => setOptions(res))
      .catch((err) => setErrorMsg(err?.message || 'Gagal memuat referensi akun pembukuan.'))
      .finally(() => setLoadingOpts(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !parsing && !committing) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, parsing, committing, onClose]);

  const totals = useMemo(() => {
    let expenseTotal = 0;
    let incomeTotal = 0;
    let customerPayTotal = 0;
    for (const item of draftItems) {
      const amt = Number(item.amount || 0);
      if (item.entry_type === 'PENGELUARAN') expenseTotal += amt;
      else if (item.entry_type === 'PEMASUKAN_UMUM') incomeTotal += amt;
      else customerPayTotal += amt;
    }
    return { expenseTotal, incomeTotal, customerPayTotal };
  }, [draftItems]);

  if (!open) return null;

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Ukuran foto maksimal 5 MB.');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setImageDataUrl(dataUrl);
      setImageFilename(file.name);
      setErrorMsg('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal membaca file foto.');
    }
  };

  const handleParse = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() && !imageDataUrl) {
      setErrorMsg('Tulis keterangan transaksi atau unggah foto nota/bukti transfer terlebih dahulu.');
      return;
    }
    setParsing(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ items: AiParsedDraftItem[]; provider: string; model: string }>(
        '/api/ai/parse-transaction',
        {
          method: 'POST',
          body: JSON.stringify({
            text: inputText,
            image_data_url: imageDataUrl || undefined,
          }),
        },
      );
      setDraftItems(Array.isArray(res.items) ? res.items : []);
      setAiMeta({ provider: res.provider, model: res.model });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menganalisis transaksi.');
    } finally {
      setParsing(false);
    }
  };

  const updateItem = (idx: number, patch: Partial<AiParsedDraftItem>) => {
    setDraftItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        if (patch.entry_type && patch.entry_type !== item.entry_type && options) {
          if (patch.entry_type === 'PENGELUARAN') {
            next.category_id = next.category_id ?? options.expenseCategories[0]?.id ?? null;
            next.cash_coa_id = next.cash_coa_id ?? options.cashCoas[0]?.id ?? null;
          } else if (patch.entry_type === 'PEMASUKAN_UMUM') {
            next.target_coa_id = next.target_coa_id ?? options.revenueCoas[0]?.id ?? null;
            next.cash_coa_id = next.cash_coa_id ?? options.cashCoas[0]?.id ?? null;
          } else {
            next.payment_method_id = next.payment_method_id ?? options.manualMethods[0]?.id ?? null;
            next.customer_id = next.customer_id ?? options.customers[0]?.id ?? null;
          }
        }
        return next;
      }),
    );
  };

  const addEmptyItem = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        entry_type: 'PENGELUARAN',
        description: '',
        amount: 0,
        transaction_date: getJakartaTodayYmd(),
        payment_status: 'LUNAS',
        due_date: '',
        party_name: '',
        cash_coa_id: options?.cashCoas[0]?.id ?? null,
        category_id: options?.expenseCategories[0]?.id ?? null,
        target_coa_id: options?.revenueCoas[0]?.id ?? null,
        customer_id: options?.customers[0]?.id ?? null,
        invoice_ids: [],
        payment_method_id: options?.manualMethods[0]?.id ?? null,
        reference_number: '',
        notes: '',
        confidence_note: '',
      },
    ]);
  };

  const removeItem = (idx: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCommit = async () => {
    if (draftItems.length === 0) return;
    setCommitting(true);
    setErrorMsg('');
    try {
      const payloadItems = draftItems.map((it) => ({
        ...it,
        proof_filename: imageFilename || '',
        proof_data_url: imageDataUrl || '',
      }));
      const res = await apiFetch<{ ok: boolean; committed: Array<{ ref_number: string; amount: number; description: string }> }>(
        '/api/ai/commit-transactions',
        {
          method: 'POST',
          body: JSON.stringify({
            items: payloadItems,
            input_summary: inputText.trim() || (imageFilename ? `Foto nota: ${imageFilename}` : ''),
          }),
        },
      );
      const count = res.committed?.length || draftItems.length;
      const refs = (res.committed || []).map((c) => c.ref_number).join(', ');
      setInputText('');
      setImageDataUrl('');
      setImageFilename('');
      setDraftItems([]);
      setAiMeta(null);
      onSuccess(`${count} transaksi berhasil disimpan via AI (${refs}).`);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyimpan transaksi.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92dvh] flex flex-col shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-600" />
              Input Pemasukan & Pengeluaran Cepat via AI
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ketik kalimat bebas atau unggah foto nota/bukti transfer. AI mengekstrak rinciannya untuk Anda tinjau sebelum dijurnal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={parsing || committing}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg('')} className="underline font-medium shrink-0">
                Tutup
              </button>
            </div>
          )}

          {/* Step 1: Input Form */}
          <form onSubmit={handleParse} className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800">1. Masukkan Teks atau Foto Nota / Transfer</label>
              {aiMeta && (
                <span className="text-[11px] font-mono text-slate-500">
                  Dianalisa oleh {aiMeta.provider} · {aiMeta.model}
                </span>
              )}
            </div>

            <textarea
              rows={3}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Contoh: Bayar listrik kantor 350rb dari BCA, pasang baru Budi 250rb masuk kas tunai..."
              className="w-full px-3 py-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Contoh cepat:</span>
              {QUICK_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setInputText(ex)}
                  className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded-md text-slate-600 hover:bg-slate-100 text-left"
                >
                  {ex}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5 text-slate-600" />
                  {imageFilename ? 'Ganti Foto Nota/Bukti' : 'Unggah Foto Nota / Bukti'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImagePick}
                    className="hidden"
                  />
                </label>
                {imageFilename && (
                  <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] text-slate-700">
                    <span className="truncate max-w-[180px]">{imageFilename}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setImageDataUrl('');
                        setImageFilename('');
                      }}
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={parsing || loadingOpts}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {parsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {parsing ? 'Menganalisa...' : 'Analisa dengan AI'}
              </button>
            </div>
          </form>

          {/* Step 2: Editable Preview List */}
          {draftItems.length > 0 && options && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    2. Pratinjau & Edit Hasil Parsing ({draftItems.length} transaksi)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Pastikan tipe transaksi, akun Kas/Bank, dan kategori sudah tepat sebelum disimpan ke buku besar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addEmptyItem}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Baris
                </button>
              </div>

              <div className="space-y-3">
                {draftItems.map((item, idx) => (
                  <div key={idx} className="border border-slate-200 rounded-xl p-3.5 space-y-3 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-500">#{idx + 1}</span>
                        <select
                          value={item.entry_type}
                          onChange={(e) => updateItem(idx, { entry_type: e.target.value as AiEntryType })}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md border ${
                            item.entry_type === 'PENGELUARAN'
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : item.entry_type === 'PEMASUKAN_UMUM'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-sky-50 border-sky-200 text-sky-800'
                          }`}
                        >
                          <option value="PENGELUARAN">Pengeluaran / Hutang Vendor</option>
                          <option value="PEMASUKAN_UMUM">Pemasukan Umum (Non-Tagihan)</option>
                          <option value="PEMBAYARAN_PELANGGAN">Pembayaran Tagihan Pelanggan</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        title="Hapus baris ini"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Deskripsi Transaksi</label>
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => updateItem(idx, { description: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Nominal (Rp)</label>
                        <input
                          type="number"
                          min={1}
                          value={item.amount}
                          onChange={(e) => updateItem(idx, { amount: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Tanggal</label>
                        <input
                          type="date"
                          value={item.transaction_date}
                          onChange={(e) => updateItem(idx, { transaction_date: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {item.entry_type === 'PENGELUARAN' ? 'Vendor / Toko' : 'Pembayar'}
                        </label>
                        <input
                          type="text"
                          value={item.party_name}
                          onChange={(e) => updateItem(idx, { party_name: e.target.value })}
                          placeholder="Opsional"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    {item.entry_type === 'PENGELUARAN' && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Kategori Pengeluaran</label>
                          <select
                            value={item.category_id ?? ''}
                            onChange={(e) => updateItem(idx, { category_id: Number(e.target.value) || null })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {options.expenseCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.coa_code})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Status Pembayaran</label>
                          <select
                            value={item.payment_status}
                            onChange={(e) =>
                              updateItem(idx, { payment_status: e.target.value as 'LUNAS' | 'BELUM_DIBAYAR' })
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="LUNAS">Sudah Dibayar (Potong Kas/Bank)</option>
                            <option value="BELUM_DIBAYAR">Hutang Vendor (Belum Dibayar)</option>
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          {item.payment_status === 'LUNAS' ? (
                            <>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">Sumber Dana Kas/Bank</label>
                              <select
                                value={item.cash_coa_id ?? ''}
                                onChange={(e) => updateItem(idx, { cash_coa_id: Number(e.target.value) || null })}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                              >
                                {options.cashCoas.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.code} — {c.name}
                                  </option>
                                ))}
                              </select>
                            </>
                          ) : (
                            <>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">Jatuh Tempo (Opsional)</label>
                              <input
                                type="date"
                                value={item.due_date}
                                onChange={(e) => updateItem(idx, { due_date: e.target.value })}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                              />
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {item.entry_type === 'PEMASUKAN_UMUM' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Masuk ke Rekening Kas/Bank (Debit)</label>
                          <select
                            value={item.cash_coa_id ?? ''}
                            onChange={(e) => updateItem(idx, { cash_coa_id: Number(e.target.value) || null })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {options.cashCoas.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.code} — {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Akun Pendapatan / Modal (Kredit)</label>
                          <select
                            value={item.target_coa_id ?? ''}
                            onChange={(e) => updateItem(idx, { target_coa_id: Number(e.target.value) || null })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {options.revenueCoas.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.code} — {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}

                    {item.entry_type === 'PEMBAYARAN_PELANGGAN' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Pelanggan</label>
                          <select
                            value={item.customer_id ?? ''}
                            onChange={(e) => updateItem(idx, { customer_id: Number(e.target.value) || null })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="">-- Pilih Pelanggan --</option>
                            {options.customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.customer_code})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Metode Pembayaran Manual</label>
                          <select
                            value={item.payment_method_id ?? ''}
                            onChange={(e) => updateItem(idx, { payment_method_id: Number(e.target.value) || null })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {options.manualMethods.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">No. Ref Transfer (Opsional)</label>
                          <input
                            type="text"
                            value={item.reference_number}
                            onChange={(e) => updateItem(idx, { reference_number: e.target.value })}
                            placeholder="Jika transfer bank"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>
                    )}

                    {item.confidence_note && (
                      <div className="text-[11px] text-slate-500 italic">Catatan AI: {item.confidence_note}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 rounded-b-xl">
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3 tabular-nums">
            {draftItems.length > 0 ? (
              <>
                {totals.expenseTotal > 0 && (
                  <span>
                    Pengeluaran: <strong className="font-mono text-rose-700">{formatRp(totals.expenseTotal)}</strong>
                  </span>
                )}
                {totals.incomeTotal > 0 && (
                  <span>
                    Pemasukan Umum: <strong className="font-mono text-emerald-700">{formatRp(totals.incomeTotal)}</strong>
                  </span>
                )}
                {totals.customerPayTotal > 0 && (
                  <span>
                    Bayar Pelanggan: <strong className="font-mono text-sky-700">{formatRp(totals.customerPayTotal)}</strong>
                  </span>
                )}
              </>
            ) : (
              <span className="text-slate-400">Hasil ekstraksi AI akan muncul di sini untuk ditinjau.</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={parsing || committing}
              className="px-4 py-2 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-100 whitespace-nowrap"
            >
              Tutup
            </button>
            {draftItems.length > 0 && (
              <button
                type="button"
                disabled={committing}
                onClick={handleCommit}
                className="px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {committing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {committing ? 'Menyimpan...' : `Simpan ${draftItems.length} Transaksi ke Pembukuan`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
