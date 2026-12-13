import React, { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  ariaLabel?: string;
  subtitle?: React.ReactNode;
  maxWidthClass?: string;
  alignTop?: boolean;
  hideHeader?: boolean;
  headerActions?: React.ReactNode;
  printIsolate?: boolean;
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  title,
  ariaLabel,
  subtitle,
  maxWidthClass = 'max-w-[460px]',
  alignTop = false,
  hideHeader = false,
  headerActions,
  printIsolate = false,
  children,
}: ModalDialogProps) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (printIsolate) {
      document.body.classList.add('print-modal-active');
    }

    // Move focus into dialog if not already inside (respects autoFocus inputs)
    const raf = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (!panel.contains(document.activeElement)) {
        const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable ?? panel).focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevOverflow;
      if (printIsolate) {
        document.body.classList.remove('print-modal-active');
      }
      prevActive?.focus?.();
    };
  }, [open, printIsolate]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-label={!title ? ariaLabel : undefined}
          aria-describedby={subtitle ? subtitleId : undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`fixed inset-0 z-50 bg-[#14161c]/48 backdrop-blur-[3px] flex justify-center p-4 ${
            alignTop ? 'items-start pt-[11vh]' : 'items-center'
          } ${printIsolate ? 'print-modal-backdrop' : 'no-print'}`}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.98, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className={`w-full ${maxWidthClass} bg-white border border-[#e6e7ea] shadow-[0_24px_60px_rgba(20,22,28,0.22)] max-h-[90vh] overflow-y-auto focus:outline-none ${
              hideHeader ? '' : 'p-6 sm:p-7'
            } ${printIsolate ? 'print-modal-sheet' : ''}`}
          >
            {!hideHeader && (
              <div className="flex items-start justify-between gap-4 mb-5">
                <div className="min-w-0">
                  {title && (
                    <h2
                      id={titleId}
                      className="font-serif-editorial text-[26px] sm:text-[28px] leading-[1.06] tracking-[-0.03em] text-[#14161c] m-0"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p id={subtitleId} className="text-[13.5px] text-[#7b7f8a] mt-1 mb-0">
                      {subtitle}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 no-print">
                  {headerActions}
                  <button
                    type="button"
                    aria-label="Close dialog"
                    onClick={onClose}
                    className="w-8 h-8 border border-[#e6e7ea] hover:border-[#14161c] flex items-center justify-center text-[#14161c] hover:bg-[#f5f6f8] cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
