import type { HTMLAttributes } from 'react';

export type BadgeVariant = 'default' | 'accent' | 'muted' | 'warning' | 'danger' | 'outline';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-[#12171D] text-[#F1F5F9] border-[#232B36]',
  accent: 'bg-[#34D399]/12 text-[#34D399] border-[#34D399]/30',
  muted: 'bg-[#1E2631] text-[#94A3B8] border-[#232B36]',
  warning: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
  danger: 'bg-rose-500/12 text-rose-300 border-rose-500/30',
  outline: 'bg-transparent text-[#94A3B8] border-[#232B36]',
};

const sizeClasses: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[11px]',
  md: 'px-2.5 py-0.5 text-xs',
};

export function Badge({
  variant = 'default',
  size = 'md',
  className = '',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-md border font-medium leading-tight whitespace-nowrap',
        variantClasses[variant],
        sizeClasses[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </span>
  );
}
