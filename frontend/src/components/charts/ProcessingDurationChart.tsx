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

export interface DurationPoint {
  type: string;
  seconds: number;
}

export function ProcessingDurationChart({ data }: { data: DurationPoint[] }) {
  const maxVal = Math.max(10, ...data.map((d) => d.seconds));
  return (
    <div className="h-[256px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 20, left: 2, bottom: 0 }}
        >
          <CartesianGrid stroke="#f1f5f9" horizontal={false} />
          <XAxis
            type="number"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10.5, fill: '#64748b' }}
            tickFormatter={(value) => `${value}s`}
            domain={[0, Math.ceil(maxVal * 1.15)]}
          />
          <YAxis
            type="category"
            dataKey="type"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: '#475569' }}
            width={108}
          />
          <Tooltip
            cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
            content={<ChartTooltip valueFormatter={(value) => `${Number(value)} seconds`} />}
          />
          <Bar
            dataKey="seconds"
            name="Avg. duration"
            fill="#334155"
            radius={[0, 2, 2, 0]}
            barSize={14}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
