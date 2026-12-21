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
  { key: 'successful', label: 'Successful', color: '#22c55e' },
  { key: 'flagged', label: 'Flagged', color: '#f59e0b' },
  { key: 'failed', label: 'Failed', color: '#ef4444' },
];

export function VerificationChart({ data }: { data: VerificationTrendPoint[] }) {
  return (
    <div className="flex h-[224px] w-full flex-col">
      <div className="mb-1 flex flex-wrap items-center gap-x-3.5 gap-y-1">
        {legend.map((item) => (
          <span key={item.key} className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500">
            <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
              dy={4}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#94a3b8' }}
              width={36}
              tickCount={5}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip valueFormatter={(value) => `${Number(value)} docs`} />} />
            <Line
              type="monotone"
              dataKey="successful"
              name="Successful"
              stroke="#22c55e"
              strokeWidth={2.2}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="flagged"
              name="Flagged"
              stroke="#f59e0b"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="failed"
              name="Failed"
              stroke="#ef4444"
              strokeWidth={2}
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
