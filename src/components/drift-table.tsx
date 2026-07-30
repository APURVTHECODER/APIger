import { useMemo, useState } from "react";
import { AlertTriangle, Download, ChevronLeft, ChevronRight } from "lucide-react";

import { useQuery } from "@tanstack/react-query";
import { MethodTag, SeverityBadge } from "@/components/severity-badge";
import { DriftDetail } from "@/components/drift-detail";
import { TableSkeleton } from "@/components/skeletons";
import { relativeTime, paginatedEventsQuery, type DriftEventRow, type ProjectRow } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const SEVERITIES = ["all", "high", "medium", "low"] as const;

export function DriftTable({
  events,
  projects,
  isLoading,
  showProject = false,
  usePaginated = false,
  paginatedData,
  controlledState,
  onStateChange,
}: {
  events: DriftEventRow[];
  projects: ProjectRow[];
  isLoading: boolean;
  showProject?: boolean;
  usePaginated?: boolean;
  paginatedData?: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  controlledState?: {
    page: number;
    pageSize: number;
    query: string;
    severity: string;
  };
  onStateChange?: (state: { page: number; pageSize: number; query: string; severity: string }) => void;
}) {
  const [internalSeverity, setInternalSeverity] = useState<(typeof SEVERITIES)[number]>("all");
  const [internalQuery, setInternalQuery] = useState("");
  const [selected, setSelected] = useState<DriftEventRow | null>(null);

  // Pagination state
  const [internalPage, setInternalPage] = useState(1);
  const [internalPageSize, setInternalPageSize] = useState(25);

  const severity = (controlledState?.severity ?? internalSeverity) as typeof SEVERITIES[number];
  const query = controlledState?.query ?? internalQuery;
  const page = controlledState?.page ?? internalPage;
  const pageSize = controlledState?.pageSize ?? internalPageSize;

  const updateState = (updates: Partial<{ page: number; pageSize: number; query: string; severity: string }>) => {
    const newState = { page, pageSize, query, severity, ...updates };
    if (onStateChange) {
      onStateChange(newState);
    } else {
      if (updates.severity !== undefined) setInternalSeverity(updates.severity as typeof SEVERITIES[number]);
      if (updates.query !== undefined) setInternalQuery(updates.query);
      if (updates.page !== undefined) setInternalPage(updates.page);
      if (updates.pageSize !== undefined) setInternalPageSize(updates.pageSize);
    }
  };

  const projectName = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) map.set(project.id, project.name);
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    if (usePaginated) return events;
    const needle = query.trim().toLowerCase();
    return events.filter((event) => {
      if (severity !== "all" && event.severity !== severity) return false;
      if (!needle) return true;
      return `${event.method} ${event.endpoint} ${event.instance_path ?? ""} ${event.message}`
        .toLowerCase()
        .includes(needle);
    });
  }, [events, severity, query, usePaginated]);

  // Paginated slice
  const totalPages = usePaginated ? (paginatedData?.totalPages ?? 1) : Math.max(1, Math.ceil(filtered.length / pageSize));
  const totalItems = usePaginated ? (paginatedData?.total ?? 0) : events.length;

  const paginatedEvents = useMemo(() => {
    if (usePaginated) return events;
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize, usePaginated, events]);

  const exportCSV = () => {
    const headers = ["Severity", "Method", "Endpoint", "Pointer", "Expected", "Received", "Message", "Latency (ms)", "Timestamp"];
    const rows = filtered.map((e) => [
      e.severity,
      e.method,
      `"${e.endpoint}"`,
      `"${e.instance_path ?? ""}"`,
      `"${e.expected_type ?? ""}"`,
      `"${e.actual_value ?? ""}"`,
      `"${e.message.replace(/"/g, '""')}"`,
      e.latency_ms ?? "",
      e.created_at,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `driftguard-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `driftguard-report-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="border border-border bg-surface">
      <header className="flex flex-col md:flex-row md:items-center gap-3 border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-medium">Drift events</h2>
          <span className="font-mono text-[11px] text-muted-foreground tabular">
            {usePaginated ? (paginatedData?.total ?? 0) : filtered.length} / {totalItems}
          </span>
        </div>

        <div className="md:ml-auto flex flex-col sm:flex-row gap-2">
          <input
            value={query}
            onChange={(event) => {
              updateState({ query: event.target.value, page: 1 });
            }}
            placeholder="Filter by path or message"
            className="h-7 w-full sm:w-52 rounded-sm border border-border bg-background px-2 font-mono text-[11px] outline-none placeholder:text-muted-foreground focus:border-border-strong"
          />
          <div className="flex items-center gap-2 justify-between sm:justify-start">
            <div className="flex items-center rounded-sm border border-border">
              {SEVERITIES.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    updateState({ severity: value, page: 1 });
                  }}
                  className={cn(
                    "h-7 px-1.5 sm:px-2 font-mono text-[10px] uppercase tracking-widest transition-colors",
                    severity === value
                      ? "bg-accent text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value === "medium" ? <span className="sm:hidden">med</span> : value}
                </button>
              ))}
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs">
                  <Download className="size-3.5" /> <span className="hidden sm:inline">Export</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="text-xs">
                <DropdownMenuItem onClick={exportCSV}>Export as CSV (.csv)</DropdownMenuItem>
                <DropdownMenuItem onClick={exportJSON}>Export as JSON (.json)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {isLoading ? (
        <TableSkeleton rows={10} />
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center px-4 py-16 text-muted-foreground bg-surface/50 border-t border-border animate-fade-in">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-ok/10 text-ok mb-3">
            ✓
          </span>
          <span className="text-[12px] font-bold text-foreground">Your API contract is secure!</span>
          <p className="text-[11px] text-muted-foreground max-w-sm mt-1 leading-normal">
            No contract drift events have been logged yet. Send a request containing schema mismatches through your proxy URL to see real-time drift reporting in action.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-2 px-4 py-10 text-[13px] text-muted-foreground border-t border-border">
          <AlertTriangle className="size-4" />
          No drift matches the current filter.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Severity</th>
                  <th className="px-3 py-2 font-medium hidden md:table-cell">Method</th>
                  <th className="px-3 py-2 font-medium">Endpoint</th>
                  <th className="px-3 py-2 font-medium hidden md:table-cell">Pointer</th>
                  <th className="px-3 py-2 font-medium hidden md:table-cell">Expected</th>
                  <th className="px-3 py-2 font-medium hidden md:table-cell">Received</th>
                  {showProject && <th className="px-3 py-2 font-medium hidden md:table-cell">Project</th>}
                  <th className="px-3 py-2 text-right font-medium hidden md:table-cell">Latency</th>
                  <th className="px-4 py-2 text-right font-medium">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginatedEvents.map((event) => (
                  <tr
                    key={event.id}
                    onClick={() => setSelected(event)}
                    className="cursor-pointer row-hover"
                  >
                    <td className="px-4 py-2">
                      <SeverityBadge severity={event.severity} />
                    </td>
                    <td className="px-3 py-2 hidden md:table-cell">
                      <MethodTag method={event.method} />
                    </td>
                    <td className="px-3 py-2 font-mono text-[12px]">
                      <div className="flex items-center gap-2">
                        <div className="md:hidden"><MethodTag method={event.method} /></div>
                        <span className="truncate-text max-w-[120px] sm:max-w-[200px] md:max-w-none">{event.endpoint}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[12px] text-muted-foreground hidden md:table-cell">
                      {event.instance_path ?? "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-[12px] text-ok hidden md:table-cell">
                      {event.expected_type ?? "—"}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2 font-mono text-[12px] text-critical hidden md:table-cell">
                      {event.actual_value ?? "—"}
                    </td>
                    {showProject && (
                      <td className="px-3 py-2 text-[12px] text-muted-foreground hidden md:table-cell">
                        {projectName.get(event.project_id) ?? "—"}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right font-mono text-[12px] text-muted-foreground tabular hidden md:table-cell">
                      {event.latency_ms === null ? "—" : `${event.latency_ms}ms`}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-[12px] text-muted-foreground tabular whitespace-nowrap">
                      {relativeTime(event.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <footer className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  updateState({ pageSize: Number(e.target.value), page: 1 });
                }}
                className="rounded-sm border border-border bg-background px-1 py-0.5 font-mono text-[11px]"
              >
                {[10, 25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-6 w-6"
                  disabled={page <= 1}
                  onClick={() => updateState({ page: Math.max(1, page - 1) })}
                >
                  <ChevronLeft className="size-3" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-6 w-6"
                  disabled={page >= totalPages}
                  onClick={() => updateState({ page: Math.min(totalPages, page + 1) })}
                >
                  <ChevronRight className="size-3" />
                </Button>
              </div>
            </div>
          </footer>
        </>
      )}

      <DriftDetail
        event={selected}
        projectName={selected ? (projectName.get(selected.project_id) ?? null) : null}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}

export function PaginatedDriftTable({
  projectId,
  projects,
  showProject = false,
}: {
  projectId?: string;
  projects: ProjectRow[];
  showProject?: boolean;
}) {
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const paginatedQuery = useQuery(
    paginatedEventsQuery({
      projectId,
      page,
      pageSize,
      severity,
      search: query,
    })
  );

  const paginatedData = paginatedQuery.data;

  return (
    <DriftTable
      events={paginatedData?.data ?? []}
      projects={projects}
      isLoading={paginatedQuery.isLoading}
      showProject={showProject}
      usePaginated
      paginatedData={paginatedData}
      controlledState={{ page, pageSize, query, severity }}
      onStateChange={({ page, pageSize, query, severity }) => {
        setPage(page);
        setPageSize(pageSize);
        setQuery(query);
        setSeverity(severity as (typeof SEVERITIES)[number]);
      }}
    />
  );
}
