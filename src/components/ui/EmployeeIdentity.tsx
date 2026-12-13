import React from 'react';

export interface EmployeeIdentityProps {
  name: string;
  subtitle?: string | null;
  code?: string | null;
  size?: 'sm' | 'md';
  accent?: boolean;
  className?: string;
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'VT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function EmployeeIdentity({
  name,
  subtitle,
  code,
  size = 'md',
  accent = false,
  className = '',
}: EmployeeIdentityProps) {
  const initials = getInitials(name);
  const avatarDim = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-[11.5px]';

  return (
    <div className={`flex items-center gap-2.5 min-w-0 ${className}`}>
      <span
        aria-hidden="true"
        className={`${avatarDim} shrink-0 rounded-full border flex items-center justify-center font-medium tracking-tight select-none ${
          accent
            ? 'bg-[#eef5fd] border-[#cce2fc] text-[#1f78dc]'
            : 'bg-[#f7f8fa] border-[#e6e7ea] text-[#14161c]'
        }`}
      >
        {initials}
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[13.5px] font-medium text-[#14161c] truncate">{name}</span>
          {code && (
            <span className="text-[11px] font-mono text-[#7b7f8a] bg-[#f7f8fa] border border-[#e6e7ea] px-1.5 py-0.5 shrink-0">
              {code}
            </span>
          )}
        </div>
        {subtitle && (
          <div className="text-[12px] text-[#7b7f8a] truncate mt-0.5">{subtitle}</div>
        )}
      </div>
    </div>
  );
}
