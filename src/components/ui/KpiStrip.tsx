import React from 'react';

export interface KpiItem {
  id: string;
  label: React.ReactNode;
  labelRight?: React.ReactNode;
  icon?: React.ReactNode;
  iconTone?: 'accent' | 'ok' | 'warn' | 'danger' | 'neutral';
  value: React.ReactNode;
  sub?: React.ReactNode;
  trend?: React.ReactNode;
  valueTone?: 'ink' | 'accent' | 'ok' | 'warn' | 'danger';
  subTone?: 'muted' | 'accent' | 'ok' | 'warn' | 'danger';
  onClick?: () => void;
}

interface KpiStripProps {
  items: KpiItem[];
  columns?: 4 | 5;
  compact?: boolean;
}

const VALUE_TONE_CLASS: Record<NonNullable<KpiItem['valueTone']>, string> = {
  ink: 'text-[#14161c]',
  accent: 'text-[#2b8bf2]',
  ok: 'text-[#16a34a]',
  warn: 'text-[#d97706]',
  danger: 'text-[#dc2626]',
};

const SUB_TONE_CLASS: Record<NonNullable<KpiItem['subTone']>, string> = {
  muted: 'text-[#7b7f8a]',
  accent: 'text-[#2b8bf2]',
  ok: 'text-[#16a34a]',
  warn: 'text-[#d97706]',
  danger: 'text-[#dc2626]',
};

const ICON_TONE_CLASS: Record<NonNullable<KpiItem['iconTone']>, string> = {
  accent: 'bg-[#eef5fd] text-[#2b8bf2] border-[#dbeafe]',
  ok: 'bg-[#f0fdf4] text-[#16a34a] border-[#bbf7d0]',
  warn: 'bg-[#fffbeb] text-[#d97706] border-[#fde68a]',
  danger: 'bg-[#fef2f2] text-[#dc2626] border-[#fecaca]',
  neutral: 'bg-[#f7f8fa] text-[#4b5563] border-[#e6e7ea]',
};

export function KpiStrip({ items, columns = 4, compact = false }: KpiStripProps) {
  const gridClass =
    columns === 5
      ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5'
      : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4';

  return (
    <div className={gridClass}>
      {items.map((item) => {
        const valueClass = VALUE_TONE_CLASS[item.valueTone ?? 'ink'];
        const subClass = SUB_TONE_CLASS[item.subTone ?? 'muted'];
        const iconToneClass = ICON_TONE_CLASS[item.iconTone ?? 'accent'];
        const cardClass = `${
          compact ? 'p-4' : 'p-5'
        } rounded-xl border border-[#e6e7ea] bg-white shadow-[var(--shadow-card)] text-left`;

        const inner = (
          <>
            <div className="flex items-start justify-between gap-3 mb-2.5">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#7b7f8a] truncate">{item.label}</div>
                {item.labelRight && (
                  <div className="text-[11.5px] text-[#7b7f8a] mt-0.5">{item.labelRight}</div>
                )}
              </div>
              {item.icon && (
                <span
                  aria-hidden="true"
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${iconToneClass}`}
                >
                  {item.icon}
                </span>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div
                className={`font-serif-editorial ${
                  compact ? 'text-[28px] sm:text-[30px]' : 'text-[30px] sm:text-[34px]'
                } leading-none tabular-nums ${item.sub ? 'mb-1.5' : ''} ${valueClass}`}
              >
                {item.value}
              </div>
              {item.trend && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#f2f7fe] text-[#2b8bf2] border border-[#dbeafe] shrink-0">
                  {item.trend}
                </span>
              )}
            </div>
            {item.sub && (
              <div className={`text-[12px] tabular-nums leading-snug mt-1 ${subClass}`}>{item.sub}</div>
            )}
          </>
        );

        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`${cardClass} hover:border-[#2b8bf2] hover:bg-[#fafcff] hover:shadow-sm transition-all cursor-pointer`}
            >
              {inner}
            </button>
          );
        }

        return (
          <div key={item.id} className={cardClass}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
