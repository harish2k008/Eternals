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

export interface ThroughputPoint {
  month: string;
  processed: number;
  successRate: number;
}

export function ThroughputChart({ data }: { data: ThroughputPoint[] }) {
  return (
    <div className="h-[256px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10.5, fill: '#94a3b8' }}
            dy={4}
          />
          <YAxis
            yAxisId="left"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10.5, fill: '#94a3b8' }}
            width={38}
            tickCount={5}
            allowDecimals={false}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            domain={[0, 100]}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10.5, fill: '#94a3b8' }}
            tickFormatter={(value) => `${value}%`}
            width={42}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            content={
              <ChartTooltip
                valueFormatter={(value, name) =>
                  name === 'Success rate' ? `${Number(value).toFixed(1)}%` : `${Number(value)} docs`
                }
              />
            }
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
            yAxisId="left"
            dataKey="processed"
            name="Processed"
            fill="#1f2937"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            isAnimationActive={false}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="successRate"
            name="Success rate"
            stroke="#22c55e"
            strokeWidth={2.2}
            dot={{ r: 3, strokeWidth: 0, fill: '#22c55e' }}
            activeDot={{ r: 4.5, strokeWidth: 0 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
