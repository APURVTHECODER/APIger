import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { ApiReference } from "@/components/api-reference";
import { DriftTable } from "@/components/drift-table";
import { MethodTag } from "@/components/severity-badge";
import { Shimmer, TableSkeleton } from "@/components/skeletons";
import { projectEventsQuery, projectsQuery } from "@/lib/queries";
import { listOperations, specTitle, specVersion } from "@/lib/openapi";
import { cn } from "@/lib/utils";

type Tab = "events" | "endpoints" | "reference" | "proxy";

const TABS: { id: Tab; label: string }[] = [
  { id: "events", label: "Drift" },
  { id: "endpoints", label: "Endpoints" },
  { id: "reference", label: "API reference" },
  { id: "proxy", label: "Proxy" },
];

export const Route = createFileRoute("/projects/$slug")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.slug} — DriftGuard project` },
      {
        name: "description",
        content: `Contract drift, documented endpoints and the live API reference for the ${params.slug} proxy in DriftGuard.`,
      },
      { property: "og:title", content: `${params.slug} — DriftGuard project` },
      {
        property: "og:description",
        content: `Contract drift and API reference for the ${params.slug} proxy.`,
      },
    ],
  }),
  component: ProjectPage,
});

function CopyRow({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 border border-border bg-background px-3 py-2">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px]">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }}
        className="text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Copy"
      >
        {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

function ProjectPage() {
  const { slug } = Route.useParams();
  const [tab, setTab] = useState<Tab>("events");

  const projects = useQuery(projectsQuery);
  const project = useMemo(
    () => (projects.data ?? []).find((candidate) => candidate.slug === slug) ?? null,
    [projects.data, slug],
  );
  const events = useQuery(projectEventsQuery(project?.id));

  const operations = useMemo(
    () => (project ? listOperations(project.openapi_spec) : []),
    [project],
  );

  if (projects.isLoading) {
    return (
      <AppShell>
        <Shimmer className="h-5 w-56" />
        <Shimmer className="mt-3 h-3 w-80" />
        <div className="mt-6 border border-border bg-surface">
          <TableSkeleton rows={8} />
        </div>
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell>
        <p className="text-[13px] text-muted-foreground">
          No project matches <span className="font-mono">{slug}</span>.{" "}
          <Link to="/projects" className="text-foreground underline">
            Back to projects
          </Link>
        </p>
      </AppShell>
    );
  }

  const proxyUrl = `${typeof window === "undefined" ? "" : window.location.origin}/api/public/proxy/${project.id}/charges`;

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[15px] font-semibold tracking-tight">{project.name}</h1>
            <span className="rounded-sm border border-border px-1.5 py-px font-mono text-[10px] text-muted-foreground">
              v{specVersion(project.openapi_spec)}
            </span>
          </div>
          <p className="mt-1 font-mono text-[12px] text-muted-foreground">
            {specTitle(project.openapi_spec)} → {project.target_api_url}
          </p>
        </div>
        <div className="flex items-center gap-6 font-mono text-[11px] text-muted-foreground tabular">
          <span>{operations.length} operations</span>
          <span className={(events.data?.length ?? 0) > 0 ? "text-critical" : "text-ok"}>
            {events.data?.length ?? 0} drift events
          </span>
        </div>
      </div>

      <nav className="mb-4 flex items-center gap-1 border-b border-border">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "-mb-px border-b px-3 py-2 text-[13px] transition-colors",
              tab === item.id
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "events" && (
        <DriftTable
          events={events.data ?? []}
          projects={projects.data ?? []}
          isLoading={events.isLoading}
        />
      )}

      {tab === "endpoints" && (
        <section className="border border-border bg-surface">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="px-4 py-2 font-medium">Method</th>
                <th className="px-3 py-2 font-medium">Path</th>
                <th className="px-3 py-2 font-medium">Operation</th>
                <th className="px-3 py-2 font-medium">Summary</th>
                <th className="px-4 py-2 text-right font-medium">Drift</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {operations.map((operation) => {
                const drift = (events.data ?? []).filter(
                  (event) =>
                    event.endpoint === operation.path &&
                    event.method.toLowerCase() === operation.method,
                ).length;
                return (
                  <tr key={`${operation.method}-${operation.path}`} className="row-hover">
                    <td className="px-4 py-2">
                      <MethodTag method={operation.method} />
                    </td>
                    <td className="px-3 py-2 font-mono text-[12px]">{operation.path}</td>
                    <td className="px-3 py-2 font-mono text-[12px] text-muted-foreground">
                      {operation.operationId ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[12px] text-muted-foreground">
                      {operation.summary ?? "—"}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2 text-right font-mono text-[12px] tabular",
                        drift > 0 ? "text-critical" : "text-muted-foreground",
                      )}
                    >
                      {drift}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {tab === "reference" && <ApiReference spec={project.openapi_spec} />}

      {tab === "proxy" && (
        <section className="space-y-4 border border-border bg-surface p-5">
          <div>
            <h2 className="text-[13px] font-medium">Point your client at the proxy</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Requests are forwarded verbatim to{" "}
              <span className="font-mono">{project.target_api_url}</span>. Validation and
              persistence run after the response is flushed, so added latency stays at the
              network hop only.
            </p>
          </div>
          <CopyRow value={proxyUrl} />
          <CopyRow value={`curl -s "${proxyUrl}"`} />
          <dl className="grid gap-3 border-t border-border pt-4 text-[12px] sm:grid-cols-3">
            {[
              ["Schema cache", "compiled ajv validators, LRU keyed by project:path:method:status"],
              ["Failure mode", "validation or database errors are logged, traffic is never dropped"],
              ["Response headers", "x-driftguard-project, x-driftguard-latency"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-1 text-muted-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </AppShell>
  );
}
