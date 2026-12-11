import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

interface SearchableCustomerSelectProps {
  customers: any[];
  value: string;
  onChange: (customerId: string) => void;
  placeholder?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  required?: boolean;
}

const formatOptCode = (code?: string | null) =>
  code && !String(code).startsWith('AUTO-') ? String(code) : '';

export default function SearchableCustomerSelect({
  customers,
  value,
  onChange,
  placeholder = 'Cari & pilih pelanggan (nama, HP, kode, wilayah)...',
  allowEmpty = false,
  emptyLabel = '-- Tanpa Pelanggan --',
  required = false,
}: SearchableCustomerSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(value)) || null,
    [customers, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers.slice(0, 80);
    return customers
      .filter((c) => {
        const name = String(c.name || '').toLowerCase();
        const phone = String(c.phone || '').toLowerCase();
        const code = formatOptCode(c.customer_code).toLowerCase();
        const region = String(c.region || '').toLowerCase();
        return name.includes(q) || phone.includes(q) || code.includes(q) || region.includes(q);
      })
      .slice(0, 80);
  }, [customers, query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-left flex items-center justify-between gap-2 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900"
      >
        <span className={`truncate ${selectedCustomer ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {selectedCustomer ? (
            <>
              {selectedCustomer.name}
              {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
              {formatOptCode(selectedCustomer.customer_code) ? ` (${selectedCustomer.customer_code})` : ''}
            </>
          ) : allowEmpty && value === '' ? (
            emptyLabel
          ) : (
            placeholder
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setQuery('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange('');
                  setQuery('');
                }
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700"
              title="Kosongkan pilihan"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ketik nama, nomor HP, atau kode..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-2 hover:bg-slate-50 ${
                  value === '' ? 'bg-slate-100 font-semibold text-slate-900' : 'text-slate-600'
                }`}
              >
                {emptyLabel}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-slate-400">Tidak ada pelanggan yang cocok.</div>
            ) : (
              filtered.map((c) => {
                const isSelected = String(c.id) === String(value);
                const optCode = formatOptCode(c.customer_code);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onChange(String(c.id));
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 hover:bg-sky-50 flex items-center justify-between gap-2 ${
                      isSelected ? 'bg-sky-50 font-semibold text-sky-950' : 'text-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{c.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        {c.phone || 'Tanpa HP'}
                        {optCode ? ` · ${optCode}` : ''}
                        {c.region ? ` · ${c.region}` : ''}
                      </div>
                    </div>
                    {Number(c.total_unpaid || 0) > 0 && (
                      <span className="text-[11px] font-mono text-rose-700 shrink-0">
                        Piutang Rp{Number(c.total_unpaid).toLocaleString('id-ID')}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
          {customers.length > 80 && !query.trim() && (
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
              Menampilkan 80 dari {customers.length} pelanggan. Ketik nama/HP untuk menyaring lebih spesifik.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
