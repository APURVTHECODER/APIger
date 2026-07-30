import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { type DriftEventRow } from "@/lib/queries";

const chartConfig = {
  high: { label: "High Severity", color: "#e85d5d" },
  medium: { label: "Medium Severity", color: "#d4a843" },
  low: { label: "Low Severity", color: "#5dbea3" },
};

export function DriftOverTimeChart({ events }: { events: DriftEventRow[] }) {
  const data = useMemo(() => {
    const grouped = new Map<string, { date: string; high: number; medium: number; low: number }>();
    
    // Create last 7 days buckets
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      grouped.set(key, { date: key, high: 0, medium: 0, low: 0 });
    }

    events.forEach((e) => {
      const d = new Date(e.created_at);
      const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      if (grouped.has(key)) {
        const item = grouped.get(key)!;
        const sev = e.severity as "high" | "medium" | "low";
        if (sev in item) item[sev] += 1;
      }
    });

    return Array.from(grouped.values());
  }, [events]);

  if (!events.length) return null;

  return (
    <div className="border border-border bg-surface p-4">
      <p className="mb-4 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        Drift Over Time
      </p>
      <ChartContainer config={chartConfig} className="h-[250px] w-full">
        <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis 
            dataKey="date" 
            tickLine={false} 
            axisLine={false} 
            tickMargin={8} 
            className="font-mono text-[10px]" 
          />
          <YAxis 
            tickLine={false} 
            axisLine={false} 
            tickMargin={8} 
            className="font-mono text-[10px]" 
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Area type="monotone" dataKey="high" stackId="1" stroke="var(--color-high)" fill="var(--color-high)" />
          <Area type="monotone" dataKey="medium" stackId="1" stroke="var(--color-medium)" fill="var(--color-medium)" />
          <Area type="monotone" dataKey="low" stackId="1" stroke="var(--color-low)" fill="var(--color-low)" />
        </AreaChart>
      </ChartContainer>
    </div>
  );
}

export function DriftByEndpointChart({ events }: { events: DriftEventRow[] }) {
  const data = useMemo(() => {
    const grouped = new Map<
      string,
      { endpoint: string; high: number; medium: number; low: number; total: number }
    >();
    
    events.forEach((e) => {
      const key = `${e.method} ${e.endpoint}`;
      if (!grouped.has(key)) {
        grouped.set(key, { endpoint: key, high: 0, medium: 0, low: 0, total: 0 });
      }
      const item = grouped.get(key)!;
      const sev = e.severity as "high" | "medium" | "low";
      if (sev in item) item[sev] += 1;
      item.total += 1;
    });

    return Array.from(grouped.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [events]);

  if (!events.length) return null;

  return (
    <div className="border border-border bg-surface p-4">
      <p className="mb-4 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        Top Endpoints by Drift
      </p>
      <ChartContainer config={chartConfig} className="h-[250px] w-full">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" hide />
          <YAxis 
            dataKey="endpoint" 
            type="category" 
            tickLine={false} 
            axisLine={false} 
            tickMargin={8}
            width={120}
            className="font-mono text-[10px]"
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="high" stackId="1" fill="var(--color-high)" />
          <Bar dataKey="medium" stackId="1" fill="var(--color-medium)" />
          <Bar dataKey="low" stackId="1" fill="var(--color-low)" />
        </BarChart>
      </ChartContainer>
    </div>
  );
}
