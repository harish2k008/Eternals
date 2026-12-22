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
          <Tooltip
            cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
            content={<ChartTooltip valueFormatter={(value) => `${Number(value)} documents`} />}
          />
          <Bar
            dataKey="documents"
            name="Documents"
            fill="#334155"
            radius={[2, 2, 0, 0]}
            maxBarSize={26}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
