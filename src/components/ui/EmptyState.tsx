import React from 'react';

interface EmptyStateProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'secondary';
  bordered?: boolean;
}

export function EmptyState({
  message,
  actionLabel,
  onAction,
  actionVariant = 'secondary',
  bordered = true,
}: EmptyStateProps) {
  return (
    <div className={`${bordered ? 'border border-[#e6e7ea]' : ''} p-10 text-center`}>
      <p className="text-[14.5px] text-[#7b7f8a] mb-4 m-0">{message}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={
            actionVariant === 'primary'
              ? 'h-[40px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium cursor-pointer transition-colors'
              : 'h-[38px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[13.5px] font-medium text-[#14161c] cursor-pointer transition-colors'
          }
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
