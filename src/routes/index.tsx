import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { DriftOverTimeChart, DriftByEndpointChart } from "@/components/drift-charts";
import { PaginatedDriftTable } from "@/components/drift-table";
import { TileSkeleton } from "@/components/skeletons";
import { projectsQuery, recentEventsQuery, type DriftEventRow } from "@/lib/queries";
import { listOperations } from "@/lib/openapi";
import { supabase } from "@/integrations/supabase/client";
import { LandingPage } from "@/components/landing-page";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DriftGuard — OpenAPI drift detection stream" },
      {
        name: "description",
        content:
          "Live contract drift stream for proxied APIs: type mismatches, missing fields and enum violations detected against your OpenAPI spec.",
      },
      { property: "og:title", content: "DriftGuard — OpenAPI drift detection stream" },
      {
        property: "og:description",
        content:
          "Live contract drift stream for proxied APIs, validated against your OpenAPI spec in the request path.",
      },
    ],
  }),
  component: StreamPage,
});

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "critical" | "warn" | "ok";
}) {
  const toneClass =
    tone === "critical"
      ? "text-critical"
      : tone === "warn"
        ? "text-warn"
        : tone === "ok"
          ? "text-ok"
          : "text-foreground";
  return (
    <div className="border border-border bg-surface p-4">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <p className={`mt-3 font-mono text-2xl tabular ${toneClass}`}>{value}</p>
      <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function summarise(events: DriftEventRow[]) {
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const last24h = events.filter((event) => new Date(event.created_at).getTime() >= dayAgo);
  const high = last24h.filter((event) => event.severity === "high").length;
  const endpoints = new Set(last24h.map((event) => `${event.method} ${event.endpoint}`));
  const latencies = events
    .map((event) => event.latency_ms)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const p95 = latencies.length
    ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
    : null;
  return { last24h: last24h.length, high, endpoints: endpoints.size, p95 };
}

function StreamPage() {
  const [session, setSession] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setAuthLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  const projects = useQuery(projectsQuery);
  const events = useQuery(recentEventsQuery(120));

  const stats = useMemo(() => summarise(events.data ?? []), [events.data]);
  const loading = events.isLoading || projects.isLoading;

  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!session) {
    return <LandingPage />;
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold tracking-tight">Drift stream</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Response payloads validated against the OpenAPI contract, out of band from the
            proxied request.
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-ok" />
          proxy healthy · validation detached
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, index) => <TileSkeleton key={index} />)
        ) : (
          <>
            <Tile
              label="Drift · 24h"
              value={String(stats.last24h)}
              hint="events written by background workers"
              tone={stats.last24h > 0 ? "warn" : "ok"}
            />
            <Tile
              label="High severity"
              value={String(stats.high)}
              hint="type, enum and required-field breaks"
              tone={stats.high > 0 ? "critical" : "ok"}
            />
            <Tile
              label="Endpoints affected"
              value={String(stats.endpoints)}
              hint="distinct method + path pairs"
            />
            <Tile
              label="Upstream p95"
              value={stats.p95 === null ? "—" : `${stats.p95}ms`}
              hint="measured at the proxy boundary"
            />
          </>
        )}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {(projects.data ?? []).map((project) => {
          const operations = listOperations(project.openapi_spec).length;
          const open = (events.data ?? []).filter(
            (event) => event.project_id === project.id,
          ).length;
          return (
            <Link
              key={project.id}
              to="/projects/$slug"
              params={{ slug: project.slug }}
              className="group border border-border bg-surface p-4 transition-colors hover:border-border-strong"
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[13px] font-medium">{project.name}</p>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {project.target_api_url}
                  </p>
                </div>
                <ArrowUpRight className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground" />
              </div>
              <div className="mt-4 flex items-center gap-4 font-mono text-[11px] text-muted-foreground tabular">
                <span>{operations} operations</span>
                <span className={open > 0 ? "text-critical" : "text-ok"}>{open} drift</span>
              </div>
            </Link>
          );
        })}
      </div>

      {(events.data ?? []).length > 0 && (
        <div className="mb-4 grid gap-3 md:grid-cols-2">
          <DriftOverTimeChart events={events.data!} />
          <DriftByEndpointChart events={events.data!} />
        </div>
      )}

      <PaginatedDriftTable
        projects={projects.data ?? []}
        showProject
      />
    </AppShell>
  );
}
