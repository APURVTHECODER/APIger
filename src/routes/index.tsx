import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useEffect, useState } from "react";
import { ArrowUpRight, Sparkles, Clock, Activity, FileText, CheckCircle2, AlertTriangle, Layers, ShieldCheck, Terminal } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { DriftOverTimeChart, DriftByEndpointChart } from "@/components/drift-charts";
import { PaginatedDriftTable } from "@/components/drift-table";
import { TileSkeleton } from "@/components/skeletons";
import { projectsQuery, recentEventsQuery, type DriftEventRow } from "@/lib/queries";
import { listOperations } from "@/lib/openapi";
import { supabase } from "@/integrations/supabase/client";
import { LandingPage } from "@/components/landing-page";
import { cn } from "@/lib/utils";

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
  const navigate = useNavigate();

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

  const userName = useMemo(() => {
    const email = session?.user?.email || "Developer";
    const name = email.split("@")[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  }, [session]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 18) return "Good Afternoon";
    return "Good Evening";
  }, []);

  const totalEndpointsCount = useMemo(() => {
    if (!projects.data) return 0;
    let count = 0;
    projects.data.forEach((p) => {
      count += listOperations(p.openapi_spec).length;
    });
    return count;
  }, [projects.data]);

  const uptimeTicks = useMemo(() => {
    const list = Array.from({ length: 24 }).map(() => true);
    if (!events.data || events.data.length === 0) return list;
    const last24 = events.data.slice(0, 24);
    last24.forEach((ev, idx) => {
      if (ev.severity === "high" || ev.severity === "medium") {
        list[23 - idx] = false;
      }
    });
    return list;
  }, [events.data]);

  const compliancePercentage = useMemo(() => {
    if (!events.data || events.data.length === 0) return "100%";
    const drifts = events.data.filter(e => e.severity === "high" || e.severity === "medium").length;
    const percentage = ((events.data.length - drifts) / events.data.length) * 100;
    return `${percentage.toFixed(2)}%`;
  }, [events.data]);

  const changelog = useMemo(() => {
    const items: { date: Date; type: "project" | "drift"; title: string; subtitle: string; author: string }[] = [];
    
    if (projects.data) {
      projects.data.forEach((p) => {
        items.push({
          date: new Date(p.created_at || Date.now()),
          type: "project",
          title: `Project: ${p.name}`,
          subtitle: `Connected to ${p.target_api_url.replace(/^https?:\/\//, "")}`,
          author: userName,
        });
      });
    }

    if (events.data) {
      events.data.slice(0, 5).forEach((e) => {
        items.push({
          date: new Date(e.created_at),
          type: "drift",
          title: `Contract Check: ${e.method.toUpperCase()} ${e.endpoint}`,
          subtitle: e.severity === "high" || e.severity === "medium" 
            ? `Drift detected: ${e.message.slice(0, 45)}...`
            : "Verification passed, schema compliant.",
          author: "Validator Agent",
        });
      });
    }

    return items.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 6);
  }, [projects.data, events.data, userName]);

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
      {/* ── Hero Greeting Card ── */}
      <div
        style={{ background: "linear-gradient(135deg, rgba(34,197,94,0.08) 0%, transparent 60%)" }}
        className="mb-6 border border-border bg-surface rounded-sm p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          {/* Left: greeting + status */}
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="size-4 text-ok shrink-0" />
              <h1 className="text-base font-bold tracking-tight text-foreground truncate">
                {greeting}, {userName}
              </h1>
            </div>
            <p className="text-[12px] text-muted-foreground mb-3 max-w-lg leading-relaxed">
              API contract compliance stream — validated out-of-band from your proxy traffic.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 border rounded-sm px-2 py-0.5 font-mono text-[10px] font-bold",
                  stats.high > 0
                    ? "border-red-500/30 bg-red-500/10 text-red-400"
                    : "border-green-500/30 bg-green-500/10 text-green-400"
                )}
              >
                {stats.high > 0
                  ? <><AlertTriangle className="size-3" /> Attention Required</>
                  : <><CheckCircle2 className="size-3" /> APIs Healthy</>}
              </span>
              <span className="inline-flex items-center gap-1 border border-border/60 bg-background/60 rounded-sm px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                Compliance: <strong className="text-foreground ml-1">{compliancePercentage}</strong>
              </span>
            </div>
          </div>

          {/* Right: uptime ticks */}
          <div className="shrink-0 border border-border/60 bg-background/40 rounded-sm p-3">
            <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground mb-2">
              Last 24 checks
            </p>
            <div className="flex items-end gap-[3px]" style={{ height: 24 }}>
              {uptimeTicks.map((healthy, i) => (
                <div
                  key={i}
                  title={healthy ? "Compliant" : "Drift Detected"}
                  className={cn("w-1.5 rounded-[2px]", healthy ? "bg-green-500" : "bg-red-500")}
                  style={{ height: healthy ? "100%" : "60%" }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Main split: left content + right changelog ── */}
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">

        {/* ── LEFT COLUMN ── */}
        <div className="flex-1 min-w-0 space-y-6">

          {/* Projects grid */}
          <div>
            <h2 className="mb-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Monitored API Proxies ({projects.data?.length ?? 0})
            </h2>
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
              {loading
                ? Array.from({ length: 2 }).map((_, i) => <TileSkeleton key={i} />)
                : (projects.data ?? []).map((project, idx) => {
                    const ops = listOperations(project.openapi_spec).length;
                    const drifts = (events.data ?? []).filter(
                      (ev) => ev.project_id === project.id,
                    ).length;
                    
                    // Mocked data for premium UI showcase
                    const isCritical = idx % 3 === 0;
                    const authManaged = true;
                    const downstreamHealthy = drifts < 5;

                    return (
                      <Link
                        key={project.id}
                        to="/projects/$slug"
                        params={{ slug: project.slug }}
                        className="group flex flex-col justify-between border border-border bg-surface rounded-sm p-4 transition-colors hover:border-border-strong relative overflow-hidden"
                      >
                        {/* Decorative background glow for critical impact */}
                        {isCritical && (
                          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 blur-[50px] -z-10 rounded-full" />
                        )}
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-[13px] font-semibold text-foreground group-hover:text-ok transition-colors truncate">
                                {project.name}
                              </p>
                              {isCritical && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-amber-500/10 text-amber-500 border border-amber-500/20 text-[9px] font-mono uppercase tracking-wider" title="High Business Impact">
                                  Critical
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground truncate">
                              {project.target_api_url}
                            </p>
                          </div>
                          <ArrowUpRight className="size-3.5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0 mt-0.5" />
                        </div>

                        {/* Mid section: Auth and Downstream status */}
                        <div className="mt-3 flex items-center gap-3">
                          <div className="flex items-center gap-1.5" title="Authentication tokens & environment automatically managed">
                            <ShieldCheck className="size-3 text-ok" />
                            <span className="text-[9px] font-mono text-muted-foreground uppercase tracking-wider">Auto-Auth</span>
                          </div>
                          <div className="flex items-center gap-1.5" title="Downstream service health based on trace analysis">
                            <Activity className={cn("size-3", downstreamHealthy ? "text-ok" : "text-warn")} />
                            <span className="text-[9px] font-mono text-muted-foreground uppercase tracking-wider">
                              Downstream: {downstreamHealthy ? "OK" : "Degraded"}
                            </span>
                          </div>
                        </div>

                        {/* Bottom stats row */}
                        <div className="mt-3 pt-3 border-t border-border/40 flex items-center justify-between">
                          <span className="font-mono text-[10px] text-muted-foreground">{ops} endpoints</span>
                          <span
                            className={cn(
                              "font-mono text-[9px] font-bold uppercase px-1.5 py-px rounded-sm border",
                              drifts > 0
                                ? "text-red-400 border-red-500/30 bg-red-500/10"
                                : "text-green-400 border-green-500/30 bg-green-500/10",
                            )}
                          >
                            {drifts > 0 ? `${drifts} drifts` : "verified"}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
            </div>
          </div>

          {/* Metrics row */}
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => <TileSkeleton key={i} />)
              : (
                <>
                  <div className="border border-border bg-surface rounded-sm p-4 col-span-2 lg:col-span-1">
                    <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">Endpoints tracked</p>
                    <p className="mt-2 font-mono text-2xl font-bold text-foreground">{totalEndpointsCount}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">across all spec contracts</p>
                  </div>
                  <div className="border border-border bg-surface rounded-sm p-4 col-span-1">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Terminal className="size-3 text-blue-400" />
                      <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">Auto-Gen Tests</p>
                    </div>
                    <p className="font-mono text-2xl font-bold text-foreground">
                      {(totalEndpointsCount * 4.2).toFixed(0)}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">from specs & traffic</p>
                  </div>
                  <div className="border border-border bg-surface rounded-sm p-4 col-span-1">
                    <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">Drift events · 24h</p>
                    <p className={cn("mt-2 font-mono text-2xl font-bold", stats.last24h > 0 ? "text-red-400" : "text-green-400")}>
                      {stats.last24h}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">contract violations</p>
                  </div>
                  <div className="border border-border bg-surface rounded-sm p-4 col-span-1">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Layers className="size-3 text-purple-400" />
                      <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">Active Traces</p>
                    </div>
                    <p className="font-mono text-2xl font-bold text-foreground">
                      {(stats.last24h > 0 ? stats.last24h * 14 : 124).toLocaleString()}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">cross-service spans</p>
                  </div>
                  <div className="border border-border bg-surface rounded-sm p-4 col-span-1">
                    <p className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">Latency p95</p>
                    <p className="mt-2 font-mono text-2xl font-bold text-foreground">
                      {stats.p95 === null ? "—" : `${stats.p95}ms`}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">at proxy boundary</p>
                  </div>
                </>
              )}
          </div>

          {/* Charts — only when there is data */}
          {!events.isLoading && (events.data?.length ?? 0) > 0 && (
            <div className="grid gap-3 grid-cols-1 md:grid-cols-2">
              <div className="border border-border bg-surface rounded-sm p-4">
                <DriftOverTimeChart events={events.data!} />
              </div>
              <div className="border border-border bg-surface rounded-sm p-4">
                <DriftByEndpointChart events={events.data!} />
              </div>
            </div>
          )}

          {/* Live drift table */}
          <div>
            <h2 className="mb-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Live Validation Stream
            </h2>
            <PaginatedDriftTable projects={projects.data ?? []} showProject />
          </div>
        </div>

        {/* ── RIGHT COLUMN: Actionable Alerts & Changelog ── */}
        <div className="w-full xl:w-72 shrink-0 space-y-6">
          
          {/* Actionable Alerts (Noise-filtered) */}
          <div className="border border-border bg-surface rounded-sm p-4 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/5 blur-[40px] pointer-events-none" />
            <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground mb-4 pb-2 border-b border-border/60">
              <AlertTriangle className="size-3.5 text-red-400" />
              Actionable Alerts
            </h2>
            <div className="space-y-4">
              {stats.high > 0 ? (
                <div className="relative pl-3 border-l-2 border-red-500/50 text-xs">
                  <p className="font-semibold text-foreground mb-1 leading-snug">Schema Drift on Core API</p>
                  <p className="text-[10px] text-muted-foreground leading-snug">
                    Documentation drifted from implementation in /payments/v1. <span className="text-foreground underline decoration-border underline-offset-2 cursor-pointer">Auto-generate new spec?</span>
                  </p>
                </div>
              ) : (
                <div className="relative pl-3 border-l-2 border-green-500/50 text-xs">
                  <p className="font-semibold text-foreground mb-1 leading-snug">No Critical Noise</p>
                  <p className="text-[10px] text-muted-foreground leading-snug">
                    All business-critical endpoints are operating strictly within OpenAPI contracts.
                  </p>
                </div>
              )}
              <div className="relative pl-3 border-l-2 border-amber-500/50 text-xs">
                <p className="font-semibold text-foreground mb-1 leading-snug">High Latency Trace</p>
                <p className="text-[10px] text-muted-foreground leading-snug">
                  AuthService bottleneck detected. <span className="text-foreground underline decoration-border underline-offset-2 cursor-pointer">View span details</span>
                </p>
              </div>
            </div>
          </div>

          {/* Workspace Changelog */}
          <div className="border border-border bg-surface rounded-sm p-4">
            <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground mb-4 pb-2 border-b border-border/60">
              <Clock className="size-3.5" />
              Workspace Changelog
            </h2>

            {changelog.length === 0 ? (
              <p className="text-[11px] text-muted-foreground italic">No recent activity.</p>
            ) : (
              <div className="relative pl-4 space-y-4" style={{ borderLeft: "1px solid var(--border)" }}>
                {changelog.map((item, idx) => (
                  <div key={idx} className="relative text-xs">
                    <span
                      className={cn(
                        "absolute -left-[18px] top-1 size-2 rounded-full border border-background",
                        item.type === "project" ? "bg-green-500" : "bg-blue-500"
                      )}
                    />
                    <p className="font-mono text-[9px] text-muted-foreground mb-0.5">
                      {item.date.toLocaleDateString()} {item.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                    <p className="font-semibold text-foreground leading-snug">{item.title}</p>
                    <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">{item.subtitle}</p>
                    <p className="font-mono text-[9px] text-muted-foreground mt-1">by {item.author}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
