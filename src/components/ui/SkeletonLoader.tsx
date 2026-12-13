import React from 'react';

interface SkeletonBlockProps {
  className?: string;
}

export function SkeletonBlock({ className = 'h-4 w-full' }: SkeletonBlockProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse bg-[#eceef2] ${className}`}
    />
  );
}

interface SkeletonKpiStripProps {
  count?: number;
}

export function SkeletonKpiStrip({ count = 4 }: SkeletonKpiStripProps) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading metrics"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border-t border-l border-[#e6e7ea] bg-white"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="p-5 border-r border-b border-[#e6e7ea] space-y-2.5">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-7 w-16" />
          <SkeletonBlock className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}
