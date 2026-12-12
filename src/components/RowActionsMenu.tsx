import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface RowActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  confirmLabel?: string;
  disabled?: boolean;
  hidden?: boolean;
}

interface RowActionsMenuProps {
  items: RowActionItem[];
  triggerTitle?: string;
  triggerLabel?: string;
}

const TONE_CLASS: Record<NonNullable<RowActionItem['tone']>, string> = {
  default: 'text-slate-700 hover:bg-slate-50',
  primary: 'text-sky-700 hover:bg-sky-50 font-medium',
  success: 'text-emerald-700 hover:bg-emerald-50 font-medium',
  warning: 'text-amber-700 hover:bg-amber-50 font-medium',
  danger: 'text-rose-700 hover:bg-rose-50 font-medium',
};

export default function RowActionsMenu({
  items,
  triggerTitle = 'Menu aksi lainnya',
  triggerLabel,
}: RowActionsMenuProps) {
  const visibleItems = items.filter((item) => !item.hidden);
  const [open, setOpen] = useState(false);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; right: number }>({
    top: 0,
    right: 16,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estHeight = visibleItems.length * 38 + 16;
    const openUpward = rect.bottom + estHeight + 12 > window.innerHeight && rect.top > estHeight;
    const right = Math.max(8, Math.min(window.innerWidth - 210, window.innerWidth - rect.right));
    if (openUpward) {
      setCoords({
        bottom: Math.max(8, window.innerHeight - rect.top + 6),
        right,
      });
    } else {
      setCoords({
        top: Math.min(window.innerHeight - 40, rect.bottom + 6),
        right,
      });
    }
  };

  useEffect(() => {
    if (!open) {
      setConfirmKey(null);
      return;
    }
    updatePosition();

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScrollOrResize = () => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, visibleItems.length]);

  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={triggerTitle}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors ${
          triggerLabel ? 'px-2 py-1 text-[11px] font-medium' : 'h-7 w-7'
        }`}
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
        {triggerLabel && <span>{triggerLabel}</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              right: coords.right,
            }}
            className="z-[90] min-w-[192px] max-w-[260px] rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl"
          >
            {visibleItems.map((item) => {
              const isConfirming = Boolean(item.confirmLabel) && confirmKey === item.key;
              const toneClass = isConfirming
                ? 'bg-rose-600 text-white hover:bg-rose-700 font-semibold'
                : TONE_CLASS[item.tone || 'default'];
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    if (item.confirmLabel && confirmKey !== item.key) {
                      setConfirmKey(item.key);
                      return;
                    }
                    setOpen(false);
                    setConfirmKey(null);
                    item.onClick();
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 transition-colors disabled:opacity-45 ${toneClass}`}
                >
                  {item.icon && <span className="shrink-0">{item.icon}</span>}
                  <span className="truncate">{isConfirming ? item.confirmLabel : item.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
