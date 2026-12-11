import React from 'react';
import { Download, FileText, X } from 'lucide-react';

export interface ProofPreviewTarget {
  title: string;
  subtitle?: string;
  dataUrl: string;
}

interface ProofPreviewModalProps {
  proof: ProofPreviewTarget | null;
  onClose: () => void;
}

export default function ProofPreviewModal({ proof, onClose }: ProofPreviewModalProps) {
  if (!proof) return null;
  const isImage = proof.dataUrl.startsWith('data:image/');
  const isPdf = proof.dataUrl.startsWith('data:application/pdf');

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-5 space-y-4 shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{proof.title}</h3>
            {proof.subtitle && <p className="text-xs text-slate-500 mt-0.5">{proof.subtitle}</p>}
          </div>
          <div className="flex items-center gap-2">
            <a
              href={proof.dataUrl}
              download={`bukti-${Date.now()}.${isPdf ? 'pdf' : 'png'}`}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Bukti
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
              aria-label="Tutup preview bukti"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-center min-h-[280px]">
          {isImage ? (
            <img
              src={proof.dataUrl}
              alt={proof.title}
              className="max-w-full max-h-[65vh] object-contain rounded"
            />
          ) : isPdf ? (
            <iframe
              src={proof.dataUrl}
              title={proof.title}
              className="w-full h-[65vh] rounded border border-slate-200 bg-white"
            />
          ) : (
            <div className="text-center space-y-2 py-8">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-600">Preview langsung tidak tersedia untuk format lampiran ini.</p>
              <a
                href={proof.dataUrl}
                download={`lampiran-${Date.now()}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Lampiran
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
