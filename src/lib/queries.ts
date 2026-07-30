import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { trackError } from "@/lib/error-tracking";
import type { JsonValue } from "@/lib/openapi";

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
