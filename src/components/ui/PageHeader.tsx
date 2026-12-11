import React from 'react';

interface PageHeaderProps {
  eyebrow: React.ReactNode;
  title: React.ReactNode;
  actions?: React.ReactNode;
}

export function PageHeader({ eyebrow, title, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#e6e7ea]">
      <div className="min-w-0">
        <div className="text-[12.5px] text-[#7b7f8a] mb-1.5">{eyebrow}</div>
        <h1
          className="font-serif-editorial text-[#14161c] m-0"
          style={{
            fontSize: 'clamp(30px, 3vw, 42px)',
            lineHeight: 1.02,
            letterSpacing: '-0.035em',
          }}
        >
          {title}
        </h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}
