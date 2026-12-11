import React from 'react';
import { Printer, X, CheckCircle2 } from 'lucide-react';
import {
  AppearanceConfig,
  DEFAULT_APPEARANCE_CONFIG,
  formatDateID,
  formatDateTimeID,
  formatRp,
} from '../lib/api.ts';

export interface ReceiptData {
  source: 'MANUAL' | 'TRIPAY';
  receiptNumber: string;
  paidAt: string;
  customerName: string;
  customerCode?: string;
  invoiceNumbers: string;
  methodName: string;
  grossAmount: number;
  feeAmount?: number;
  netAmount: number;
  verifiedBy?: string;
  reference?: string;
  notes?: string;
}

interface ReceiptModalProps {
  receipt: ReceiptData | null;
  appearance?: AppearanceConfig;
  onClose: () => void;
}

export default function ReceiptModal({ receipt, appearance, onClose }: ReceiptModalProps) {
  if (!receipt) return null;
  const cfg = appearance || DEFAULT_APPEARANCE_CONFIG;

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 print-only-modal">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5 print-only-modal-card shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            {cfg.company_logo_data_url && (
              <img
                src={cfg.company_logo_data_url}
                alt={cfg.company_name}
                className="w-11 h-11 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
              />
            )}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                Kuitansi Pembayaran Resmi
              </div>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">{cfg.company_name}</h3>
              {cfg.company_address && <p className="text-xs text-slate-500">{cfg.company_address}</p>}
              {cfg.company_phone && <p className="text-xs text-slate-500">Telp/WA: {cfg.company_phone}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
              aria-label="Tutup kuitansi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div>
            <div className="text-slate-500">Nomor Kuitansi</div>
            <div className="font-mono font-semibold text-slate-900 mt-0.5">{receipt.receiptNumber}</div>
          </div>
          <div>
            <div className="text-slate-500">Tanggal Pembayaran</div>
            <div className="font-mono text-slate-900 mt-0.5">
              {receipt.paidAt.includes(':') ? formatDateTimeID(receipt.paidAt) : formatDateID(receipt.paidAt)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Diterima Dari</div>
            <div className="font-semibold text-slate-900 mt-0.5">{receipt.customerName || '-'}</div>
            {receipt.customerCode && <div className="text-slate-500 font-mono">{receipt.customerCode}</div>}
          </div>
          <div>
            <div className="text-slate-500">Metode Pembayaran</div>
            <div className="font-medium text-slate-900 mt-0.5">{receipt.methodName}</div>
            {receipt.reference && <div className="text-slate-500 font-mono truncate">{receipt.reference}</div>}
          </div>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-4 py-2 border-b border-slate-100">
            <span className="text-slate-600">Nomor Invoice Terkait</span>
            <span className="font-mono font-medium text-slate-900 text-right">
              {receipt.invoiceNumbers || '-'}
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-600">Nominal Pembayaran</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {formatRp(receipt.grossAmount)}
            </span>
          </div>
          {typeof receipt.feeAmount === 'number' && receipt.feeAmount > 0 && (
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600">Biaya Layanan / Admin Gateway</span>
              <span className="font-mono text-amber-700 tabular-nums">-{formatRp(receipt.feeAmount)}</span>
            </div>
          )}
          <div className="flex items-center justify-between pt-2.5 border-t border-slate-200 text-sm">
            <span className="font-semibold text-slate-900">Dana Bersih Diterima</span>
            <span className="font-mono font-bold text-emerald-700 tabular-nums">
              {formatRp(receipt.netAmount)}
            </span>
          </div>
        </div>

        {receipt.notes && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <span className="font-medium text-slate-800">Catatan:</span> {receipt.notes}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 text-xs">
          <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
            <CheckCircle2 className="w-4 h-4" />
            <span>TERVERIFIKASI LUNAS ({receipt.source})</span>
          </div>
          {receipt.verifiedBy && (
            <div className="text-slate-500">
              Petugas: <span className="font-medium text-slate-800">{receipt.verifiedBy}</span>
            </div>
          )}
        </div>

        {cfg.receipt_footer && (
          <div className="text-center text-xs text-slate-500 pt-2 border-t border-dashed border-slate-200">
            {cfg.receipt_footer}
          </div>
        )}
      </div>
    </div>
  );
}
