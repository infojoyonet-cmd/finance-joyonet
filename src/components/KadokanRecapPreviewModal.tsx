import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, FileText, X } from 'lucide-react';
import { formatDateID, formatRp, getJakartaTodayYmd } from '../lib/api.ts';
import { KadokanInternalPdfParams, KadokanRecapPdfParams } from '../lib/pdfReports.ts';

interface KadokanRecapPreviewModalProps {
  mode: 'kadokan' | 'internal';
  onChangeMode: (next: 'kadokan' | 'internal') => void;
  onClose: () => void;
  onDownload: (mode: 'kadokan' | 'internal') => void;
  kadokanData: KadokanRecapPdfParams;
  internalData: KadokanInternalPdfParams;
}

export default function KadokanRecapPreviewModal({
  mode,
  onChangeMode,
  onClose,
  onDownload,
  kadokanData,
  internalData,
}: KadokanRecapPreviewModalProps) {
  const [justDownloaded, setJustDownloaded] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setJustDownloaded(false);
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = 0;
    }
  }, [mode]);

  const activeData = mode === 'kadokan' ? kadokanData : internalData;
  const companyName = (activeData.companyName || 'Perwira Media ISP').trim();
  const companySub = [activeData.companyAddress, activeData.companyPhone].filter(Boolean).join(' · ');
  const slug = String(activeData.kadokanName || 'kompensasi').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
  const filename =
    mode === 'kadokan'
      ? `pembayaran-fee-kompensasi-${slug}-${activeData.periodSlug}.pdf`
      : `rekap-internal-fee-kompensasi-${slug}-${activeData.periodSlug}.pdf`;

  const sortedKadokanCustomers = [...kadokanData.customers].sort((a, b) => {
    if (Boolean(a.is_paid) !== Boolean(b.is_paid)) return a.is_paid ? -1 : 1;
    return String(a.name || '').localeCompare(String(b.name || ''), 'id');
  });

  const handleDownloadClick = () => {
    onDownload(mode);
    setJustDownloaded(true);
    window.setTimeout(() => setJustDownloaded(false), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-[1px] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Preview Hasil Rekap PDF"
    >
      {/* Top Preview Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">
              Preview Hasil Rekap PDF
            </div>
            <div className="text-[11px] text-slate-500 font-mono truncate">{filename}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeMode('kadokan')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'kadokan'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pembayaran Fee Kompensasi
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('internal')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'internal'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Internal
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
          >
            Kembali / Edit
          </button>

          <button
            type="button"
            onClick={handleDownloadClick}
            className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 inline-flex items-center gap-1.5 shadow-sm"
          >
            {justDownloaded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                PDF Diunduh
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
            aria-label="Tutup preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Paper Preview Area */}
      <div ref={scrollAreaRef} className="flex-1 overflow-y-auto bg-slate-200/90 p-3 sm:p-6 md:p-8">
        <div className="max-w-[820px] mx-auto bg-white border border-slate-300 shadow-xl rounded-sm p-6 sm:p-10 text-slate-900">
          {/* Letterhead */}
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b-2 border-slate-900">
            <div>
              <div className="text-sm font-bold tracking-wide text-slate-900 uppercase">
                {companyName}
              </div>
              {companySub && <div className="text-[11px] text-slate-500 mt-0.5">{companySub}</div>}
            </div>
            <div className="text-[11px] text-slate-500">
              Tanggal Cetak: {formatDateID(getJakartaTodayYmd())}
            </div>
          </div>
          <div className="border-b border-slate-300 mt-0.5 mb-5" />

          {mode === 'kadokan' ? (
            <>
              {/* Title */}
              <div className="text-center mb-5">
                <h2 className="text-base sm:text-lg font-bold tracking-wide text-slate-900">
                  PEMBAYARAN FEE KOMPENSASI
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Periode Bulan: {kadokanData.periodLabel}
                </p>
              </div>

              {/* Metadata Box */}
              <div className="bg-slate-50 border border-slate-300 rounded px-4 py-3 text-xs space-y-1.5 mb-4">
                <div className="flex gap-2">
                  <span className="w-36 font-semibold text-slate-700 shrink-0">Kadokan / Wilayah</span>
                  <span className="text-slate-900">: {kadokanData.kadokanName}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-36 font-semibold text-slate-700 shrink-0">Rekap Bulan</span>
                  <span className="text-slate-900">: {kadokanData.periodLabel}</span>
                </div>
                {kadokanData.recipientBankInfo?.trim() && (
                  <div className="flex gap-2">
                    <span className="w-36 font-semibold text-slate-700 shrink-0">Nama &amp; Rekening</span>
                    <span className="text-slate-900">: {kadokanData.recipientBankInfo.trim()}</span>
                  </div>
                )}
                {kadokanData.feeSentDate?.trim() && (
                  <div className="flex gap-2">
                    <span className="w-36 font-semibold text-slate-700 shrink-0">Tgl. Pengiriman Fee</span>
                    <span className="text-slate-900">: {formatDateID(kadokanData.feeSentDate.trim())}</span>
                  </div>
                )}
                {kadokanData.recapNote.trim() && (
                  <div className="flex gap-2">
                    <span className="w-36 font-semibold text-slate-700 shrink-0">Keterangan</span>
                    <span className="text-slate-900">: {kadokanData.recapNote.trim()}</span>
                  </div>
                )}
              </div>

              {/* 4 Summary Boxes */}
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 mb-5">
                <div className="sm:col-span-2 bg-slate-100 border border-slate-300 rounded px-3 py-2.5">
                  <div className="text-[10px] text-slate-600">Total Pelanggan</div>
                  <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                    {kadokanData.totalCustomers}
                  </div>
                </div>
                <div className="sm:col-span-2 bg-rose-50 border border-rose-200 rounded px-3 py-2.5">
                  <div className="text-[10px] text-slate-600">Belum Bayar</div>
                  <div className="text-sm font-bold text-rose-700 mt-1 tabular-nums">
                    {kadokanData.unpaidCustomersCount}
                  </div>
                </div>
                <div className="sm:col-span-2 bg-emerald-50 border border-emerald-200 rounded px-3 py-2.5">
                  <div className="text-[10px] text-slate-600">Sudah Bayar</div>
                  <div className="text-sm font-bold text-emerald-700 mt-1 tabular-nums">
                    {kadokanData.paidCustomersCount}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-6 bg-amber-50 border border-amber-200 rounded px-3 py-2.5">
                  <div className="text-[10px] text-slate-600">Rincian Fee Dibayarkan</div>
                  <div className="text-sm font-bold text-amber-800 mt-1 font-mono tabular-nums">
                    {kadokanData.paidCustomersCount} x {formatRp(kadokanData.feePerCustomer)} ={' '}
                    {formatRp(kadokanData.totalFee)}
                  </div>
                </div>
              </div>

              {/* Customers Table (No Invoice Nominal) */}
              <div className="border border-slate-200 rounded overflow-hidden mb-8">
                <table data-no-zebra="true" className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#0f172a] text-white text-left">
                      <th className="py-2 px-2.5 text-center w-12 font-semibold border-r border-slate-700">
                        No
                      </th>
                      <th className="py-2 px-3 font-semibold border-r border-slate-700">
                        Nama Pelanggan
                      </th>
                      <th className="py-2 px-3 text-center w-32 font-semibold border-r border-slate-700">
                        Status
                      </th>
                      <th className="py-2 px-3 font-semibold">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedKadokanCustomers.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500">
                          Belum ada pelanggan dalam kelompok ini.
                        </td>
                      </tr>
                    ) : (
                      sortedKadokanCustomers.map((c, idx) => (
                        <tr
                          key={`${c.name}-${idx}`}
                          className={idx % 2 === 1 ? 'bg-slate-50 border-t border-slate-200' : 'bg-white border-t border-slate-200'}
                        >
                          <td className="py-2 px-2.5 text-center text-slate-700 border-r border-slate-200 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 font-semibold text-slate-900 border-r border-slate-200">
                            {c.name}
                          </td>
                          <td
                            className={`py-2 px-3 text-center font-bold border-r border-slate-200 ${
                              c.is_paid ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {c.is_paid ? 'Sudah Bayar' : 'Belum Bayar'}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{c.note || ''}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-2 gap-8 pt-2 pb-6 text-xs text-slate-600">
                <div className="text-center max-w-[210px] mx-auto w-full">
                  <div>Disiapkan oleh,</div>
                  <div className="h-14 border-b border-slate-400 mt-2" />
                  <div className="text-[11px] mt-1.5 text-slate-700">{companyName}</div>
                </div>
                <div className="text-center max-w-[210px] mx-auto w-full">
                  <div>Diterima oleh (Ketua Kadokan),</div>
                  <div className="h-14 border-b border-slate-400 mt-2" />
                  <div className="text-[11px] mt-1.5 text-slate-700">{kadokanData.kadokanName}</div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                <span>
                  PEMBAYARAN FEE KOMPENSASI — {kadokanData.kadokanName} ({kadokanData.periodLabel})
                </span>
                <span>Preview Laporan A4</span>
              </div>
            </>
          ) : (
            <>
              {/* Internal Report Title */}
              <div className="text-center mb-5">
                <h2 className="text-base sm:text-lg font-bold tracking-wide text-slate-900">
                  REKAP INTERNAL PEMBAYARAN FEE KOMPENSASI
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {internalData.kadokanName} · Periode: {internalData.periodLabel}
                </p>
              </div>

              {/* Internal Summary Grid */}
              <div className="border border-slate-300 rounded overflow-hidden mb-6">
                <table data-no-zebra="true" className="w-full text-xs border-collapse">
                  <tbody>
                    <tr className="border-b border-slate-200">
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 w-[24%] border-r border-slate-200">
                        Total Pelanggan
                      </td>
                      <td className="py-2 px-3 w-[26%] border-r border-slate-200">
                        {internalData.totalCustomers} ({internalData.paidCustomersCount} Lunas /{' '}
                        {internalData.unpaidCustomersCount} Belum)
                      </td>
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 w-[24%] border-r border-slate-200">
                        Nominal Tagihan Bruto
                      </td>
                      <td className="py-2 px-3 text-right font-bold font-mono tabular-nums w-[26%]">
                        {formatRp(internalData.totalBilled)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Sudah Dibayar Pelanggan
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums border-r border-slate-200">
                        {formatRp(internalData.totalPaid)}
                      </td>
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Belum Dibayar Pelanggan
                      </td>
                      <td className="py-2 px-3 text-right font-bold font-mono tabular-nums">
                        {formatRp(internalData.totalUnpaid)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Potongan Fee ({internalData.paidCustomersCount} × {formatRp(internalData.feePerCustomer)})
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums border-r border-slate-200">
                        {formatRp(internalData.totalFee)}
                      </td>
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Admin Transfer Tercatat
                      </td>
                      <td className="py-2 px-3 text-right font-bold font-mono tabular-nums">
                        {formatRp(internalData.paidAdminFeeAmount)}
                      </td>
                    </tr>
                    <tr
                      className={
                        internalData.recipientBankInfo?.trim() ||
                        internalData.feeSentDate?.trim() ||
                        internalData.recapNote.trim()
                          ? 'border-b border-slate-200'
                          : ''
                      }
                    >
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Fee Sudah Dicatat/Dibayar
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums border-r border-slate-200">
                        {formatRp(internalData.paidFeeAmount)}
                      </td>
                      <td className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 border-r border-slate-200">
                        Netto Internal (Setelah Fee)
                      </td>
                      <td className="py-2 px-3 text-right font-bold font-mono tabular-nums text-emerald-800">
                        {formatRp(internalData.netRevenue)}
                      </td>
                    </tr>
                    {internalData.recipientBankInfo?.trim() && (
                      <tr
                        className={
                          internalData.feeSentDate?.trim() || internalData.recapNote.trim()
                            ? 'border-b border-slate-200'
                            : ''
                        }
                      >
                        <td className="py-2 px-3 bg-slate-100 font-semibold text-slate-700 border-r border-slate-200">
                          Nama &amp; Rekening
                        </td>
                        <td colSpan={3} className="py-2 px-3 text-slate-900">
                          {internalData.recipientBankInfo.trim()}
                        </td>
                      </tr>
                    )}
                    {internalData.feeSentDate?.trim() && (
                      <tr className={internalData.recapNote.trim() ? 'border-b border-slate-200' : ''}>
                        <td className="py-2 px-3 bg-slate-100 font-semibold text-slate-700 border-r border-slate-200">
                          Tgl. Pengiriman Fee
                        </td>
                        <td colSpan={3} className="py-2 px-3 text-slate-900">
                          {formatDateID(internalData.feeSentDate.trim())}
                        </td>
                      </tr>
                    )}
                    {internalData.recapNote.trim() && (
                      <tr>
                        <td className="py-2 px-3 bg-slate-100 font-semibold text-slate-700 border-r border-slate-200">
                          Keterangan
                        </td>
                        <td colSpan={3} className="py-2 px-3 text-slate-900">
                          {internalData.recapNote.trim()}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Internal Customer Breakdown */}
              <div className="text-xs font-bold text-slate-900 mb-2">
                Rincian Pelanggan &amp; Potongan Fee
              </div>
              <div className="border border-slate-200 rounded overflow-x-auto mb-6">
                <table data-no-zebra="true" className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-[#0f172a] text-white text-left">
                      <th className="py-2 px-2 text-center border-r border-slate-700">No</th>
                      <th className="py-2 px-2.5 border-r border-slate-700">Nama Pelanggan</th>
                      <th className="py-2 px-2 text-center border-r border-slate-700">Status</th>
                      <th className="py-2 px-2 text-right border-r border-slate-700">Tagihan</th>
                      <th className="py-2 px-2 text-right border-r border-slate-700">Terbayar</th>
                      <th className="py-2 px-2 text-right border-r border-slate-700">Fee</th>
                      <th className="py-2 px-2 text-right border-r border-slate-700">Netto</th>
                      <th className="py-2 px-2.5">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {internalData.customers.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-slate-500">
                          Belum ada pelanggan dalam kelompok ini.
                        </td>
                      </tr>
                    ) : (
                      internalData.customers.map((c, idx) => {
                        const feeDed = c.is_paid ? internalData.feePerCustomer : 0;
                        const paidAmt = Number(c.total_paid || 0);
                        return (
                          <tr
                            key={`${c.name}-${idx}`}
                            className={idx % 2 === 1 ? 'bg-slate-50 border-t border-slate-200' : 'bg-white border-t border-slate-200'}
                          >
                            <td className="py-1.5 px-2 text-center border-r border-slate-200 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-1.5 px-2.5 font-semibold text-slate-900 border-r border-slate-200">
                              {c.name}
                            </td>
                            <td
                              className={`py-1.5 px-2 text-center font-bold border-r border-slate-200 ${
                                c.is_paid ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {c.is_paid ? 'Sudah Bayar' : 'Belum Bayar'}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums border-r border-slate-200">
                              {formatRp(c.total_billed || 0)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums border-r border-slate-200">
                              {formatRp(paidAmt)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-amber-800 border-r border-slate-200">
                              {feeDed > 0 ? `-${formatRp(feeDed)}` : '-'}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold border-r border-slate-200">
                              {formatRp(paidAmt - feeDed)}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-700">{c.note || ''}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Payouts History */}
              {internalData.payouts.length > 0 && (
                <div className="mb-6">
                  <div className="text-xs font-bold text-slate-900 mb-2">
                    Riwayat Pencatatan Fee &amp; Admin Transfer (Pengeluaran &amp; Jurnal)
                  </div>
                  <div className="border border-slate-200 rounded overflow-x-auto">
                    <table data-no-zebra="true" className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#334155] text-white text-left">
                          <th className="py-1.5 px-2 border-r border-slate-600">Tanggal</th>
                          <th className="py-1.5 px-2 border-r border-slate-600">No. Pengeluaran</th>
                          <th className="py-1.5 px-2 border-r border-slate-600">Kas/Bank</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-600">Fee</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-600">Admin Tf</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-600">Total Keluar</th>
                          <th className="py-1.5 px-2 border-r border-slate-600">Penerima</th>
                          <th className="py-1.5 px-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {internalData.payouts.map((p, idx) => {
                          const feeVal = Number(p.total_fee_amount || 0);
                          const admVal = Number(p.admin_fee || 0);
                          return (
                            <tr key={`${p.expense_number}-${idx}`} className="border-t border-slate-200">
                              <td className="py-1.5 px-2 border-r border-slate-200 whitespace-nowrap">
                                {formatDateID(p.payment_date)}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 font-mono">
                                <div>{p.expense_number}</div>
                                <div className="text-[10px] text-slate-500">({p.journal_number})</div>
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200">
                                {p.source_coa_code} {p.source_coa_name}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums border-r border-slate-200">
                                {formatRp(feeVal)}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums border-r border-slate-200">
                                {formatRp(admVal)}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold border-r border-slate-200">
                                {formatRp(feeVal + admVal)}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200">
                                {p.recipient_name || '-'}
                              </td>
                              <td className="py-1.5 px-2">{p.expense_status}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                <span>
                  REKAP INTERNAL FEE KOMPENSASI — {internalData.kadokanName} ({internalData.periodLabel})
                </span>
                <span>Preview Laporan A4</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
