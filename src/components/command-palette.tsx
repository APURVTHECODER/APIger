import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Activity, Boxes, FileJson, Radio } from "lucide-react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { projectsQuery } from "@/lib/queries";
import { listOperations } from "@/lib/openapi";

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { data: projects = [] } = useQuery(projectsQuery);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const go = (to: string) => {
    onOpenChange(false);
    void navigate({ to });
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search projects, endpoints, views…" />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Navigate">
          <CommandItem value="overview drift stream" onSelect={() => go("/")}>
            <Activity className="size-3.5" />
            <span>Drift stream</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Projects">
          {projects.map((project) => (
            <CommandItem
              key={project.id}
              value={`project ${project.name} ${project.slug}`}
              onSelect={() => go(`/projects/${project.slug}`)}
            >
              <Boxes className="size-3.5" />
              <span>{project.name}</span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                {project.slug}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Endpoints">
          {projects.flatMap((project) =>
            listOperations(project.openapi_spec)
              .slice(0, 12)
              .map((operation) => (
                <CommandItem
                  key={`${project.id}-${operation.method}-${operation.path}`}
                  value={`${operation.method} ${operation.path} ${project.name}`}
                  onSelect={() => go(`/projects/${project.slug}`)}
                >
                  <FileJson className="size-3.5" />
                  <span className="font-mono text-xs uppercase text-muted-foreground">
                    {operation.method}
                  </span>
                  <span className="font-mono text-xs">{operation.path}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {project.name}
                  </span>
                </CommandItem>
              )),
          )}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Reference">
          {projects.map((project) => (
            <CommandItem
              key={`ref-${project.id}`}
              value={`api reference docs ${project.name}`}
              onSelect={() => go(`/projects/${project.slug}?tab=reference`)}
            >
              <Radio className="size-3.5" />
              <span>{project.name} — API reference</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
