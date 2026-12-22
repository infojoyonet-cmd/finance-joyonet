import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { getJakartaCurrentMonthYm } from '../lib/api.ts';

const MONTH_NAMES_FULL = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function parsePeriodList(value?: string | null): string[] {
  const raw = String(value || '').trim();
  if (!raw || raw.toUpperCase() === 'ALL') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const p = part.trim();
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p) && !seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out.sort();
}

export function formatPeriodSelectionLabel(value: string): { label: string; title: string } {
  const list = parsePeriodList(value);
  if (list.length === 0) {
    return { label: 'Pilih Bulan', title: 'Menampilkan semua bulan' };
  }
  if (list.length === 1) {
    const [y, m] = list[0].split('-');
    const name = MONTH_NAMES_FULL[Number(m) - 1] || list[0];
    return { label: `${name} ${y}`, title: `${name} ${y}` };
  }
  const fullList = list
    .map((ym) => {
      const [y, m] = ym.split('-');
      return `${MONTH_NAMES_SHORT[Number(m) - 1]} ${y}`;
    })
    .join(', ');
  if (list.length === 2) {
    const [y1, m1] = list[0].split('-');
    const [y2, m2] = list[1].split('-');
    const n1 = MONTH_NAMES_SHORT[Number(m1) - 1];
    const n2 = MONTH_NAMES_SHORT[Number(m2) - 1];
    const label = y1 === y2 ? `${n1}, ${n2} ${y1}` : `${n1} ${y1}, ${n2} ${y2}`;
    return { label, title: fullList };
  }
  return { label: `${list.length} Bulan`, title: fullList };
}

interface MultiMonthPickerProps {
  value: string;
  onChange: (nextValue: string) => void;
  currentYm?: string;
  singleOnly?: boolean;
  showAllButton?: boolean;
  align?: 'left' | 'right';
  className?: string;
  ariaLabel?: string;
}

export default function MultiMonthPicker({
  value,
  onChange,
  currentYm,
  singleOnly = false,
  showAllButton = true,
  align = 'right',
  className = '',
  ariaLabel = 'Filter periode bulan',
}: MultiMonthPickerProps) {
  const fallbackCurrentYm = useMemo(() => currentYm || getJakartaCurrentMonthYm(), [currentYm]);
  const selectedList = useMemo(() => parsePeriodList(value), [value]);
  const isAll = !singleOnly && selectedList.length === 0;

  const initialYear = useMemo(() => {
    const refYm = selectedList[selectedList.length - 1] || fallbackCurrentYm;
    return Number(refYm.slice(0, 4)) || new Date().getFullYear();
  }, [selectedList, fallbackCurrentYm]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(initialYear);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const refYm = selectedList[selectedList.length - 1] || fallbackCurrentYm;
      const yr = Number(refYm.slice(0, 4));
      if (Number.isFinite(yr)) setViewYear(yr);
    }
  }, [open, selectedList, fallbackCurrentYm]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const { label, title } = formatPeriodSelectionLabel(value);

  const handleToggleMonth = (ym: string) => {
    if (singleOnly) {
      onChange(ym);
      setOpen(false);
      return;
    }
    if (isAll) {
      onChange(ym);
      return;
    }
    const exists = selectedList.includes(ym);
    if (exists) {
      const next = selectedList.filter((item) => item !== ym);
      onChange(next.length > 0 ? next.join(',') : 'ALL');
    } else {
      const next = [...selectedList, ym].sort();
      onChange(next.join(','));
    }
  };

  const handleAllClick = () => {
    onChange(isAll ? fallbackCurrentYm : 'ALL');
  };

  const handleCurrentMonthClick = () => {
    onChange(fallbackCurrentYm);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative inline-flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        title={title}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
          !isAll
            ? 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700'
            : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
        }`}
      >
        <span className="truncate">{isAll ? 'Pilih Bulan' : label}</span>
        <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
      </button>

      {!singleOnly && showAllButton && (
        <button
          type="button"
          onClick={handleAllClick}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            isAll
              ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          Semua Bulan
        </button>
      )}

      {open && (
        <div
          className={`absolute top-full mt-1.5 z-50 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-3 space-y-2.5 ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Tahun sebelumnya"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{viewYear}</span>
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 1)}
              className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Tahun berikutnya"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_NAMES_SHORT.map((name, idx) => {
              const ym = `${viewYear}-${String(idx + 1).padStart(2, '0')}`;
              const selected = selectedList.includes(ym);
              const isCurrent = ym === fallbackCurrentYm;
              return (
                <button
                  key={ym}
                  type="button"
                  onClick={() => handleToggleMonth(ym)}
                  className={`relative px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center justify-center gap-1 ${
                    selected
                      ? 'bg-slate-900 dark:bg-sky-600 border-slate-900 dark:border-sky-600 text-white'
                      : isCurrent
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{name}</span>
                  {selected && !singleOnly && <Check className="w-3 h-3 shrink-0" />}
                </button>
              );
            })}
          </div>

          {!singleOnly && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Klik untuk memilih 1 atau beberapa bulan sekaligus.
            </p>
          )}

          <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleCurrentMonthClick}
              className="px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-md"
            >
              Bulan Ini
            </button>
            <div className="flex items-center gap-1">
              {!singleOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('ALL');
                    setOpen(false);
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
                >
                  Semua
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
