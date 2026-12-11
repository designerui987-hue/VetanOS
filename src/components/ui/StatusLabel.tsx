import React from 'react';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'accent' | 'muted';

interface StatusLabelProps {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASS: Record<StatusTone, string> = {
  ok: 'text-[#16a34a]',
  warn: 'text-[#d97706]',
  danger: 'text-[#dc2626]',
  accent: 'text-[#2b8bf2]',
  muted: 'text-[#7b7f8a]',
};

const DOT_CLASS: Record<StatusTone, string> = {
  ok: 'bg-[#16a34a]',
  warn: 'bg-[#d97706]',
  danger: 'bg-[#dc2626]',
  accent: 'bg-[#2b8bf2]',
  muted: 'bg-[#9ca3af]',
};

export function StatusLabel({ tone, children, className = '' }: StatusLabelProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap ${TONE_CLASS[tone]} ${className}`}
    >
      <span aria-hidden="true" className={`w-[5px] h-[5px] shrink-0 ${DOT_CLASS[tone]}`} />
      <span>{children}</span>
    </span>
  );
}
