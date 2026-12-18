import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, helperText, error, leftIcon, rightElement, id, className = '', ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[#F1F5F9]">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leftIcon && (
          <span className="pointer-events-none absolute left-3 text-[#94A3B8] flex items-center">
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          className={[
            'dm-transition w-full h-10 rounded-lg bg-[#12171D] border text-sm text-[#F1F5F9] placeholder:text-[#64748B]',
            'focus:outline-none focus:ring-2 focus:ring-[#34D399]/50 focus:border-[#34D399]/60',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            error ? 'border-rose-500/60 focus:ring-rose-500/40' : 'border-[#232B36] hover:border-[#334155]',
            leftIcon ? 'pl-9' : 'px-3',
            rightElement ? 'pr-10' : 'pr-3',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        />
        {rightElement && (
          <span className="absolute right-2.5 flex items-center">{rightElement}</span>
        )}
      </div>
      {error ? (
        <p className="text-xs text-rose-400">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-[#94A3B8]">{helperText}</p>
      ) : null}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, helperText, error, id, className = '', ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[#F1F5F9]">
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        className={[
          'dm-transition w-full rounded-lg bg-[#12171D] border p-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B]',
          'focus:outline-none focus:ring-2 focus:ring-[#34D399]/50 focus:border-[#34D399]/60',
          'disabled:opacity-50 disabled:cursor-not-allowed resize-y',
          error ? 'border-rose-500/60 focus:ring-rose-500/40' : 'border-[#232B36] hover:border-[#334155]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-400">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-[#94A3B8]">{helperText}</p>
      ) : null}
    </div>
  );
});
