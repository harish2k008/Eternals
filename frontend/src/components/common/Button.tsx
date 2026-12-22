import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn';

export type ButtonVariant =
  | 'primary'
  | 'dark'
  | 'outline'
  | 'ghost'
  | 'success'
  | 'danger'
  | 'danger-outline'
  | 'soft';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'border border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800 active:bg-zinc-950',
  dark: 'border border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800 active:bg-zinc-950',
  outline:
    'border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-surface active:bg-zinc-100',
  ghost: 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 active:bg-zinc-200/80',
  success:
    'border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 active:bg-emerald-900',
  danger: 'border border-red-700 bg-red-700 text-white hover:bg-red-800 active:bg-red-900',
  'danger-outline':
    'border border-red-200 bg-white text-red-700 hover:border-red-300 hover:bg-red-50 active:bg-red-100',
  soft: 'border border-zinc-200 bg-zinc-100 text-zinc-800 hover:bg-zinc-200/70 active:bg-zinc-200',
};

const sizeClasses: Record<ButtonSize, string> = {
  xs: 'h-7 gap-1 px-2 text-[11.5px]',
  sm: 'h-8 gap-1.5 px-2.5 text-[12px]',
  md: 'h-9 gap-1.5 px-3.5 text-[12.5px]',
  icon: 'h-8 w-8 p-0',
  'icon-sm': 'h-7 w-7 p-0',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'outline',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-[4px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={14} className="animate-eternal-spin" /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
});
