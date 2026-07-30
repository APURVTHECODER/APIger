import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { AppShell } from "@/components/app-shell";
import { TableSkeleton } from "@/components/skeletons";
import { projectsQuery, recentEventsQuery } from "@/lib/queries";
import { listOperations, specVersion } from "@/lib/openapi";

export const Route = createFileRoute("/projects/")({
  head: () => ({
    meta: [
      { title: "Projects — DriftGuard proxy inventory" },
      {
        name: "description",
        content:
          "Every proxied API under DriftGuard: upstream target, contract version, documented operations and open drift count.",
      },
      { property: "og:title", content: "Projects — DriftGuard proxy inventory" },
      {
        property: "og:description",
        content: "Proxied APIs with upstream target, contract version and open drift count.",
      },
    ],
  }),
  component: ProjectsPage,
});

function ProjectsPage() {
  const projects = useQuery(projectsQuery);
  const events = useQuery(recentEventsQuery(300));

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-[15px] font-semibold tracking-tight">Projects</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Each project pins an upstream target to an OpenAPI contract enforced at the proxy.
        </p>
      </div>

      <section className="border border-border bg-surface">
        {projects.isLoading ? (
          <TableSkeleton rows={4} />
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="px-4 py-2 font-medium">Project</th>
                <th className="px-3 py-2 font-medium">Upstream</th>
                <th className="px-3 py-2 font-medium">Contract</th>
                <th className="px-3 py-2 text-right font-medium">Operations</th>
                <th className="px-4 py-2 text-right font-medium">Drift</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(projects.data ?? []).map((project) => {
                const drift = (events.data ?? []).filter(
                  (event) => event.project_id === project.id,
                ).length;
                return (
                  <tr key={project.id} className="row-hover">
                    <td className="px-4 py-2.5">
                      <Link
                        to="/projects/$slug"
                        params={{ slug: project.slug }}
                        className="text-[13px] hover:underline"
                      >
                        {project.name}
                      </Link>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {project.slug}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px] text-muted-foreground">
                      {project.target_api_url}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">
                      v{specVersion(project.openapi_spec)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[12px] tabular">
                      {listOperations(project.openapi_spec).length}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono text-[12px] tabular ${
                        drift > 0 ? "text-critical" : "text-ok"
                      }`}
                    >
                      {drift}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </AppShell>
  );
}
