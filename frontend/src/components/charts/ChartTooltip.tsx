import { formatNumber } from '../../utils/format';

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipProps {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  valueFormatter?: (value: number | string, name: string) => string;
  labelPrefix?: string;
}

export function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelPrefix,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="min-w-[140px] rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-pop">
      {label !== undefined && (
        <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
          {labelPrefix ? `${labelPrefix} ` : ''}
          {label}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const name = String(entry.name ?? entry.dataKey ?? 'Value');
          const rawValue = entry.value ?? 0;
          const display = valueFormatter
            ? valueFormatter(rawValue, name)
            : typeof rawValue === 'number'
              ? formatNumber(rawValue)
              : String(rawValue);
          return (
            <div key={`${name}-${index}`} className="flex items-center justify-between gap-4 text-[11.5px]">
              <span className="flex items-center gap-1.5 text-slate-500">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color ?? '#64748b' }}
                />
                {name}
              </span>
              <span className="font-semibold tabular-nums text-slate-800">{display}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
