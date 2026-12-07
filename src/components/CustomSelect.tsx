import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
  shortLabel?: string;
  description?: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  fullWidth?: boolean;
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  title?: string;
  testId?: string;
  icon?: React.ReactNode;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  id,
  value,
  options,
  onChange,
  size = 'md',
  align = 'left',
  direction = 'down',
  fullWidth = false,
  className = '',
  menuClassName = '',
  ariaLabel,
  title,
  testId,
  icon,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const sizeClasses =
    size === 'sm'
      ? 'h-8 px-2.5 text-[12px] rounded-[8px] gap-1.5'
      : 'h-10 px-3 text-[13px] rounded-[10px] gap-2';

  const positionClasses =
    direction === 'up'
      ? 'bottom-full mb-1.5'
      : 'top-full mt-1.5';

  const alignClasses = align === 'right' ? 'right-0' : 'left-0';

  return (
    <div
      ref={rootRef}
      className={`relative inline-block ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      <button
        id={id}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        data-testid={testId}
        className={`inline-flex items-center justify-between ${
          fullWidth ? 'w-full' : ''
        } ${sizeClasses} bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)] border transition-all cursor-pointer select-none ${
          open
            ? 'border-[var(--border-strong)] ring-2 ring-[var(--accent)]/15'
            : 'border-[var(--border)] hover:border-[var(--border-strong)]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
          {icon && <span className="shrink-0 text-[var(--muted)]">{icon}</span>}
          <span className="truncate font-medium">
            {selected?.shortLabel || selected?.label || value}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-[var(--muted)] transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--text)]' : ''
          }`}
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute ${positionClasses} ${alignClasses} z-50 min-w-[180px] ${
            fullWidth ? 'w-full' : 'w-max max-w-[280px]'
          } max-h-[260px] overflow-y-auto rounded-[12px] bg-[var(--surface)] border border-[var(--border-strong)] shadow-[var(--shadow-lg)] p-1.5 space-y-0.5 ${menuClassName}`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[8px] text-left text-[12.5px] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  isSelected
                    ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-2)]/70 hover:text-[var(--text)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{opt.label}</div>
                  {opt.description && (
                    <div className="text-[11px] text-[var(--muted)] truncate mt-0.5">
                      {opt.description}
                    </div>
                  )}
                </div>
                {isSelected && (
                  <Check
                    className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]"
                    strokeWidth={2}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
