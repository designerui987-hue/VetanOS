import React from 'react';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'accent' | 'muted';

interface StatusLabelProps {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASS: Record<StatusTone, string> = {
  ok: 'text-[#15803d] bg-[#f0fdf4] border-[#bbf7d0]',
  warn: 'text-[#b45309] bg-[#fffbeb] border-[#fde68a]',
  danger: 'text-[#b91c1c] bg-[#fef2f2] border-[#fecaca]',
  accent: 'text-[#1d4ed8] bg-[#eff6ff] border-[#bfdbfe]',
  muted: 'text-[#4b5563] bg-[#f3f4f6] border-[#e5e7eb]',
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[12px] font-medium whitespace-nowrap ${TONE_CLASS[tone]} ${className}`}
    >
      <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASS[tone]}`} />
      <span>{children}</span>
    </span>
  );
}
