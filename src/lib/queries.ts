import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { trackError } from "@/lib/error-tracking";
import type { JsonValue } from "@/lib/openapi";

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}


export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  target_api_url: string;
  openapi_spec: JsonValue;
  created_at: string;
  updated_at: string;
}

export interface DriftEventRow {
  id: string;
  project_id: string;
  method: string;
  endpoint: string;
  status_code: number | null;
  severity: string;
  instance_path: string | null;
  expected_type: string | null;
  actual_value: string | null;
  message: string;
  latency_ms: number | null;
  created_at: string;
}

export const projectsQuery = queryOptions({
  queryKey: ["projects", "user"],
  queryFn: async (): Promise<ProjectRow[]> => {
    try {
      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as ProjectRow[];
    } catch (error) {
      trackError(error as Error, { query: 'projects' });
      throw error;
    }
  },
  staleTime: 30_000,
});

export const recentEventsQuery = (limit = 60) =>
  queryOptions({
    queryKey: ["drift-events", "recent", limit],
    queryFn: async (): Promise<DriftEventRow[]> => {
      try {
        const { data, error } = await supabase
          .from("drift_events")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []) as DriftEventRow[];
      } catch (error) {
        trackError(error as Error, { query: 'recentEvents', limit });
        throw error;
      }
    },
    staleTime: 15_000,
  });

export const projectEventsQuery = (projectId: string | undefined) =>
  queryOptions({
    queryKey: ["drift-events", "project", projectId],
    enabled: Boolean(projectId),
    queryFn: async (): Promise<DriftEventRow[]> => {
      try {
        const { data, error } = await supabase
          .from("drift_events")
          .select("*")
          .eq("project_id", projectId as string)
          .order("created_at", { ascending: false })
          .limit(300);
        if (error) throw new Error(error.message);
        return (data ?? []) as DriftEventRow[];
      } catch (error) {
        trackError(error as Error, { query: 'projectEvents', projectId });
        throw error;
      }
    },
    staleTime: 15_000,
  });

export const paginatedEventsQuery = (opts: {
  projectId?: string;
  page: number;
  pageSize: number;
  severity?: string;
  search?: string;
}) =>
  queryOptions({
    queryKey: ["drift-events", "paginated", opts],
    queryFn: async (): Promise<PaginatedResult<DriftEventRow>> => {
      try {
        let query = supabase
          .from("drift_events")
          .select("*", { count: "exact" });

        if (opts.projectId) {
          query = query.eq("project_id", opts.projectId);
        }

        if (opts.severity && opts.severity !== "all") {
          query = query.eq("severity", opts.severity);
        }

        if (opts.search) {
          const needle = opts.search.trim();
          if (needle) {
            query = query.or(`endpoint.ilike.%${needle}%,message.ilike.%${needle}%,instance_path.ilike.%${needle}%`);
          }
        }

        query = query.order("created_at", { ascending: false });

        const from = (opts.page - 1) * opts.pageSize;
        const to = from + opts.pageSize - 1;
        query = query.range(from, to);

        const { data, error, count } = await query;

        if (error) throw new Error(error.message);

        const total = count ?? 0;
        const totalPages = Math.max(1, Math.ceil(total / opts.pageSize));

        return {
          data: (data ?? []) as DriftEventRow[],
          total,
          page: opts.page,
          pageSize: opts.pageSize,
          totalPages,
        };
      } catch (error) {
        trackError(error as Error, { query: 'paginatedEvents', opts });
        throw error;
      }
    },
    staleTime: 15_000,
  });

export type Severity = "high" | "medium" | "low";

export function severityRank(severity: string): number {
  return severity === "high" ? 0 : severity === "medium" ? 1 : 2;
}

export function relativeTime(iso: string): string {
  const deltaSeconds = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (deltaSeconds < 60) return `${deltaSeconds}s ago`;
  const minutes = Math.round(deltaSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
