import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip } from './ChartTooltip';

export interface ProcessingTrendPoint {
  day: string;
  documents: number;
}

export function ProcessingTrendChart({ data }: { data: ProcessingTrendPoint[] }) {
  return (
    <div className="h-[224px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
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
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.1)' }}
            content={<ChartTooltip valueFormatter={(value) => `${Number(value)} documents`} />}
          />
          <Bar
            dataKey="documents"
            name="Documents"
            fill="#22c55e"
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
