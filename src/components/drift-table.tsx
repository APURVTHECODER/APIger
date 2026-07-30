import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { MethodTag, SeverityBadge } from "@/components/severity-badge";
import { DriftDetail } from "@/components/drift-detail";
import { TableSkeleton } from "@/components/skeletons";
import { relativeTime, type DriftEventRow, type ProjectRow } from "@/lib/queries";
import { cn } from "@/lib/utils";

const SEVERITIES = ["all", "high", "medium", "low"] as const;

export function DriftTable({
  events,
  projects,
  isLoading,
  showProject = false,
}: {
  events: DriftEventRow[];
  projects: ProjectRow[];
  isLoading: boolean;
  showProject?: boolean;
}) {
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<DriftEventRow | null>(null);

  const projectName = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) map.set(project.id, project.name);
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return events.filter((event) => {
      if (severity !== "all" && event.severity !== severity) return false;
      if (!needle) return true;
      return `${event.method} ${event.endpoint} ${event.instance_path ?? ""} ${event.message}`
        .toLowerCase()
        .includes(needle);
    });
  }, [events, severity, query]);

  return (
    <section className="border border-border bg-surface">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
        <h2 className="text-[13px] font-medium">Drift events</h2>
        <span className="font-mono text-[11px] text-muted-foreground tabular">
          {filtered.length} / {events.length}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by path or message"
            className="h-7 w-60 rounded-sm border border-border bg-background px-2 font-mono text-[11px] outline-none placeholder:text-muted-foreground focus:border-border-strong"
          />
          <div className="flex items-center rounded-sm border border-border">
            {SEVERITIES.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setSeverity(value)}
                className={cn(
                  "h-7 px-2 font-mono text-[10px] uppercase tracking-widest transition-colors",
                  severity === value
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      </header>

      {isLoading ? (
        <TableSkeleton rows={10} />
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-2 px-4 py-10 text-[13px] text-muted-foreground">
          <AlertTriangle className="size-4" />
          No drift matches the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="px-4 py-2 font-medium">Severity</th>
                <th className="px-3 py-2 font-medium">Method</th>
                <th className="px-3 py-2 font-medium">Endpoint</th>
                <th className="px-3 py-2 font-medium">Pointer</th>
                <th className="px-3 py-2 font-medium">Expected</th>
                <th className="px-3 py-2 font-medium">Received</th>
                {showProject && <th className="px-3 py-2 font-medium">Project</th>}
                <th className="px-3 py-2 text-right font-medium">Latency</th>
                <th className="px-4 py-2 text-right font-medium">Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((event) => (
                <tr
                  key={event.id}
                  onClick={() => setSelected(event)}
                  className="cursor-pointer row-hover"
                >
                  <td className="px-4 py-2">
                    <SeverityBadge severity={event.severity} />
                  </td>
                  <td className="px-3 py-2">
                    <MethodTag method={event.method} />
                  </td>
                  <td className="px-3 py-2 font-mono text-[12px]">{event.endpoint}</td>
                  <td className="px-3 py-2 font-mono text-[12px] text-muted-foreground">
                    {event.instance_path ?? "—"}
                  </td>
                  <td className="px-3 py-2 font-mono text-[12px] text-ok">
                    {event.expected_type ?? "—"}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2 font-mono text-[12px] text-critical">
                    {event.actual_value ?? "—"}
                  </td>
                  {showProject && (
                    <td className="px-3 py-2 text-[12px] text-muted-foreground">
                      {projectName.get(event.project_id) ?? "—"}
                    </td>
                  )}
                  <td className="px-3 py-2 text-right font-mono text-[12px] text-muted-foreground tabular">
                    {event.latency_ms === null ? "—" : `${event.latency_ms}ms`}
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-[12px] text-muted-foreground tabular">
                    {relativeTime(event.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DriftDetail
        event={selected}
        projectName={selected ? (projectName.get(selected.project_id) ?? null) : null}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}
