import React, { useState } from 'react';
import { motion } from 'motion/react';

export interface BarChartDatum {
  label: string;
  value: number;
  hint?: string;
  color?: string;
}

interface BarChartCardProps {
  title: string;
  subtitle?: string;
  data: readonly BarChartDatum[];
  unitSuffix?: string;
  emptyMessage?: string;
}

export function BarChartCard({
  title,
  subtitle,
  data,
  unitSuffix = '',
  emptyMessage = 'No chart data available.',
}: BarChartCardProps) {
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <div
      className="rounded-xl border border-[#e6e7ea] bg-white p-5 shadow-[var(--shadow-card)] space-y-4"
      role="region"
      aria-label={title}
    >
      <div>
        <h3 className="text-[15px] font-semibold text-[#14161c] m-0">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      {data.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[#7b7f8a] bg-[#fafbfc] rounded-lg border border-dashed border-[#e6e7ea]">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}${unitSuffix}`).join(', ')}`}>
          {data.map((item) => {
            const pct = item.value <= 0 ? 0 : Math.max(3, Math.round((item.value / max) * 100));
            return (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-[#14161c] font-medium truncate">{item.label}</span>
                  <span className="text-[#4b5563] tabular-nums shrink-0">
                    {item.value.toLocaleString()}
                    {unitSuffix}
                    {item.hint ? ` · ${item.hint}` : ''}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#f1f3f5] overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: item.color ?? '#2b8bf2' }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

interface DonutChartCardProps {
  title: string;
  subtitle?: string;
  slices: readonly DonutSlice[];
  centerLabel?: string;
  emptyMessage?: string;
}

export function DonutChartCard({
  title,
  subtitle,
  slices,
  centerLabel = 'Total',
  emptyMessage = 'No distribution data available.',
}: DonutChartCardProps) {
  const rawTotal = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const total = Math.max(1, rawTotal);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div
      className="rounded-xl border border-[#e6e7ea] bg-white p-5 shadow-[var(--shadow-card)] space-y-4"
      role="region"
      aria-label={title}
    >
      <div>
        <h3 className="text-[15px] font-semibold text-[#14161c] m-0">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      {slices.length === 0 || rawTotal === 0 ? (
        <div className="py-6 text-center text-[13px] text-[#7b7f8a] bg-[#fafbfc] rounded-lg border border-dashed border-[#e6e7ea]">
          {emptyMessage}
        </div>
      ) : (
        <div
          className="flex flex-col sm:flex-row items-center gap-6"
          role="img"
          aria-label={`${title}: ${slices.map((s) => `${s.label} ${s.value}`).join(', ')}`}
        >
          <div className="relative w-[112px] h-[112px] shrink-0">
            <svg width="112" height="112" viewBox="0 0 104 104" className="w-full h-full">
              <circle
                cx="52"
                cy="52"
                r={radius}
                fill="none"
                stroke="#f1f3f5"
                strokeWidth="12"
              />
              {slices.map((slice) => {
                const val = Math.max(0, slice.value);
                const dash = (val / total) * circumference;
                const offset = -cumulativeOffset;
                cumulativeOffset += dash;
                return (
                  <circle
                    key={slice.label}
                    cx="52"
                    cy="52"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth="12"
                    strokeDasharray={`${dash} ${circumference}`}
                    strokeDashoffset={offset}
                    transform="rotate(-90 52 52)"
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[18px] font-semibold text-[#14161c] tabular-nums leading-none">
                {rawTotal.toLocaleString()}
              </span>
              <span className="text-[10.5px] text-[#7b7f8a] mt-0.5">{centerLabel}</span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2">
            {slices.map((slice) => {
              const pct = Math.round((Math.max(0, slice.value) / total) * 100);
              return (
                <div
                  key={slice.label}
                  className="flex items-center justify-between text-[12.5px] gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="text-[#14161c] truncate">{slice.label}</span>
                  </div>
                  <span className="text-[#4b5563] tabular-nums shrink-0 font-medium">
                    {slice.value.toLocaleString()}{' '}
                    <span className="text-[#7b7f8a] font-normal">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export interface TrendPoint {
  label: string;
  value: number;
}

interface TrendLineChartCardProps {
  title: string;
  subtitle?: string;
  points: readonly TrendPoint[];
  unitSuffix?: string;
  strokeColor?: string;
  emptyMessage?: string;
}

export function TrendLineChartCard({
  title,
  subtitle,
  points,
  unitSuffix = '',
  strokeColor = '#2b8bf2',
  emptyMessage = 'No trend data available.',
}: TrendLineChartCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 420;
  const height = 148;
  const padX = 24;
  const padTop = 16;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const coords = points.map((p, i) => {
    const x = points.length === 1 ? padX + innerW / 2 : padX + (i / (points.length - 1)) * innerW;
    const y = padTop + innerH - (Math.max(0, p.value) / maxVal) * innerH;
    return { x, y, ...p };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${padTop + innerH} L ${coords[0].x} ${padTop + innerH} Z`
      : '';

  const hovered = hoveredIdx !== null ? coords[hoveredIdx] ?? null : null;

  return (
    <div
      className="rounded-xl border border-[#e6e7ea] bg-white p-5 shadow-[var(--shadow-card)] space-y-3"
      role="region"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#14161c] m-0">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
        </div>
        {hovered && (
          <span className="px-2.5 py-0.5 rounded-full bg-[#f2f7fe] border border-[#dbeafe] text-[12px] font-medium text-[#1d4ed8] tabular-nums shrink-0">
            {hovered.label}: {hovered.value.toLocaleString()}
            {unitSuffix}
          </span>
        )}
      </div>

      {points.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[#7b7f8a] bg-[#fafbfc] rounded-lg border border-dashed border-[#e6e7ea]">
          {emptyMessage}
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[148px] overflow-visible"
          role="img"
          aria-label={`${title}: ${points.map((p) => `${p.label} ${p.value}${unitSuffix}`).join(', ')}`}
        >
          {[0, 0.5, 1].map((step) => {
            const y = padTop + innerH * step;
            return (
              <line
                key={step}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#eef0f3"
                strokeDasharray="3 3"
              />
            );
          })}
          {areaPath && <path d={areaPath} fill={strokeColor} fillOpacity="0.09" />}
          {linePath && (
            <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
          )}
          {coords.map((pt, idx) => (
            <g key={pt.label}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={hoveredIdx === idx ? 5 : 3.5}
                fill="#ffffff"
                stroke={strokeColor}
                strokeWidth="2.25"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
              <text
                x={pt.x}
                y={height - 6}
                textAnchor="middle"
                fontSize="10.5"
                fill="#7b7f8a"
              >
                {pt.label}
              </text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

export interface ProgressListItem {
  id: string;
  label: string;
  valueText: string;
  percent: number;
  hint?: string;
  color?: string;
}

interface ProgressListCardProps {
  title: string;
  subtitle?: string;
  items: readonly ProgressListItem[];
  emptyMessage?: string;
}

export function ProgressListCard({
  title,
  subtitle,
  items,
  emptyMessage = 'No items to track.',
}: ProgressListCardProps) {
  return (
    <div
      className="rounded-xl border border-[#e6e7ea] bg-white p-5 shadow-[var(--shadow-card)] space-y-4"
      role="region"
      aria-label={title}
    >
      <div>
        <h3 className="text-[15px] font-semibold text-[#14161c] m-0">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      {items.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[#7b7f8a] bg-[#fafbfc] rounded-lg border border-dashed border-[#e6e7ea]">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3.5">
          {items.map((item) => {
            const clamped = Math.max(0, Math.min(100, Math.round(item.percent)));
            return (
              <div key={item.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-medium text-[#14161c] truncate">{item.label}</span>
                  <span className="text-[#4b5563] tabular-nums shrink-0">{item.valueText}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#f1f3f5] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${clamped}%`, backgroundColor: item.color ?? '#2b8bf2' }}
                  />
                </div>
                {item.hint && <div className="text-[11.5px] text-[#7b7f8a]">{item.hint}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
