import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip } from './ChartTooltip';

export interface VerificationTrendPoint {
  day: string;
  successful: number;
  flagged: number;
  failed: number;
}

const legend = [
  { key: 'successful', label: 'Successful', color: '#059669' },
  { key: 'flagged', label: 'Flagged', color: '#d97706' },
  { key: 'failed', label: 'Failed', color: '#dc2626' },
];

export function VerificationChart({ data }: { data: VerificationTrendPoint[] }) {
  return (
    <div className="flex h-[224px] w-full flex-col">
      <div className="mb-1 flex flex-wrap items-center gap-x-3.5 gap-y-1">
        {legend.map((item) => (
          <span key={item.key} className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <span className="h-[2px] w-3 rounded-full" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#f1f5f9" vertical={false} />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#64748b' }}
              dy={4}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#64748b' }}
              width={32}
              tickCount={5}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip valueFormatter={(value) => `${Number(value)} docs`} />} />
            <Line
              type="monotone"
              dataKey="successful"
              name="Successful"
              stroke="#059669"
              strokeWidth={1.75}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="flagged"
              name="Flagged"
              stroke="#d97706"
              strokeWidth={1.75}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="failed"
              name="Failed"
              stroke="#dc2626"
              strokeWidth={1.75}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
