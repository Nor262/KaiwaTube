import React from 'react';

interface KaiwaLogoProps {
  compact?: boolean;
  className?: string;
}

export const KaiwaLogo: React.FC<KaiwaLogoProps> = ({ compact = false, className = '' }) => (
  <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M4.25 2.75L13 8L4.25 13.25V2.75Z"
        fill="var(--accent)"
      />
    </svg>
    {!compact && (
      <span className="text-[16px] font-medium tracking-[-0.02em] leading-none text-[var(--text)]">
        KaiwaTube
      </span>
    )}
  </span>
);
