import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
}: ConfirmDialogProps) {
  return (
    <ModalDialog open={open} onClose={onClose} title={title} maxWidthClass="max-w-[440px]">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          {tone === 'danger' && (
            <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          )}
          <p className="text-[13.5px] text-[#4b5563] m-0 leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e6e7ea]">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[13px] font-medium text-[#14161c] cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`h-[36px] px-4 text-white text-[13px] font-medium cursor-pointer ${
              tone === 'danger'
                ? 'bg-[#dc2626] hover:bg-[#b91c1c]'
                : 'bg-[#2b8bf2] hover:bg-[#1f78dc]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
