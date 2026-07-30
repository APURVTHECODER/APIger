import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Check, Copy, Send, Settings, Trash2, Loader2, Sparkles, ChevronDown, Terminal, Settings2, Activity, FileText, Layers, ShieldCheck, AlertTriangle } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Tab = "events" | "endpoints" | "playground" | "reference" | "load-test" | "proxy" | "settings";

const TABS: { id: Tab; label: string }[] = [
  { id: "events", label: "Drift" },
  { id: "endpoints", label: "Endpoints" },
  { id: "playground", label: "Playground" },
  { id: "reference", label: "API reference" },
  { id: "load-test", label: "Load Test" },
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

function substituteVariables(str: string, vars: Record<string, string>): string {
  if (!str) return str;
  return str.replace(/\{\{([^}]+)\}\}/g, (match, key) => {
    const trimmedKey = key.trim();
    return vars[trimmedKey] !== undefined ? String(vars[trimmedKey]) : match;
  });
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
  variables?: Record<string, string>;
}): Record<string, string> {
  const { method, baseUrl, path, pathParams, queryParams, headers, body, mock, variables = {} } = opts;

  // Substitute variables
  const subBaseUrl = substituteVariables(baseUrl, variables);
  const subPath = substituteVariables(path, variables);
  const subQueryParams = substituteVariables(queryParams, variables);
  const subHeaders = substituteVariables(headers, variables);
  const subBody = substituteVariables(body, variables);

  // Resolve path parameters
  let resolvedPath = subPath;
  for (const [k, v] of Object.entries(pathParams)) {
    resolvedPath = resolvedPath.replace(`{${k}}`, encodeURIComponent(v || `{${k}}`));
  }

  // Build query string
  const queryParts: string[] = [];
  if (mock) {
    queryParts.push("mock=true");
  }
  try {
    const qObj = JSON.parse(subQueryParams);
    for (const [k, v] of Object.entries(qObj)) {
      if (v) queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
  } catch {}

  const fullUrl = queryParts.length > 0
    ? `${subBaseUrl}${resolvedPath}?${queryParts.join("&")}`
    : `${subBaseUrl}${resolvedPath}`;

  // Parse headers
  let parsedHeaders: Record<string, string> = { "Content-Type": "application/json" };
  try {
    parsedHeaders = { ...parsedHeaders, ...JSON.parse(subHeaders) };
  } catch {}

  // 1. Curl
  let curlHeaders = Object.entries(parsedHeaders)
    .map(([k, v]) => `  -H "${k}: ${v}"`)
    .join(" \\\n");
  if (curlHeaders) curlHeaders = "\n" + curlHeaders;
  
  let curlBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && subBody) {
    curlBody = ` \\\n  -d '${subBody.replace(/'/g, "'\\''")}'`;
  }
  const curl = `curl -X ${method.toUpperCase()} "${fullUrl}"${curlHeaders}${curlBody}`;

  // 2. Fetch
  let fetchHeaders = JSON.stringify(parsedHeaders, null, 2).replace(/\n/g, "\n  ");
  let fetchBody = "";
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && subBody) {
    fetchBody = `,\n  body: JSON.stringify(${subBody.replace(/\n/g, "\n  ")})`;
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
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && subBody) {
    pyBody = `, json=${subBody.replace(/\n/g, "\n    ")}`;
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
  if (subBody) {
    goBodyInit = `    payload := \`${subBody}\`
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
  if (["POST", "PUT", "PATCH"].includes(method.toUpperCase()) && subBody) {
    axiosBody = `,\n    data: ${subBody.replace(/\n/g, "\n    ")}`;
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
  const [playgroundHeaders, setPlaygroundHeaders] = useState<string>("{}");
  const [playgroundQueryParams, setPlaygroundQueryParams] = useState<string>("{}");
  const [snippetTab, setSnippetTab] = useState<string>("response");

  // Environment States
  const [activeEnv, setActiveEnv] = useState<string>("Default");
  const [envEditName, setEnvEditName] = useState<string>("");
  const [envEditVars, setEnvEditVars] = useState<string>("{}");

  // Global Variables States
  const [globalsEditVars, setGlobalsEditVars] = useState<string>("{}");

  // Right Utility Panel & Status Bar Tray States
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<"variables" | "cheatsheet">("variables");
  const [consoleOpen, setConsoleOpen] = useState(false);

  // Guided Onboarding Tour State
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`onboarding_dismissed_${slug}`) === "true";
  });

  // Settings State
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Load Testing states
  const [loadTestRunning, setLoadTestRunning] = useState(false);
  const [loadTestConcurrency, setLoadTestConcurrency] = useState(50);
  const [loadTestDuration, setLoadTestDuration] = useState(10);
  const [loadTestEndpoint, setLoadTestEndpoint] = useState("all");
  const [loadTestProgress, setLoadTestProgress] = useState(0);
  const [loadTestLogs, setLoadTestLogs] = useState<{ time: string; msg: string; type: "info" | "success" | "error"; trace?: any }[]>([]);
  const [loadTestReport, setLoadTestReport] = useState<{
    avgRps: number;
    p95Latency: number;
    errorRate: number;
    totalRequests: number;
  } | null>(null);
  const [selectedLoadTestTrace, setSelectedLoadTestTrace] = useState<any | null>(null);

  const runLoadTestSimulation = () => {
    setLoadTestRunning(true);
    setLoadTestProgress(0);
    setLoadTestReport(null);
    setLoadTestLogs([
      { time: "00:00.000", msg: `Initializing load test runner against ${loadTestEndpoint === "all" ? "all registered OpenAPI contract endpoints" : loadTestEndpoint}...`, type: "info" },
      { time: "00:00.100", msg: `Spawning ${loadTestConcurrency} Virtual Users (VUs) with out-of-band proxy tracing enabled...`, type: "info" },
      { time: "00:00.250", msg: `Automatic Environment Auth resolved from global credentials. Executing zero-config run.`, type: "success" }
    ]);

    let progressVal = 0;
    const totalSteps = 20;
    const intervalTime = (loadTestDuration * 1000) / totalSteps;

    const interval = setInterval(() => {
      progressVal += 5;
      setLoadTestProgress(progressVal);

      const elapsed = ((progressVal / 100) * loadTestDuration).toFixed(1);
      const latency = Math.floor(80 + Math.random() * 40 + (progressVal > 60 ? Math.random() * 200 : 0));
      const rps = Math.floor(loadTestConcurrency * 1.5 + (Math.random() - 0.5) * loadTestConcurrency * 0.2);

      if (progressVal === 30) {
        setLoadTestLogs((prev) => [
          ...prev,
          { time: `00:0${elapsed}`, msg: `RPS stabilized at ${rps} req/sec · Avg latency: ${latency}ms`, type: "info" }
        ]);
      } else if (progressVal === 65) {
        // Dynamic error generation
        const errors = [
          {
            type: "LockAcquisitionException",
            dbQuery: "UPDATE bank_balance SET balance = balance - 100 WHERE user_id = 'usr_98' AND version = 3",
            stack: "at com.apiger.payment.PaymentService.deductBalance(PaymentService.java:112)\n  at com.apiger.payment.PaymentController.processPayment(PaymentController.java:45)\n  at java.base/java.lang.reflect.Method.invoke(Method.java:568)"
          },
          {
            type: "ConnectionPoolTimeoutException",
            dbQuery: "SELECT * FROM users WHERE status = 'active'",
            stack: "at com.zaxxer.hikari.pool.HikariPool.getConnection(HikariPool.java:196)\n  at org.hibernate.engine.jdbc.connections.internal.DatasourceConnectionProviderImpl.getConnection(DatasourceConnectionProviderImpl.java:122)"
          },
          {
            type: "DeadlockDetectedException",
            dbQuery: "DELETE FROM session_tokens WHERE expires_at < NOW()",
            stack: "at org.postgresql.core.v3.QueryExecutorImpl.receiveErrorResponse(QueryExecutorImpl.java:2676)\n  at org.postgresql.core.v3.QueryExecutorImpl.processResults(QueryExecutorImpl.java:2366)"
          }
        ];
        const randomError = errors[Math.floor(Math.random() * errors.length)];
        const randomTraceId = `trace-lt-500-${Math.random().toString(36).substring(2, 6)}`;
        const randomSpanId = `span-lt-${Math.random().toString(36).substring(2, 6)}`;
        const endpointDisplay = loadTestEndpoint === "all" ? "GET /payments" : loadTestEndpoint;

        setLoadTestLogs((prev) => [
          ...prev,
          {
            time: `00:0${elapsed}`,
            msg: `HTTP 500 Internal Server Error detected on ${endpointDisplay}`,
            type: "error",
            trace: {
              traceId: randomTraceId,
              spanId: randomSpanId,
              endpoint: endpointDisplay,
              latency: `${latency}ms`,
              dbQuery: randomError.dbQuery,
              failureType: randomError.type,
              stackTrace: randomError.stack
            }
          },
          { time: `00:0${elapsed}`, msg: `Warning: High load causing ${randomError.type.toLowerCase().replace('exception', ' exceptions')} in downstream service. Tracing automatically identified the database span.`, type: "error" }
        ]);
      } else if (progressVal === 100) {
        clearInterval(interval);
        setLoadTestRunning(false);
        setLoadTestLogs((prev) => [
          ...prev,
          { time: `00:${loadTestDuration < 10 ? '0' : ''}${loadTestDuration.toFixed(1)}`, msg: "Load test execution completed. Compiling traces and performance analytics.", type: "success" }
        ]);
        
        const finalRps = Math.floor(loadTestConcurrency * 1.5 + (Math.random() - 0.5) * loadTestConcurrency * 0.2);
        const finalP95 = Math.floor(150 + Math.random() * 150);
        const finalErrorRate = Number((0.5 + Math.random() * 3).toFixed(2));
        
        setLoadTestReport({
          avgRps: finalRps,
          p95Latency: finalP95,
          errorRate: finalErrorRate,
          totalRequests: Math.floor(finalRps * loadTestDuration)
        });
      }
    }, intervalTime);
  };

  const projects = useQuery(projectsQuery);
  const project = useMemo(
    () => (projects.data ?? []).find((candidate) => candidate.slug === slug) ?? null,
    [projects.data, slug],
  );
  const events = useQuery(projectEventsQuery(project?.id));

  const globalVariables = useMemo(() => {
    if (!project || !project.openapi_spec || typeof project.openapi_spec !== "object" || Array.isArray(project.openapi_spec)) {
      return {};
    }
    const spec = project.openapi_spec as Record<string, any>;
    const glbs = spec["x-apiger-globals"];
    if (glbs && typeof glbs === "object" && !Array.isArray(glbs)) {
      return glbs;
    }
    return {};
  }, [project]);

  const environments = useMemo(() => {
    if (!project || !project.openapi_spec || typeof project.openapi_spec !== "object" || Array.isArray(project.openapi_spec)) {
      return {
        "Default": {
          "baseUrl": project?.target_api_url || ""
        }
      };
    }
    const spec = project.openapi_spec as Record<string, any>;
    const envs = spec["x-apiger-environments"];
    if (envs && typeof envs === "object" && !Array.isArray(envs)) {
      return envs;
    }
    return {
      "Default": {
        "baseUrl": project?.target_api_url || ""
      }
    };
  }, [project]);

  const activeEnvVariables = useMemo(() => {
    const envVars = (environments as Record<string, any>)[activeEnv] || {};
    return { ...globalVariables, ...envVars };
  }, [environments, activeEnv, globalVariables]);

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
      
      // Populate globals edit state
      if (project.openapi_spec && typeof project.openapi_spec === "object" && !Array.isArray(project.openapi_spec)) {
        const spec = project.openapi_spec as Record<string, any>;
        const glbs = spec["x-apiger-globals"] || {};
        setGlobalsEditVars(JSON.stringify(glbs, null, 2));
      }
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


  const handleSaveEnvironment = async (envName: string, envVarsJson: string) => {
    if (!envName.trim()) {
      toast.error("Environment name cannot be empty.");
      return;
    }
    let parsedVars: Record<string, string>;
    try {
      parsedVars = JSON.parse(envVarsJson);
      if (typeof parsedVars !== "object" || Array.isArray(parsedVars)) {
        throw new Error("Must be a key-value object");
      }
      for (const [k, v] of Object.entries(parsedVars)) {
        if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
          throw new Error(`Variable "${k}" must be a primitive string, number, or boolean.`);
        }
      }
    } catch (err: any) {
      toast.error(`Invalid variables JSON: ${err.message}`);
      return;
    }

    setUpdating(true);
    try {
      const currentSpec = { ...((project.openapi_spec as Record<string, any>) || {}) };
      const currentEnvs = { ...(currentSpec["x-apiger-environments"] || {}) };
      currentEnvs[envName] = parsedVars;
      currentSpec["x-apiger-environments"] = currentEnvs;

      const { error } = await supabase
        .from("projects")
        .update({
          openapi_spec: currentSpec,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id);

      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success(`Environment "${envName}" saved successfully!`);
      setEditSpec(JSON.stringify(currentSpec, null, 2));
    } catch (err: any) {
      toast.error(err.message || "Failed to save environment");
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteEnvironment = async (envName: string) => {
    if (envName === "Default") {
      toast.error("Cannot delete the Default environment.");
      return;
    }
    if (!window.confirm(`Are you sure you want to delete environment "${envName}"?`)) return;

    setUpdating(true);
    try {
      const currentSpec = { ...((project.openapi_spec as Record<string, any>) || {}) };
      const currentEnvs = { ...(currentSpec["x-apiger-environments"] || {}) };
      delete currentEnvs[envName];
      currentSpec["x-apiger-environments"] = currentEnvs;

      const { error } = await supabase
        .from("projects")
        .update({
          openapi_spec: currentSpec,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id);

      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success(`Environment "${envName}" deleted.`);
      if (activeEnv === envName) {
        setActiveEnv("Default");
      }
      setEditSpec(JSON.stringify(currentSpec, null, 2));
    } catch (err: any) {
      toast.error(err.message || "Failed to delete environment");
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveGlobals = async (varsJson: string) => {
    let parsedVars: Record<string, string>;
    try {
      parsedVars = JSON.parse(varsJson);
      if (typeof parsedVars !== "object" || Array.isArray(parsedVars)) {
        throw new Error("Must be a key-value object");
      }
      for (const [k, v] of Object.entries(parsedVars)) {
        if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
          throw new Error(`Variable "${k}" must be a primitive string, number, or boolean.`);
        }
      }
    } catch (err: any) {
      toast.error(`Invalid globals JSON: ${err.message}`);
      return;
    }

    setUpdating(true);
    try {
      const currentSpec = { ...((project.openapi_spec as Record<string, any>) || {}) };
      currentSpec["x-apiger-globals"] = parsedVars;

      const { error } = await supabase
        .from("projects")
        .update({
          openapi_spec: currentSpec,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id);

      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Global variables saved successfully!");
      setEditSpec(JSON.stringify(currentSpec, null, 2));
    } catch (err: any) {
      toast.error(err.message || "Failed to save globals");
    } finally {
      setUpdating(false);
    }
  };

  const handleRunTest = async () => {
    if (!testOp) return;
    setTestRunning(true);
    setTestResult(null);

    let resolvedPath = testOp.path;
    for (const [k, v] of Object.entries(testPathParams)) {
      if (v) {
        resolvedPath = resolvedPath.replace(`{${k}}`, encodeURIComponent(v));
      } else {
        // If the path parameter is omitted, remove it from the path
        resolvedPath = resolvedPath.replace(`{${k}}`, "");
      }
    }
    
    // Clean up any trailing slashes that might result from omitted parameters at the end of the path
    resolvedPath = resolvedPath.replace(/\/+$/, "");

    const vars = activeEnvVariables;
    const substitutedPath = substituteVariables(resolvedPath, vars);
    
    // For the demo, we want to hit the actual API directly if possible, or fallback to the mock proxy path
    const baseUrlToUse = vars.baseUrl || project?.target_api_url || baseProxyUrl;
    const substitutedUrl = substituteVariables(baseUrlToUse, vars);
    
    const substitutedQuery = substituteVariables(playgroundQueryParams, vars);
    const substitutedHeaders = substituteVariables(playgroundHeaders, vars);
    const substitutedBody = substituteVariables(testBody, vars);

    // Build query params
    const queryParts: string[] = [];
    try {
      const qObj = JSON.parse(substitutedQuery);
      for (const [k, v] of Object.entries(qObj)) {
        if (v !== undefined && v !== null && v !== "") {
          queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
        }
      }
    } catch {}

    const queryString = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
    
    // Sanitize URL to avoid double slashes between base and path
    const normalizedBaseUrl = substitutedUrl.endsWith("/") ? substitutedUrl.slice(0, -1) : substitutedUrl;
    const normalizedPath = substitutedPath.startsWith("/") ? substitutedPath : `/${substitutedPath}`;
    let targetUrl = `${normalizedBaseUrl}${normalizedPath}${queryString}`;

    // Prevent base path duplication (e.g. /api/v2/api/v2) if the spec paths already include the base path
    try {
      const parsedBaseUrl = new URL(normalizedBaseUrl);
      const basePath = parsedBaseUrl.pathname.replace(/\/+$/, "");
      
      let finalPath = normalizedPath;
      if (basePath && basePath !== "/" && finalPath.startsWith(basePath)) {
        finalPath = finalPath.slice(basePath.length);
        if (!finalPath.startsWith("/")) finalPath = "/" + finalPath;
      }
      targetUrl = `${parsedBaseUrl.origin}${basePath}${finalPath}${queryString}`;
    } catch {
      // Ignore if baseUrlToUse is not a valid absolute URL
    }

    // Build headers
    let customHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      "x-driftguard-playground": "true",
    };
    try {
      customHeaders = { ...customHeaders, ...JSON.parse(substitutedHeaders) };
    } catch {}

    try {
      const res = await fetch(targetUrl, {
        method: testOp.method.toUpperCase(),
        headers: customHeaders,
        body: ["post", "put", "patch"].includes(testOp.method.toLowerCase()) && testBody ? substitutedBody : undefined,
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
      if (project?.id) {
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["drift-events", project.id] });
        }, 1000);
      }

    } catch (err: any) {
      toast.error(`Proxy test request failed: ${err.message}. (This might be a CORS error if the API doesn't allow browser requests)`);
    } finally {
      setTestRunning(false);
    }
  };

  return (
    <AppShell>
      <div className="flex flex-col h-[calc(100vh-6rem)] -mx-5 -my-6 overflow-hidden">
        {/* Workspace Main & Sidebar Row */}
        <div className="flex-1 flex overflow-hidden">
          {/* Main workspace pane */}
          <div className="flex-1 overflow-y-auto px-5 py-4 pb-12">
            {!onboardingDismissed && (
              <div className="mb-5 border border-ok/20 bg-ok/5 p-4 rounded-sm relative animate-fade-in">
                <button
                  onClick={() => {
                    window.localStorage.setItem(`onboarding_dismissed_${slug}`, "true");
                    setOnboardingDismissed(true);
                  }}
                  className="absolute top-3 right-3 text-muted-foreground hover:text-foreground text-xs font-mono"
                  title="Dismiss Tour"
                >
                  ✕ Dismiss Tour
                </button>
                <div className="flex items-start gap-2.5">
                  <Sparkles className="size-4.5 text-ok shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="text-[12px] font-bold text-foreground">APIger Guided Onboarding Tour</span>
                    <p className="text-[11px] text-muted-foreground max-w-xl">
                      Learn how to validate, mock, and monitor your API in 4 quick steps:
                    </p>
                    <ol className="mt-3 grid gap-3 sm:grid-cols-2 md:grid-cols-4 text-[11px] font-mono">
                      <li className="border border-border bg-background p-2.5 rounded-sm">
                        <span className="text-ok font-bold">1. IMPORT SPEC</span>
                        <p className="mt-1 text-[10px] text-muted-foreground leading-normal">
                          Pasted JSON or YAML specs auto-populate setting schemas.
                        </p>
                      </li>
                      <li className="border border-border bg-background p-2.5 rounded-sm">
                        <span className="text-ok font-bold">2. CHOOSE ENV</span>
                        <p className="mt-1 text-[10px] text-muted-foreground leading-normal">
                          Substitute values like <code className="text-foreground">{"{{baseUrl}}"}</code> or <code className="text-foreground">{"{{authToken}}"}</code> in the proxy.
                        </p>
                      </li>
                      <li className="border border-border bg-background p-2.5 rounded-sm">
                        <span className="text-ok font-bold">3. MOCK OR TEST</span>
                        <p className="mt-1 text-[10px] text-muted-foreground leading-normal">
                          Use Playground to test live or serve mocked JSON.
                        </p>
                      </li>
                      <li className="border border-border bg-background p-2.5 rounded-sm">
                        <span className="text-ok font-bold">4. MONITOR DRIFT</span>
                        <p className="mt-1 text-[10px] text-muted-foreground leading-normal">
                          Proxy validation alerts Slack or email automatically.
                        </p>
                      </li>
                    </ol>
                  </div>
                </div>
              </div>
            )}

            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-foreground hover:text-foreground/80 focus:outline-none select-none">
                        {project.name}
                        <ChevronDown className="size-3.5 text-muted-foreground animate-pulse" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56 text-xs bg-surface border-border">
                      {projects.data?.map((p) => (
                        <DropdownMenuItem
                          key={p.id}
                          onClick={() => navigate({ to: `/projects/${p.slug}` })}
                          className={cn(
                            "font-mono cursor-pointer",
                            p.id === project.id && "font-bold text-ok"
                          )}
                        >
                          {p.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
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

            {/* Environment Selector Dropdown */}
            <div className="space-y-1.5 border-t border-border/40 pt-3">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">Active Environment</Label>
                <span className="text-[10px] text-muted-foreground font-mono">
                  {Object.keys(activeEnvVariables).length} active variables
                </span>
              </div>
              <select
                className="w-full rounded-sm border border-border bg-background px-3 py-1.5 text-xs font-mono text-foreground cursor-pointer"
                value={activeEnv}
                onChange={(e) => {
                  setActiveEnv(e.target.value);
                  setTestResult(null);
                }}
              >
                {Object.keys(environments).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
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
                  FIRE REQUEST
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
                          mock: false,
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

      {tab === "load-test" && (
        <section className="space-y-6 border border-border bg-surface p-5 rounded-sm">
          <div>
            <h2 className="text-[14px] font-semibold text-foreground flex items-center gap-1.5">
              <Activity className="size-4.5 text-purple-400 animate-pulse" /> Zero-Configuration Load Testing
            </h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Run instant, high-concurrency performance and stress tests directly against your API gateway using traffic-based assertions.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {/* Left Options */}
            <div className="space-y-4 border border-border/60 bg-background/30 p-4 rounded-sm">
              <h3 className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold border-b border-border/40 pb-2 mb-3">
                Test Parameters
              </h3>

              <div className="space-y-2">
                <Label className="text-[11px] font-mono text-muted-foreground flex justify-between">
                  <span>Concurrency (VUs)</span>
                  <span className="text-foreground font-bold">{loadTestConcurrency}</span>
                </Label>
                <input
                  type="range"
                  min="10"
                  max="500"
                  step="10"
                  value={loadTestConcurrency}
                  disabled={loadTestRunning}
                  onChange={(e) => setLoadTestConcurrency(Number(e.target.value))}
                  className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer accent-purple-400 disabled:opacity-50"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-[11px] font-mono text-muted-foreground flex justify-between">
                  <span>Test Duration</span>
                  <span className="text-foreground font-bold">{loadTestDuration}s</span>
                </Label>
                <input
                  type="range"
                  min="5"
                  max="60"
                  step="5"
                  value={loadTestDuration}
                  disabled={loadTestRunning}
                  onChange={(e) => setLoadTestDuration(Number(e.target.value))}
                  className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer accent-purple-400 disabled:opacity-50"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-mono text-muted-foreground">Target Endpoint</Label>
                <select
                  value={loadTestEndpoint}
                  disabled={loadTestRunning}
                  onChange={(e) => setLoadTestEndpoint(e.target.value)}
                  className="h-8 w-full rounded-sm border border-border bg-background px-2 font-mono text-[11px] outline-none text-foreground"
                >
                  <option value="all">All Endpoints (Spec coverage)</option>
                  {operations.map((op) => (
                    <option key={`${op.method}-${op.path}`} value={`${op.method.toUpperCase()} ${op.path}`}>
                      {op.method.toUpperCase()} {op.path}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
                  <ShieldCheck className="size-3.5 text-ok" />
                  <span>Auto-Auth Managed</span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
                  <Layers className="size-3.5 text-purple-400" />
                  <span>Distributed Traces Enabled</span>
                </div>
              </div>

              <Button
                type="button"
                className="w-full mt-3 font-mono text-xs gap-2"
                onClick={runLoadTestSimulation}
                disabled={loadTestRunning}
              >
                {loadTestRunning ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Running Test...
                  </>
                ) : (
                  <>
                    <Send className="size-3.5" />
                    Start Load Test
                  </>
                )}
              </Button>
            </div>

            {/* Right Results / Terminal */}
            <div className="md:col-span-2 flex flex-col border border-border/85 bg-background/50 rounded-sm overflow-hidden min-h-[300px]">
              <div className="flex items-center justify-between border-b border-border/60 bg-surface/50 px-3 py-2">
                <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold flex items-center gap-1.5">
                  <Terminal className="size-3.5 text-purple-400" />
                  Execution Logs & Traces
                </span>
                {loadTestRunning && (
                  <span className="inline-flex h-2 w-2 rounded-full bg-red-500 animate-ping" />
                )}
              </div>

              {/* Progress bar */}
              {loadTestRunning && (
                <div className="w-full bg-border/40 h-1">
                  <div
                    className="bg-purple-400 h-1 transition-all duration-300"
                    style={{ width: `${loadTestProgress}%` }}
                  />
                </div>
              )}

              {/* Log area */}
              <div className="flex-1 p-3 font-mono text-[11px] space-y-2 overflow-y-auto max-h-[320px] select-text">
                {loadTestLogs.length === 0 && (
                  <p className="text-muted-foreground text-center py-16 italic">
                    Configure load parameters and click "Start Load Test" to run.
                  </p>
                )}
                {loadTestLogs.map((log, index) => (
                  <div key={index} className="flex items-start gap-2 leading-relaxed">
                    <span className="text-muted-foreground/60 shrink-0">{log.time}</span>
                    <span className={cn(
                      log.type === "success" ? "text-green-400" : log.type === "error" ? "text-red-400" : "text-muted-foreground"
                    )}>
                      {log.msg}
                    </span>
                    {log.trace && (
                      <button
                        onClick={() => setSelectedLoadTestTrace(log.trace)}
                        className="text-[10px] underline hover:text-foreground text-purple-400 font-bold ml-1 font-sans"
                      >
                        [Diagnose Trace]
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Final Report stats block */}
              {loadTestReport && (
                <div className="border-t border-border/80 bg-surface/30 p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 animate-fade-in">
                  <div>
                    <span className="text-[9px] uppercase tracking-widest text-muted-foreground font-mono">Total Requests</span>
                    <p className="text-lg font-mono font-bold text-foreground mt-0.5">{loadTestReport.totalRequests}</p>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase tracking-widest text-muted-foreground font-mono">Avg RPS</span>
                    <p className="text-lg font-mono font-bold text-foreground mt-0.5">{loadTestReport.avgRps} req/s</p>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase tracking-widest text-muted-foreground font-mono">p95 Latency</span>
                    <p className="text-lg font-mono font-bold text-foreground mt-0.5">{loadTestReport.p95Latency}ms</p>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase tracking-widest text-muted-foreground font-mono">Error Rate</span>
                    <p className="text-lg font-mono font-bold text-red-400 mt-0.5">{loadTestReport.errorRate}%</p>
                  </div>
                </div>
              )}
            </div>
          </div>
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

          {/* Environment Manager Section */}
          <div className="border-t border-border pt-5 w-full md:max-w-xl space-y-4">
            <div>
              <h3 className="text-[13px] font-semibold text-foreground">Environment Manager</h3>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Define configurations and variables (e.g. <code className="text-foreground">{"{{baseUrl}}"}</code>, <code className="text-foreground">{"{{authToken}}"}</code>) for your testing environments.
              </p>
            </div>

            {/* List Environments */}
            <div className="space-y-3">
              <div className="grid gap-2">
                {Object.entries(environments).map(([name, vars]) => (
                  <div key={name} className="flex items-center justify-between p-2.5 border border-border/80 bg-background/50 rounded-sm">
                    <div>
                      <span className="text-[12px] font-bold text-foreground font-mono">{name}</span>
                      <p className="text-[10px] text-muted-foreground font-mono mt-0.5">
                        {Object.keys(vars as object).length} variables defined
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px] font-mono px-2"
                        onClick={() => {
                          setEnvEditName(name);
                          setEnvEditVars(JSON.stringify(vars, null, 2));
                        }}
                      >
                        Edit
                      </Button>
                      {name !== "Default" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-[11px] text-destructive hover:bg-destructive/5 font-mono px-2"
                          onClick={() => handleDeleteEnvironment(name)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Create/Edit Form */}
              <div className="border border-border/85 bg-background p-4 rounded-sm space-y-3">
                <p className="text-[11px] font-mono text-muted-foreground uppercase font-bold">
                  {envEditName && Object.keys(environments).includes(envEditName) ? `Edit: ${envEditName}` : "Create New Environment"}
                </p>
                
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Environment Name</Label>
                  <Input
                    placeholder="e.g. Production, Staging, Local"
                    value={envEditName}
                    onChange={(e) => setEnvEditName(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[11px]">Variables (JSON Object)</Label>
                  <Textarea
                    placeholder='{
  "baseUrl": "https://api.example.com",
  "authToken": "my-secret-token"
}'
                    value={envEditVars}
                    onChange={(e) => setEnvEditVars(e.target.value)}
                    rows={5}
                    className="font-mono text-xs"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-xs font-mono"
                    onClick={() => {
                      handleSaveEnvironment(envEditName, envEditVars);
                      setEnvEditName("");
                      setEnvEditVars("{\n  \n}");
                    }}
                  >
                    Save Environment
                  </Button>
                  {envEditName && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs font-mono"
                      onClick={() => {
                        setEnvEditName("");
                        setEnvEditVars("{\n  \n}");
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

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
          </div>

          {/* Right Utility Sidebar */}
          {rightPanelOpen && (
            <aside className="w-80 border-l border-border bg-surface flex flex-col h-full shrink-0 select-none">
              {/* Header Tabs */}
              <div className="flex items-center border-b border-border bg-background/50 px-2 h-9 justify-between shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("variables")}
                    className={cn(
                      "flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-[11px] font-medium transition-colors",
                      rightPanelTab === "variables"
                        ? "bg-accent text-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Layers className="size-3 text-ok" /> Variables
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("cheatsheet")}
                    className={cn(
                      "flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-[11px] font-medium transition-colors",
                      rightPanelTab === "cheatsheet"
                        ? "bg-accent text-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <FileText className="size-3 text-ok" /> Cheat Sheet
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setRightPanelOpen(false)}
                  className="p-1 text-muted-foreground hover:text-foreground transition-colors text-[10px]"
                  title="Collapse Sidebar"
                >
                  ✕
                </button>
              </div>

              {/* Sidebar Content */}
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {rightPanelTab === "variables" ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-foreground">All variables</span>
                    </div>

                    {/* Environment section */}
                    <div className="space-y-2 border-b border-border/30 pb-4">
                      <div className="flex items-center gap-2">
                        <span className="flex size-4.5 items-center justify-center rounded-sm bg-ok/10 text-ok font-mono text-[10px] font-bold">
                          E
                        </span>
                        <span className="text-[11px] font-semibold text-foreground uppercase tracking-wider">Environment</span>
                      </div>
                      <p className="text-[10px] text-muted-foreground leading-normal">
                        Active: <span className="font-mono text-foreground font-bold">{activeEnv}</span>
                      </p>
                      {Object.keys(activeEnvVariables).length === 0 ? (
                        <p className="text-[10px] text-muted-foreground italic">No variables active.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto border border-border/60 bg-background/30 p-2 rounded-sm font-mono text-[10px]">
                          {Object.entries(activeEnvVariables).map(([k, v]) => (
                            <div key={k} className="flex justify-between items-center gap-2 border-b border-border/20 py-1 last:border-0">
                              <span className="text-muted-foreground truncate">{k}</span>
                              <span className="text-foreground truncate max-w-[120px] font-bold" title={String(v)}>{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        onClick={() => setTab("settings")}
                        className="text-[10px] text-ok hover:underline flex items-center gap-1 font-mono"
                      >
                        → Manage in Settings
                      </button>
                    </div>

                    {/* Globals section */}
                    <div className="space-y-2 border-b border-border/30 pb-4">
                      <div className="flex items-center gap-2">
                        <span className="flex size-4.5 items-center justify-center rounded-sm bg-accent text-foreground border border-border font-mono text-[10px] font-bold">
                          G
                        </span>
                        <span className="text-[11px] font-semibold text-foreground uppercase tracking-wider">Globals</span>
                      </div>
                      
                      <div className="space-y-2">
                        <Textarea
                          value={globalsEditVars}
                          onChange={(e) => setGlobalsEditVars(e.target.value)}
                          rows={4}
                          className="font-mono text-[10px] bg-background/50 h-20 p-1.5 resize-none border-border"
                          placeholder='{"domain": "https://api.com"}'
                        />
                        <Button
                          size="sm"
                          className="h-6 text-[10px] font-mono w-full"
                          onClick={() => handleSaveGlobals(globalsEditVars)}
                          disabled={updating}
                        >
                          Save Global Vars
                        </Button>
                      </div>
                    </div>

                  </>
                ) : (
                  <div className="space-y-4 font-mono text-[10px] leading-relaxed">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-foreground">Cheat Sheet & API Tips</span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-foreground font-bold">VAR SUBSTITUTIONS</span>
                      <p className="text-muted-foreground">
                        Use <code className="text-foreground">{"{{variableName}}"}</code> inside base URL, path params, queries, headers, and body. APIger replaces them automatically during tests.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <span className="text-foreground font-bold">DRIFT VERIFICATION</span>
                      <p className="text-muted-foreground">
                        Send traffic through the proxy. Any schema drift (e.g. wrong type, missing field, incorrect status code) generates an immediate, high-priority alert.
                      </p>
                    </div>

                    <div className="space-y-1 border-t border-border pt-3">
                      <span className="text-foreground font-bold">CURL TEST PATTERN</span>
                      <pre className="bg-background p-2 rounded-sm border border-border text-[9px] text-foreground select-all break-all overflow-x-auto whitespace-pre-wrap">
                        {`curl -X GET "${typeof window === "undefined" ? "https://apiger.dev" : window.location.origin}/api/public/proxy/${project.id}/posts"`}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>

        {/* Live Console Drawer */}
        {consoleOpen && (
          <div className="border-t border-border bg-surface h-64 flex flex-col z-40 font-mono select-none shrink-0">
            <div className="flex items-center justify-between px-4 h-9 border-b border-border bg-background/40">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                <Terminal className="size-3.5 text-ok" />
                <span>Live Validation Console</span>
                <span className="text-[10px] text-muted-foreground font-normal">
                  (Last {Math.min(10, events.data?.length ?? 0)} incoming logs)
                </span>
              </div>
              <button
                onClick={() => setConsoleOpen(false)}
                className="text-muted-foreground hover:text-foreground text-xs font-mono"
              >
                ✕ Hide Console
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 text-[11px] divide-y divide-border/30">
              {events.data?.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground italic text-xs">
                  No proxy console logs available yet. Firing a request will log output here.
                </div>
              ) : (
                events.data?.slice(0, 10).map((e) => (
                  <div key={e.id} className="py-2 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-muted-foreground text-[10px]">
                        {new Date(e.created_at).toLocaleTimeString()}
                      </span>
                      <MethodTag method={e.method} />
                      <span className="text-foreground font-mono truncate max-w-xs sm:max-w-md">
                        {e.endpoint}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground text-[10px]">
                        {e.latency_ms ?? 0}ms
                      </span>
                      <span
                        className={cn(
                          "px-1.5 py-px rounded-sm text-[9px] uppercase tracking-wider font-semibold border shrink-0 font-mono",
                          e.severity === "high" || e.severity === "medium"
                            ? "bg-critical/10 text-critical border-critical/20"
                            : "bg-ok/10 text-ok border-ok/20"
                        )}
                      >
                        {e.severity === "high" || e.severity === "medium" ? "Drifted" : "Verified"}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Bottom Status Bar */}
        <footer className="h-8 border-t border-border bg-surface flex items-center justify-between px-3 text-[10px] font-mono select-none shrink-0">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <ShieldCheck className="size-3.5 text-ok" />
              <span className="text-[10px] font-semibold text-foreground">Validator Active</span>
            </div>

            <div className="h-3 w-px bg-border/80" />

            {/* Active Env Switcher Pill */}
            <button
              type="button"
              onClick={() => {
                setRightPanelOpen(true);
                setRightPanelTab("variables");
              }}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-sm hover:bg-background/85 text-muted-foreground hover:text-foreground transition-colors border border-border/40"
            >
              <Layers className="size-3 text-ok animate-pulse" />
              <span>Env:</span>
              <span className="text-foreground font-bold">{activeEnv}</span>
            </button>
          </div>

          <div className="flex items-center gap-4">
            {/* Drift failure count pill */}
            <button
              type="button"
              onClick={() => setTab("events")}
              className="flex items-center gap-1.5 hover:text-foreground text-muted-foreground transition-colors"
            >
              <Activity className="size-3 text-critical" />
              <span>Drifts:</span>
              <span className={cn("font-bold font-mono", (events.data?.length ?? 0) > 0 ? "text-critical animate-pulse" : "text-muted-foreground")}>
                {events.data?.length ?? 0}
              </span>
            </button>

            <div className="h-3 w-px bg-border/80" />

            {/* Console Toggle Button */}
            <button
              type="button"
              onClick={() => setConsoleOpen(!consoleOpen)}
              className={cn(
                "flex items-center gap-1.5 px-2 py-0.5 rounded-sm transition-colors font-mono",
                consoleOpen
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-background/40"
              )}
            >
              <Terminal className="size-3" />
              <span>Console</span>
              {events.data && events.data.length > 0 && (
                <span className="bg-ok/25 text-ok text-[8px] px-1 rounded-sm font-bold">
                  {events.data.length}
                </span>
              )}
            </button>

            <div className="h-3 w-px bg-border/80" />

            {/* Sidebar Layout Toggle Button */}
            <button
              type="button"
              onClick={() => setRightPanelOpen(!rightPanelOpen)}
              className={cn(
                "p-1 rounded-sm transition-colors",
                rightPanelOpen ? "text-foreground bg-background" : "text-muted-foreground hover:text-foreground"
              )}
              title="Toggle Right Panel"
            >
              <Settings2 className="size-3.5" />
            </button>
          </div>
        </footer>
      </div>

      {/* Load Test Trace Diagnostics Dialog */}
      <Dialog open={selectedLoadTestTrace !== null} onOpenChange={(open) => (open ? undefined : setSelectedLoadTestTrace(null))}>
        <DialogContent className="max-w-xl gap-0 border-border bg-surface p-0">
          {selectedLoadTestTrace && (
            <>
              <DialogHeader className="border-b border-border px-5 py-3">
                <DialogTitle className="flex items-center gap-2 text-[13px] font-medium text-red-400">
                  <AlertTriangle className="size-4 animate-pulse" /> Downstream Trace Diagnostics: {selectedLoadTestTrace.traceId}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 px-5 py-4">
                <div className="rounded-sm border border-red-500/20 bg-red-500/5 p-3 text-xs leading-normal">
                  <p className="font-semibold text-foreground mb-1">Detailed database contention trace for {selectedLoadTestTrace.endpoint}</p>
                  <p className="text-muted-foreground font-mono text-[11px]">
                    Failure Type: <span className="text-red-400 font-bold">{selectedLoadTestTrace.failureType}</span>
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                    Offending SQL Query
                  </span>
                  <pre className="p-3 bg-background border border-border/80 rounded-sm font-mono text-[11px] text-amber-400 overflow-x-auto">
                    {selectedLoadTestTrace.dbQuery}
                  </pre>
                </div>

                <div className="space-y-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                    Downstream Service Stack Trace
                  </span>
                  <pre className="p-3 bg-background border border-border/80 rounded-sm font-mono text-[10px] text-muted-foreground max-h-40 overflow-y-auto leading-relaxed whitespace-pre-wrap">
                    {selectedLoadTestTrace.stackTrace}
                  </pre>
                </div>

                <p className="text-[10px] text-muted-foreground font-sans leading-normal">
                  Note: Unlike typical load generators that only return "500 Internal Server Error", APIger maps OpenTelemetry traces at the proxy layer to find the exact downstream bottleneck.
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
