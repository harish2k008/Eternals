import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';
import { Toggle } from './Toggle';

interface FieldShellProps {
  label: string;
  hint?: string;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

export function FieldShell({ label, hint, htmlFor, className, children }: FieldShellProps) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{hint}</p>}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  wrapperClassName?: string;
}

export function TextInput({ label, hint, wrapperClassName, className, id, ...rest }: TextInputProps) {
  const inputId = id ?? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <FieldShell label={label} hint={hint} htmlFor={inputId} className={wrapperClassName}>
      <input id={inputId} className={cn('input', className)} {...rest} />
    </FieldShell>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectInputProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: string;
  options: SelectOption[];
  wrapperClassName?: string;
}

export function SelectInput({
  label,
  hint,
  options,
  wrapperClassName,
  className,
  id,
  ...rest
}: SelectInputProps) {
  const selectId = id ?? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <FieldShell label={label} hint={hint} htmlFor={selectId} className={wrapperClassName}>
      <div className="relative">
        <select id={selectId} className={cn('select pr-9', className)} {...rest}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
        />
      </div>
    </FieldShell>
  );
}

export interface TextareaInputProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  wrapperClassName?: string;
}

export function TextareaInput({
  label,
  hint,
  wrapperClassName,
  className,
  id,
  ...rest
}: TextareaInputProps) {
  const areaId = id ?? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <FieldShell label={label} hint={hint} htmlFor={areaId} className={wrapperClassName}>
      <textarea
        id={areaId}
        className={cn(
          'w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15',
          className,
        )}
        {...rest}
      />
    </FieldShell>
  );
}

export function ToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-[12.5px] font-semibold text-slate-800">{title}</p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{description}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={title} />
    </div>
  );
}
