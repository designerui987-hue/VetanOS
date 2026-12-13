import React from 'react';
import { motion } from 'motion/react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-[#2b8bf2] hover:bg-[#1f78dc] text-white border border-transparent',
  secondary: 'bg-white hover:border-[#14161c] text-[#14161c] border border-[#e6e7ea]',
  danger: 'bg-[#dc2626] hover:bg-[#b91c1c] text-white border border-transparent',
  ghost: 'bg-transparent hover:bg-[#f7f8fa] text-[#4b5563] hover:text-[#14161c] border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[34px] px-3 text-[12.5px]',
  md: 'h-[40px] px-4 text-[13.5px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <motion.button
      type={type}
      whileTap={!isDisabled ? { scale: 0.985 } : undefined}
      transition={{ duration: 0.12 }}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...(rest as Record<string, unknown>)}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </motion.button>
  );
}
