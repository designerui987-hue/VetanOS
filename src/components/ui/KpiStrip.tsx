import React from 'react';

export interface KpiItem {
  id: string;
  label: React.ReactNode;
  labelRight?: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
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

export function KpiStrip({ items, columns = 4, compact = false }: KpiStripProps) {
  const gridClass =
    columns === 5
      ? 'grid grid-cols-2 lg:grid-cols-5 border-t border-l border-[#e6e7ea]'
      : 'grid grid-cols-2 xl:grid-cols-4 border-t border-l border-[#e6e7ea]';

  return (
    <div className={gridClass}>
      {items.map((item) => {
        const valueClass = VALUE_TONE_CLASS[item.valueTone ?? 'ink'];
        const subClass = SUB_TONE_CLASS[item.subTone ?? 'muted'];
        const cellClass = `${compact ? 'p-4' : 'p-5'} border-r border-b border-[#e6e7ea] text-left`;

        const inner = (
          <>
            <div className="flex items-center justify-between gap-2 text-[12px] sm:text-[12.5px] text-[#7b7f8a] mb-1.5">
              <span className="truncate">{item.label}</span>
              {item.labelRight && <span className="shrink-0">{item.labelRight}</span>}
            </div>
            <div
              className={`font-serif-editorial ${
                compact ? 'text-[28px] sm:text-[32px]' : 'text-[32px] sm:text-[36px]'
              } leading-none tabular-nums ${item.sub ? 'mb-1.5' : ''} ${valueClass}`}
            >
              {item.value}
            </div>
            {item.sub && (
              <div className={`text-[12px] tabular-nums leading-snug ${subClass}`}>{item.sub}</div>
            )}
          </>
        );

        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`${cellClass} bg-white hover:bg-[#f5f8fd] transition-colors cursor-pointer`}
            >
              {inner}
            </button>
          );
        }

        return (
          <div key={item.id} className={`${cellClass} bg-white`}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
