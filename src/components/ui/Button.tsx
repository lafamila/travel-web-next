import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

export interface ButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
}

export function Button({
  variant = 'primary',
  size = 'md',
  onClick,
  disabled = false,
  children,
  type = 'button',
  className,
}: ButtonProps) {
  const baseStyles = 'inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  const variantStyles = {
    primary: 'border-transparent bg-[#64d9bc] text-[#10251f] hover:bg-[#8ae8d0]',
    secondary: 'border-white/15 bg-white/5 text-[#edf4f4] hover:bg-white/10',
    ghost: 'border-transparent bg-transparent text-[#becbd1] hover:bg-white/10',
  };

  const sizeStyles = {
    sm: 'min-h-7 px-2 text-xs',
    md: 'min-h-8 px-2.5 text-sm',
    lg: 'min-h-9 px-3 text-sm',
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        baseStyles,
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
    >
      {children}
    </button>
  );
}
