import type { HTMLAttributes } from 'react';

export type StatusTone = 'ready' | 'processing' | 'queued' | 'error' | 'neutral' | 'preview';

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  status: StatusTone;
  label?: string;
  pulse?: boolean;
}

const statusConfig: Record<
  StatusTone,
  { defaultLabel: string; container: string; dot: string }
> = {
  ready: {
    defaultLabel: 'Ready',
    container: 'bg-[#34D399]/10 text-[#34D399] border-[#34D399]/30',
    dot: 'bg-[#34D399]',
  },
  processing: {
    defaultLabel: 'Processing',
    container: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    dot: 'bg-amber-400',
  },
  queued: {
    defaultLabel: 'Queued',
    container: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
    dot: 'bg-sky-400',
  },
  error: {
    defaultLabel: 'Error',
    container: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    dot: 'bg-rose-400',
  },
  neutral: {
    defaultLabel: 'Offline',
    container: 'bg-[#171D25] text-[#94A3B8] border-[#232B36]',
    dot: 'bg-[#94A3B8]',
  },
  preview: {
    defaultLabel: 'Phase 1 Preview',
    container: 'bg-[#10B981]/10 text-[#34D399] border-[#10B981]/30',
    dot: 'bg-[#10B981]',
  },
};

export function StatusPill({
  status,
  label,
  pulse = false,
  className = '',
  ...props
}: StatusPillProps) {
  const cfg = statusConfig[status];

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        cfg.container,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      <span
        aria-hidden="true"
        className={[
          'h-1.5 w-1.5 rounded-full shrink-0',
          cfg.dot,
          pulse ? 'animate-pulse' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}
