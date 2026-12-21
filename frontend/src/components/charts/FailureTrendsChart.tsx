import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip } from './ChartTooltip';

export interface FailureTrendPoint {
  month: string;
  failed: number;
  flagged: number;
}

export function FailureTrendsChart({ data }: { data: FailureTrendPoint[] }) {
  return (
    <div className="h-[256px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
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
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            content={<ChartTooltip valueFormatter={(value) => `${Number(value)} documents`} />}
          />
          <Legend
            verticalAlign="top"
            align="right"
            height={26}
            iconType="circle"
            iconSize={7}
            wrapperStyle={{ fontSize: 10.5, color: '#64748b', top: -6 }}
          />
          <Bar
            dataKey="failed"
            name="Failed validations"
            fill="#ef4444"
            radius={[4, 4, 0, 0]}
            maxBarSize={20}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="flagged"
            name="Flagged for review"
            stroke="#f59e0b"
            strokeWidth={2.2}
            dot={{ r: 3, strokeWidth: 0, fill: '#f59e0b' }}
            activeDot={{ r: 4.5, strokeWidth: 0 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
