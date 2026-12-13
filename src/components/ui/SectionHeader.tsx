import React from 'react';

export interface SectionHeaderProps {
  title: string;
  icon?: React.ReactNode;
  badge?: string | number;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  icon,
  badge,
  subtitle,
  actions,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {icon && <span className="text-[#2b8bf2] shrink-0">{icon}</span>}
          <h2 className="text-[15.5px] font-medium text-[#14161c] m-0 tracking-tight truncate">
            {title}
          </h2>
          {badge !== undefined && (
            <span className="text-[11.5px] font-medium text-[#7b7f8a] bg-[#f7f8fa] border border-[#e6e7ea] px-2 py-0.5 tabular-nums shrink-0">
              {badge}
            </span>
          )}
        </div>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
