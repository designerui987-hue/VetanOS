import React from 'react';
import { motion } from 'motion/react';

export interface BarChartDatum {
  label: string;
  value: number;
  hint?: string;
}

interface BarChartCardProps {
  title: string;
  subtitle?: string;
  data: readonly BarChartDatum[];
  unitSuffix?: string;
}

export function BarChartCard({
  title,
  subtitle,
  data,
  unitSuffix = '',
}: BarChartCardProps) {
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
      <div>
        <h3 className="text-[15px] font-medium text-[#14161c] m-0">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      <div className="space-y-3">
        {data.map((item) => {
          const pct = Math.max(2, Math.round((item.value / max) * 100));
          return (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="text-[#14161c] font-medium">{item.label}</span>
                <span className="text-[#4b5563] tabular-nums">
                  {item.value.toLocaleString()}
                  {unitSuffix}
                  {item.hint ? ` · ${item.hint}` : ''}
                </span>
              </div>
              <div className="h-[8px] w-full bg-[#f1f3f5] overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
                  className="h-full bg-[#2b8bf2]"
                />
              </div>
            </div>
          );
        })}
      </div>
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
}

export function DonutChartCard({ title, subtitle, slices }: DonutChartCardProps) {
  const total = Math.max(
    1,
    slices.reduce((sum, s) => sum + s.value, 0)
  );
  const radius = 38;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
      <div>
        <h3 className="text-[15px] font-medium text-[#14161c] m-0">{title}</h3>
        {subtitle && <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">{subtitle}</p>}
      </div>
      <div className="flex flex-col sm:flex-row items-center gap-6">
        <svg width="104" height="104" viewBox="0 0 104 104" className="shrink-0">
          <circle
            cx="52"
            cy="52"
            r={radius}
            fill="none"
            stroke="#f1f3f5"
            strokeWidth="12"
          />
          {slices.map((slice) => {
            const dash = (slice.value / total) * circumference;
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
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={offset}
                transform="rotate(-90 52 52)"
              />
            );
          })}
          <text
            x="52"
            y="55"
            textAnchor="middle"
            className="fill-[#14161c] text-[14px] font-semibold"
          >
            {total}
          </text>
        </svg>

        <div className="flex-1 w-full space-y-2 text-[12.5px]">
          {slices.map((slice) => (
            <div key={slice.label} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 inline-block shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="text-[#4b5563]">{slice.label}</span>
              </div>
              <span className="font-medium text-[#14161c] tabular-nums">
                {slice.value} ({Math.round((slice.value / total) * 100)}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
