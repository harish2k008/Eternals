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
          <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10.5, fill: '#94a3b8' }}
            tickFormatter={(value) => `${value}s`}
            domain={[0, Math.ceil(maxVal * 1.15)]}
          />
          <YAxis
            type="category"
            dataKey="type"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: '#64748b' }}
            width={108}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            content={<ChartTooltip valueFormatter={(value) => `${Number(value)} seconds`} />}
          />
          <Bar
            dataKey="seconds"
            name="Avg. duration"
            fill="#3b82f6"
            radius={[0, 4, 4, 0]}
            barSize={16}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
