import React, { useEffect, useRef } from 'react';

interface PopoverMenuProps {
  open: boolean;
  onClose: () => void;
  trigger: React.ReactNode;
  align?: 'left' | 'right';
  panelClassName?: string;
  children: React.ReactNode;
}

export function PopoverMenu({
  open,
  onClose,
  trigger,
  align = 'right',
  panelClassName = 'w-[300px]',
  children,
}: PopoverMenuProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      {trigger}
      {open && (
        <div
          className={`absolute ${
            align === 'left' ? 'left-0' : 'right-0'
          } top-[calc(100%+6px)] bg-white border border-[#e6e7ea] shadow-[0_20px_44px_rgba(20,22,28,0.14)] z-40 ${panelClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
