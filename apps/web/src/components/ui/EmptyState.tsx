import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-[#232B36] bg-[#12171D]/60 px-6 py-12',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#232B36] bg-[#171D25] text-[#34D399]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-[#F1F5F9]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
