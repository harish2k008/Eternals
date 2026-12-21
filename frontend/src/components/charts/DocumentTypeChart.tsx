import { useEffect, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { ChartTooltip } from './ChartTooltip';

export interface DocumentTypeDatum {
  name: string;
  value: number;
  color: string;
}

export function DocumentTypeChart({ data }: { data: DocumentTypeDatum[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);

  useEffect(() => {
    setActiveIndex(null);
  }, [data]);

  const active = activeIndex !== null ? data[activeIndex] : null;

  return (
    <div className="flex h-[224px] w-full flex-col">
      <div className="relative h-[146px] w-full shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              content={
                <ChartTooltip
                  valueFormatter={(value) => `${Number(value).toLocaleString()} documents`}
                />
              }
            />
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={44}
              outerRadius={64}
              paddingAngle={2}
              stroke="#ffffff"
              strokeWidth={2}
              onMouseEnter={(_, index) => setActiveIndex(index)}
              onMouseLeave={() => setActiveIndex(null)}
              isAnimationActive={false}
            >
              {data.map((item, index) => (
                <Cell
                  key={item.name}
                  fill={item.color}
                  fillOpacity={activeIndex === null || activeIndex === index ? 1 : 0.35}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[18px] font-bold leading-none tracking-[-0.02em] text-slate-900">
            {active ? active.value.toLocaleString() : total.toLocaleString()}
          </span>
          <span className="mt-1 max-w-[116px] truncate text-[9px] font-medium uppercase tracking-[0.05em] text-slate-400">
            {active ? active.name : 'Total documents'}
          </span>
        </div>
      </div>

      <div className="mt-2 grid flex-1 grid-cols-2 content-center gap-x-3 gap-y-1">
        {data.map((item, index) => {
          const percent = total > 0 ? (item.value / total) * 100 : 0;
          return (
            <button
              key={item.name}
              type="button"
              onMouseEnter={() => setActiveIndex(index)}
              onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex(null)}
              className="flex items-center justify-between gap-2 rounded px-1 py-0.5 text-left transition hover:bg-slate-50"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-sm"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate text-[10.5px] font-medium text-slate-600">{item.name}</span>
              </span>
              <span className="text-[10px] font-semibold tabular-nums text-slate-500">
                {percent.toFixed(0)}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
