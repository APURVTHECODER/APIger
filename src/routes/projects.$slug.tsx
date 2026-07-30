import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Check, Copy, Send, Settings, Trash2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { ApiReference } from "@/components/api-reference";
import { PaginatedDriftTable } from "@/components/drift-table";
import { MethodTag } from "@/components/severity-badge";
import { Shimmer, TableSkeleton } from "@/components/skeletons";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { projectEventsQuery, projectsQuery } from "@/lib/queries";
import { listOperations, parseOpenApiSpec, specTitle, specVersion, type OperationSummary, diffSpecs, type SpecDiff, inferSpecFromJson } from "@/lib/openapi";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Tab = "events" | "endpoints" | "playground" | "reference" | "proxy" | "settings";

const TABS: { id: Tab; label: string }[] = [
  { id: "events", label: "Drift" },
  { id: "endpoints", label: "Endpoints" },
  { id: "playground", label: "Playground" },
  { id: "reference", label: "API reference" },
  { id: "proxy", label: "Proxy Setup" },
  { id: "settings", label: "Settings" },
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
      <code className="min-w-0 flex-1 break-all font-mono text-[12px]">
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

function generateCodeSnippet(opts: {
  method: string;
  baseUrl: string;
  path: string;
  pathParams: Record<string, string>;
  queryParams: string;
  headers: string;
  body: string;
  mock: boolean;
}): Record<string, string> {
  const { method, baseUrl, path, pathParams, queryParams, headers, body, mock } = opts;

  // Resolve path parameters
  let resolvedPath = path;
  for (const [k, v] of Object.entries(pathParams)) {
    resolvedPath = resolvedPath.replace(`{${k}}`, encodeURIComponent(v || `{${k}}`));
  }

  // Build query string
  const queryParts: string[] = [];
  if (mock) {
    queryParts.push("mock=true");
  }
  try {
    const qObj = JSON.parse(queryParams);
    for (const [k, v] of Object.entries(qObj)) {
      if (v) queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
  } catch {}

  const fullUrl = queryParts.length > 0
    ? `${baseUrl}${resolvedPath}?${queryParts.join("&")}`
    : `${baseUrl}${resolvedPath}`;

  // Parse headers
  let parsedHeaders: Record<string, string> = { "Content-Type": "application/json" };
  try {
    parsedHeaders = { ...parsedHeaders, ...JSON.parse(headers) };
  } catch {}

  // 1. Curl
  let curlHeaders = Object.entries(parsedHeaders)
    .map(([k, v]) => `  -H "${k}: ${v}"`)
    .join(" \\\n");
  if (curlHeaders) curlHeaders = "\n" + curlHeaders;
  
  let curlBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && body) {
    curlBody = ` \\\n  -d '${body.replace(/'/g, "'\\''")}'`;
  }
  const curl = `curl -X ${method.toUpperCase()} "${fullUrl}"${curlHeaders}${curlBody}`;

  // 2. Fetch
  let fetchHeaders = JSON.stringify(parsedHeaders, null, 2).replace(/\n/g, "\n  ");
  let fetchBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && body) {
    fetchBody = `,\n  body: JSON.stringify(${body.replace(/\n/g, "\n  ")})`;
  }
  const fetchSnippet = `fetch("${fullUrl}", {
  method: "${method.toUpperCase()}",
  headers: ${fetchHeaders}${fetchBody}
})
  .then(res => res.json())
  .then(data => console.log(data))
  .catch(err => console.error(err));`;

  // 3. Python requests
  let pyHeaders = JSON.stringify(parsedHeaders, null, 4).replace(/\n/g, "\n    ");
  let pyBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && body) {
    pyBody = `, json=${body.replace(/\n/g, "\n    ")}`;
  }
  const python = `import requests

url = "${fullUrl}"
headers = ${pyHeaders}

response = requests.${method.toLowerCase()}(
    url, 
    headers=headers${pyBody}
)

print(response.status_code)
print(response.json())`;

  // 4. Go net/http
  let goHeaderAdds = Object.entries(parsedHeaders)
    .map(([k, v]) => `    req.Header.Set("${k}", "${v}")`)
    .join("\n");
  let goBodyInit = "    bodyReader := bytes.NewReader([]byte(``))\n";
  if (body) {
    goBodyInit = `    payload := \`${body}\`
    bodyReader := bytes.NewBufferString(payload)
`;
  }
  const go = `package main

import (
    "fmt"
    "io"
    "net/http"
    "bytes"
)

func main() {
    url := "${fullUrl}"
${goBodyInit}
    req, err := http.NewRequest("${method.toUpperCase()}", url, bodyReader)
    if err != nil {
        panic(err)
    }

${goHeaderAdds}

    client := &http.Client{}
    resp, err := client.Do(req)
    if err != nil {
        panic(err)
    }
    defer resp.Body.Close()

    resBody, err := io.ReadAll(resp.Body)
    if err != nil {
        panic(err)
    }

    fmt.Println(resp.Status)
    fmt.Println(string(resBody))
}`;

  // 5. Axios
  let axiosHeaders = JSON.stringify(parsedHeaders, null, 2).replace(/\n/g, "\n    ");
  let axiosBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && body) {
    axiosBody = `,\n    data: ${body.replace(/\n/g, "\n    ")}`;
  }
  const axios = `import axios from 'axios';

axios({
  method: '${method.toLowerCase()}',
  url: '${fullUrl}',
  headers: ${axiosHeaders}${axiosBody}
})
  .then(res => {
    console.log(res.status);
    console.log(res.data);
  })
  .catch(err => {
    console.error(err);
  });`;

  return { curl, fetch: fetchSnippet, python, go, axios };
}

function ProjectPage() {
  const { slug } = Route.useParams();
  const [tab, setTab] = useState<Tab>("events");
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Test Runner State
  const [testOp, setTestOp] = useState<OperationSummary | null>(null);
  const [testBody, setTestBody] = useState("");
  const [testPathParams, setTestPathParams] = useState<Record<string, string>>({});
  const [testRunning, setTestRunning] = useState(false);
  const [testResult, setTestResult] = useState<{ status: number; headers: Record<string, string>; data: any; drift?: boolean; findings?: any[] } | null>(null);

  // Playground States
  const [playgroundHeaders, setPlaygroundHeaders] = useState<string>("{\n  \"Authorization\": \"Bearer test-token\"\n}");
  const [playgroundQueryParams, setPlaygroundQueryParams] = useState<string>("{\n  \"limit\": \"10\"\n}");
  const [mockMode, setMockMode] = useState<boolean>(false);
  const [snippetTab, setSnippetTab] = useState<string>("response");

  // Spec Inference State
  const [inferOpen, setInferOpen] = useState(false);
  const [inferPayload, setInferPayload] = useState("");

  // Settings State
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const projects = useQuery(projectsQuery);
  const project = useMemo(
    () => (projects.data ?? []).find((candidate) => candidate.slug === slug) ?? null,
    [projects.data, slug],
  );
  const events = useQuery(projectEventsQuery(project?.id));

  const [editName, setEditName] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editSpec, setEditSpec] = useState("");

  const operations = useMemo(
    () => (project ? listOperations(project.openapi_spec) : []),
    [project],
  );

  const specDiffs = useMemo(() => {
    if (!project || !editSpec) return [];
    try {
      const parsed = parseOpenApiSpec(editSpec);
      return diffSpecs(project.openapi_spec, parsed);
    } catch {
      return [];
    }
  }, [project, editSpec]);

  // Populate settings when project loads
  useMemo(() => {
    if (project) {
      setEditName(project.name);
      setEditUrl(project.target_api_url);
      setEditSpec(typeof project.openapi_spec === "object" ? JSON.stringify(project.openapi_spec, null, 2) : String(project.openapi_spec));
    }
  }, [project]);

  // Auto-select first operation when tab is playground and no testOp is set
  useMemo(() => {
    if (tab === "playground" && !testOp && operations.length > 0) {
      const first = operations[0];
      setTestOp(first);
      setTestResult(null);
      setTestBody("");
      const params: Record<string, string> = {};
      const matches = first.path.match(/\{([^}]+)\}/g);
      if (matches) {
        for (const m of matches) params[m.slice(1, -1)] = "";
      }
      setTestPathParams(params);
    }
  }, [tab, operations, testOp]);

  useKeyboardShortcuts([
    { key: "1", onAction: () => setTab("events") },
    { key: "2", onAction: () => setTab("endpoints") },
    { key: "3", onAction: () => setTab("playground") },
    { key: "4", onAction: () => setTab("reference") },
    { key: "5", onAction: () => setTab("proxy") },
    { key: "6", onAction: () => setTab("settings") },
  ]);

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

  const baseProxyUrl = `${typeof window === "undefined" ? "" : window.location.origin}/api/public/proxy/${project.id}`;
  const exampleProxyUrl = `${baseProxyUrl}/charges`;

  const handleUpdateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdating(true);
    try {
      const parsedSpec = parseOpenApiSpec(editSpec);

      const { error } = await supabase
        .from("projects")
        .update({
          name: editName,
          target_api_url: editUrl,
          openapi_spec: parsedSpec as any,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id);

      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project updated successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to update project");
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!window.confirm(`Are you sure you want to delete "${project.name}"? This action cannot be undone.`)) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from("projects").delete().eq("id", project.id);
      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project deleted.");
      navigate({ to: "/projects" });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete project");
    } finally {
      setDeleting(false);
    }
  };

  const handleInferSpec = () => {
    if (!inferPayload.trim()) {
      toast.error("Please paste a valid JSON response.");
      return;
    }
    try {
      const generated = inferSpecFromJson(inferPayload);
      setEditSpec(generated);
      setInferOpen(false);
      setInferPayload("");
      toast.success("OpenAPI spec inferred and populated successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to infer spec. Check that your payload is valid JSON.");
    }
  };

  const handleRunTest = async () => {
    if (!testOp) return;
    setTestRunning(true);
    setTestResult(null);

    let resolvedPath = testOp.path;
    for (const [k, v] of Object.entries(testPathParams)) {
      resolvedPath = resolvedPath.replace(`{${k}}`, encodeURIComponent(v));
    }

    // Build query params
    const queryParts: string[] = [];
    if (mockMode) {
      queryParts.push("mock=true");
    }
    try {
      const qObj = JSON.parse(playgroundQueryParams);
      for (const [k, v] of Object.entries(qObj)) {
        if (v !== undefined && v !== null && v !== "") {
          queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
        }
      }
    } catch {}

    const queryString = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
    const targetUrl = `${baseProxyUrl}${resolvedPath}${queryString}`;

    // Build headers
    let customHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      "x-driftguard-playground": "true",
    };
    if (mockMode) {
      customHeaders["x-driftguard-mock"] = "true";
    }
    try {
      customHeaders = { ...customHeaders, ...JSON.parse(playgroundHeaders) };
    } catch {}

    try {
      const res = await fetch(targetUrl, {
        method: testOp.method.toUpperCase(),
        headers: customHeaders,
        body: ["post", "put", "patch"].includes(testOp.method.toLowerCase()) && testBody ? testBody : undefined,
      });

      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        responseHeaders[k] = v;
      });

      let responseData: any;
      try {
        responseData = await res.json();
      } catch {
        responseData = await res.text();
      }

      // Read inline drift findings if available
      let findings: any[] = [];
      const hasDrift = res.headers.get("x-driftguard-drift") === "true";
      const findingsRaw = res.headers.get("x-driftguard-findings");
      if (findingsRaw) {
        try {
          findings = JSON.parse(decodeURIComponent(findingsRaw));
        } catch {}
      }

      setTestResult({
        status: res.status,
        headers: responseHeaders,
        data: responseData,
        drift: hasDrift,
        findings,
      });

      // Refetch events after test proxy request
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["drift-events", project.id] });
      }, 1000);

    } catch (err: any) {
      toast.error(`Proxy test request failed: ${err.message}`);
    } finally {
      setTestRunning(false);
    }
  };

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

      <nav className="mb-4 flex items-center gap-1 border-b border-border overflow-x-auto scrollbar-hide">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "whitespace-nowrap -mb-px border-b px-3 py-2 text-[13px] transition-colors",
              tab === item.id
                ? "border-foreground text-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "events" && (
        <PaginatedDriftTable
          projectId={project.id}
          projects={projects.data ?? []}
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
                <th className="px-4 py-2 text-right font-medium">Action</th>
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
                    <td className="px-4 py-2 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => {
                          setTestOp(operation);
                          setTestResult(null);
                          setTestBody("");
                          const params: Record<string, string> = {};
                          const matches = operation.path.match(/\{([^}]+)\}/g);
                          if (matches) {
                            for (const m of matches) params[m.slice(1, -1)] = "";
                          }
                          setTestPathParams(params);
                          setTab("playground");
                        }}
                      >
                        <Send className="size-3" /> Test
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {tab === "playground" && (
        <section className="grid gap-6 md:grid-cols-12 items-start animate-fade-in">
          {/* Left panel: Request Builder - takes 5 cols */}
          <div className="md:col-span-5 border border-border bg-surface p-5 space-y-4 rounded-sm">
            <div>
              <h2 className="text-[13px] font-semibold flex items-center gap-1.5 text-foreground">
                <Sparkles className="size-4 text-ok" />
                Playground Request Builder
              </h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Construct and fire requests through your proxy URL.
              </p>
            </div>

            {/* Mock server toggle */}
            <div className="flex items-center justify-between border-y border-border/40 py-2.5">
              <div className="space-y-0.5">
                <span className="text-[12px] font-medium text-foreground">One-Click Mock Server</span>
                <p className="text-[10px] text-muted-foreground">Return realistic schema-generated mock JSON directly.</p>
              </div>
              <input
                type="checkbox"
                checked={mockMode}
                onChange={(e) => {
                  setMockMode(e.target.checked);
                  setTestResult(null);
                }}
                className="size-4 rounded border-border text-ok focus:ring-ok bg-background cursor-pointer"
              />
            </div>

            {/* Select Operation */}
            <div className="space-y-1.5">
              <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Select API Endpoint</Label>
              <select
                className="w-full rounded-sm border border-border bg-background px-3 py-1.5 text-xs font-mono text-foreground"
                value={testOp ? `${testOp.method}:${testOp.path}` : ""}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  const [method, path] = val.split(":");
                  const op = operations.find(o => o.method === method && o.path === path);
                  if (op) {
                    setTestOp(op);
                    setTestResult(null);
                    setTestBody("");
                    const params: Record<string, string> = {};
                    const matches = op.path.match(/\{([^}]+)\}/g);
                    if (matches) {
                      for (const m of matches) params[m.slice(1, -1)] = "";
                    }
                    setTestPathParams(params);
                  }
                }}
              >
                {operations.map((op) => (
                  <option key={`${op.method}:${op.path}`} value={`${op.method}:${op.path}`}>
                    {op.method.toUpperCase()} {op.path}
                  </option>
                ))}
              </select>
            </div>

            {testOp && (
              <>
                {/* Path params */}
                {Object.keys(testPathParams).length > 0 && (
                  <div className="space-y-2 border-t border-border/40 pt-2">
                    <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Path Parameters</Label>
                    {Object.keys(testPathParams).map((param) => (
                      <div key={param} className="flex items-center gap-2">
                        <span className="font-mono text-xs w-24 text-muted-foreground shrink-0">{param}:</span>
                        <Input
                          placeholder={`value for {${param}}`}
                          value={testPathParams[param]}
                          onChange={(e) => setTestPathParams({ ...testPathParams, [param]: e.target.value })}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Query params */}
                <div className="space-y-1.5 border-t border-border/40 pt-2">
                  <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Query Parameters (JSON format)</Label>
                  <Textarea
                    rows={2}
                    value={playgroundQueryParams}
                    onChange={(e) => setPlaygroundQueryParams(e.target.value)}
                    className="font-mono text-[11px]"
                    placeholder='{ "page": 1 }'
                  />
                </div>

                {/* Headers */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Custom Headers (JSON format)</Label>
                  <Textarea
                    rows={2}
                    value={playgroundHeaders}
                    onChange={(e) => setPlaygroundHeaders(e.target.value)}
                    className="font-mono text-[11px]"
                    placeholder='{ "Authorization": "Bearer token" }'
                  />
                </div>

                {/* Body */}
                {["post", "put", "patch"].includes(testOp.method.toLowerCase()) && (
                  <div className="space-y-1.5 border-t border-border/40 pt-2">
                    <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Request Body JSON</Label>
                    <Textarea
                      rows={5}
                      value={testBody}
                      onChange={(e) => setTestBody(e.target.value)}
                      className="font-mono text-[11px]"
                      placeholder='{ "name": "example" }'
                    />
                  </div>
                )}

                <Button
                  onClick={handleRunTest}
                  disabled={testRunning}
                  className="w-full gap-2 mt-4 text-xs h-9 bg-foreground text-background hover:bg-foreground/90 font-mono font-medium"
                >
                  {testRunning ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-3.5" />}
                  {mockMode ? "FIRE MOCK RESPONSE" : "FIRE PROXY REQUEST"}
                </Button>
              </>
            )}
          </div>

          {/* Right panel: Response & Code Export - takes 7 cols */}
          <div className="md:col-span-7 border border-border bg-surface p-5 space-y-4 rounded-sm min-h-[400px] flex flex-col">
            {testOp ? (
              <>
                <div className="flex items-center justify-between border-b border-border/40 pb-2">
                  <div className="flex items-center gap-1.5 bg-background border border-border/60 rounded-sm px-2.5 py-1 font-mono text-[11px]">
                    <MethodTag method={testOp.method} />
                    <span className="text-foreground tracking-tight">{testOp.path}</span>
                  </div>

                  {testResult && (
                    <div className="flex items-center gap-3">
                      {testResult.headers["x-driftguard-mocked"] === "true" ? (
                        <span className="px-2 py-0.5 rounded-sm font-mono text-[10px] uppercase font-bold border bg-ok/10 text-ok border-ok/20">
                          Mocked Response
                        </span>
                      ) : testResult.drift ? (
                        <span className="px-2 py-0.5 rounded-sm font-mono text-[10px] uppercase font-bold border bg-critical/15 text-critical border-critical/20 flex items-center gap-1 animate-pulse">
                          ⚠️ Schema Drift Detected
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-sm font-mono text-[10px] uppercase font-bold border bg-ok/15 text-ok border-ok/20 flex items-center gap-1">
                          ✓ Schema Match (Pass)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Sub Tab selection for response vs code snippets */}
                <div className="flex items-center gap-1 border-b border-border/30 overflow-x-auto scrollbar-hide">
                  {(["response", "curl", "fetch", "python", "go", "axios"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSnippetTab(t)}
                      className={cn(
                        "whitespace-nowrap px-3 py-1.5 text-[11px] font-mono capitalize transition-colors border-b-2 -mb-px",
                        snippetTab === t
                          ? "border-foreground text-foreground font-semibold"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {t === "response" ? "Response" : t}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-0 flex flex-col justify-stretch">
                  {snippetTab === "response" ? (
                    testResult ? (
                      <div className="space-y-4 flex-1 flex flex-col min-h-0 animate-fade-in">
                        {/* Status bar */}
                        <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-mono border-b border-border/30 pb-2">
                          <div className="flex items-center gap-4">
                            <span>Status: <span className={cn(
                              "font-bold",
                              testResult.status >= 200 && testResult.status < 300 ? "text-ok" : "text-critical"
                            )}>{testResult.status}</span></span>
                            <span>Latency: <span className="font-semibold text-warn">{testResult.headers["x-driftguard-latency"] ? `${testResult.headers["x-driftguard-latency"]}ms` : "—"}</span></span>
                          </div>
                        </div>

                        {/* Inline violations list if drift occurred */}
                        {testResult.findings && testResult.findings.length > 0 && (
                          <div className="border border-critical/30 bg-critical/5 p-3 rounded-sm space-y-2">
                            <p className="font-mono text-[10px] uppercase tracking-widest text-critical font-semibold flex items-center gap-1">
                              ⚠️ Contract Violations ({testResult.findings.length})
                            </p>
                            <div className="max-h-36 overflow-y-auto divide-y divide-critical/10 text-xs">
                              {testResult.findings.map((f, i) => (
                                <div key={i} className="py-1.5 font-mono text-[11px] text-critical/90">
                                  <span className="font-bold">[{f.severity.toUpperCase()}]</span> {f.message} (at <span className="font-bold">{f.instancePath || "/"}</span>, expected: {f.expectedType}, actual: {f.actualValue})
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Body viewer */}
                        <div className="flex-1 flex flex-col min-h-0">
                          <div className="flex items-center justify-between">
                            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Response JSON Body</Label>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-5 w-5 text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  typeof testResult.data === "object" ? JSON.stringify(testResult.data, null, 2) : String(testResult.data)
                                );
                                toast.success("Response copied!");
                              }}
                            >
                              <Copy className="size-3" />
                            </Button>
                          </div>
                          <pre className="mt-1 flex-1 overflow-auto rounded-sm border border-border bg-background p-3 font-mono text-[11px] leading-relaxed max-h-[300px]">
                            {typeof testResult.data === "object" ? JSON.stringify(testResult.data, null, 2) : String(testResult.data)}
                          </pre>
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground py-16">
                        <Send className="size-8 stroke-1 text-muted-foreground/50 mb-3" />
                        <p className="text-xs">No request sent yet.</p>
                        <p className="text-[10px] text-muted-foreground/80 mt-1 max-w-[280px]">
                          Choose an endpoint and click Send. The response status and contract drift will be computed in real-time.
                        </p>
                      </div>
                    )
                  ) : (
                    // Code snippet views
                    <div className="flex-1 flex flex-col min-h-0 animate-fade-in">
                      {(() => {
                        const snippets = generateCodeSnippet({
                          method: testOp.method,
                          baseUrl: baseProxyUrl,
                          path: testOp.path,
                          pathParams: testPathParams,
                          queryParams: playgroundQueryParams,
                          headers: playgroundHeaders,
                          body: testBody,
                          mock: mockMode,
                        });
                        const code = snippets[snippetTab as keyof typeof snippets] || "";
                        return (
                          <div className="flex-1 flex flex-col min-h-0">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-mono text-muted-foreground uppercase">
                                Copy ready-to-run {snippetTab} script
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 text-[10px] font-mono gap-1 text-muted-foreground hover:text-foreground px-2"
                                onClick={() => {
                                  navigator.clipboard.writeText(code);
                                  toast.success("Snippet copied to clipboard!");
                                }}
                              >
                                <Copy className="size-3" /> Copy Snippet
                              </Button>
                            </div>
                            <pre className="mt-2 flex-1 overflow-auto rounded-sm border border-border bg-background p-3 font-mono text-[11px] leading-relaxed max-h-[400px]">
                              {code}
                            </pre>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground py-16">
                <p className="text-xs">Select or add an API endpoint first.</p>
              </div>
            )}
          </div>
        </section>
      )}

      {tab === "reference" && <ApiReference spec={project.openapi_spec} />}

      {tab === "proxy" && (
        <section className="space-y-4 border border-border bg-surface p-5 rounded-sm">
          <div>
            <h2 className="text-[13px] font-semibold text-foreground">Point your client at the proxy</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Requests are forwarded verbatim to{" "}
              <span className="font-mono">{project.target_api_url}</span>. Validation and
              persistence run after the response is flushed, so added latency stays at the
              network hop only.
            </p>
          </div>
          <CopyRow value={exampleProxyUrl} />
          <CopyRow value={`curl -s "${exampleProxyUrl}"`} />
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

      {tab === "settings" && (
        <section className="space-y-6 border border-border bg-surface p-5 rounded-sm">
          <div>
            <h2 className="text-[14px] font-semibold text-foreground">Project Settings</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Manage API target configurations and OpenAPI contracts.
            </p>
          </div>

          <form onSubmit={handleUpdateProject} className="space-y-4 w-full md:max-w-xl">
            <div className="space-y-1.5">
              <Label htmlFor="editName">Project Name</Label>
              <Input
                id="editName"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="editUrl">Target API Base URL</Label>
              <Input
                id="editUrl"
                type="url"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="editSpec">OpenAPI Specification (JSON or YAML)</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs gap-1.5 text-ok hover:text-ok hover:bg-ok/5 px-2 font-mono"
                  onClick={() => setInferOpen(true)}
                >
                  <Sparkles className="size-3" /> Infer from JSON Response
                </Button>
              </div>
              <Textarea
                id="editSpec"
                rows={10}
                value={editSpec}
                onChange={(e) => setEditSpec(e.target.value)}
                className="font-mono text-xs"
                required
              />
            </div>
            
            {specDiffs.length > 0 && (
              <div className="border border-border bg-background p-3 rounded-sm space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                  Contract Changes Preview ({specDiffs.length})
                </p>
                <div className="max-h-48 overflow-y-auto divide-y divide-border/30 text-xs">
                  {specDiffs.map((diff, index) => (
                    <div key={index} className="py-2 flex items-start gap-2">
                      <span
                        className={cn(
                          "px-1 py-0.5 rounded-sm font-mono text-[9px] uppercase tracking-wider font-semibold border shrink-0",
                          diff.type === "added" && "bg-ok/10 text-ok border-ok/20",
                          diff.type === "breaking" && "bg-critical/10 text-critical border-critical/20",
                          diff.type === "changed" && "bg-warn/10 text-warn border-warn/20"
                        )}
                      >
                        {diff.type}
                      </span>
                      <span className="font-mono text-muted-foreground break-all">{diff.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Button type="submit" disabled={updating}>
              {updating ? "Saving Changes..." : "Save Settings"}
            </Button>
          </form>

          <div className="border-t border-border pt-5 w-full md:max-w-xl">
            <h3 className="text-[13px] font-semibold text-destructive">Danger Zone</h3>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Permanently delete this project and all associated drift events.
            </p>
            <Button
              variant="destructive"
              size="sm"
              className="mt-3 gap-1.5"
              disabled={deleting}
              onClick={handleDeleteProject}
            >
              <Trash2 className="size-3.5" /> Delete Project
            </Button>
          </div>
        </section>
      )}

      {/* Spec Inference Dialog */}
      <Dialog open={inferOpen} onOpenChange={setInferOpen}>
        <DialogContent className="max-w-md gap-4 border-border bg-surface">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[14px]">
              <Sparkles className="size-4 text-ok" />
              Infer OpenAPI Spec from JSON
            </DialogTitle>
            <DialogDescription className="text-xs">
              Paste a sample response JSON (e.g. from your browser devtools or raw API). APIger will auto-build the OpenAPI schema and endpoint definitions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 pt-1">
            <Textarea
              placeholder='{
  "id": 1,
  "name": "Leanne Graham",
  "username": "Bret",
  "email": "Sincere@april.biz"
}'
              value={inferPayload}
              onChange={(e) => setInferPayload(e.target.value)}
              rows={10}
              className="font-mono text-xs"
            />

            <Button onClick={handleInferSpec} className="w-full gap-2 text-xs">
              Generate Spec & Populate Settings
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
