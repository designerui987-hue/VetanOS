import React from 'react';

export type CardVariant = 'default' | 'interactive' | 'info' | 'highlight';

interface CardProps {
  variant?: CardVariant;
  padding?: 'none' | 'sm' | 'md';
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default: 'rounded-xl bg-white border border-[#e6e7ea] shadow-[var(--shadow-card)]',
  interactive:
    'rounded-xl bg-white border border-[#e6e7ea] shadow-[var(--shadow-card)] hover:border-[#2b8bf2] hover:bg-[#fafcff] hover:shadow-sm transition-all cursor-pointer',
  info: 'rounded-xl bg-[#fafbfc] border border-[#e6e7ea]',
  highlight: 'rounded-xl bg-[#f2f7fe] border border-[#cce2fc]',
};

const PADDING_CLASSES: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
};

export function Card({
  variant = 'default',
  padding = 'md',
  className = '',
  onClick,
  children,
}: CardProps) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`w-full text-left ${VARIANT_CLASSES[variant]} ${PADDING_CLASSES[padding]} ${className}`}
      >
        {children}
      </button>
    );
  }

  return (
    <div className={`${VARIANT_CLASSES[variant]} ${PADDING_CLASSES[padding]} ${className}`}>
      {children}
    </div>
  );
}
