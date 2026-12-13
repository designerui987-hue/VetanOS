import React from 'react';

interface EmptyStateProps {
  message: string;
  description?: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'secondary';
  bordered?: boolean;
}

export function EmptyState({
  message,
  description,
  icon,
  actionLabel,
  onAction,
  actionVariant = 'secondary',
  bordered = true,
}: EmptyStateProps) {
  return (
    <div className={`${bordered ? 'rounded-xl border border-[#e6e7ea] bg-white shadow-[var(--shadow-card)]' : ''} p-8 md:p-10 text-center`}>
      {icon && (
        <div className="w-11 h-11 rounded-xl mx-auto mb-3 border border-[#e6e7ea] bg-[#f7f8fa] flex items-center justify-center text-[#7b7f8a]">
          {icon}
        </div>
      )}
      <p className="text-[14.5px] font-medium text-[#14161c] mb-1 m-0">{message}</p>
      {description && (
        <p className="text-[13px] text-[#7b7f8a] max-w-[420px] mx-auto mb-4 m-0 leading-relaxed">
          {description}
        </p>
      )}
      {!description && actionLabel && <div className="mt-3" />}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={
            actionVariant === 'primary'
              ? 'h-[40px] px-5 rounded-lg bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium cursor-pointer transition-colors'
              : 'h-[38px] px-4 rounded-lg border border-[#e6e7ea] hover:border-[#14161c] text-[13.5px] font-medium text-[#14161c] cursor-pointer transition-colors'
          }
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
