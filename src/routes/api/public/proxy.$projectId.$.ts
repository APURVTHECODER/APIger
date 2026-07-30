/**
 * DriftGuard edge proxy.
 *
 *   /api/public/proxy/:projectId/*  ->  <project.target_api_url>/*
 *
 * Critical-path rules:
 *  1. The upstream response is returned to the caller as soon as it is read.
 *  2. Schema validation + drift persistence run detached from the response cycle
 *     (Next.js `after()` equivalent for this runtime: a non-awaited task handed to
 *     the platform `waitUntil` when available).
 *  3. Every failure mode — missing project, dead database, ajv explosion — is
 *     caught and logged; upstream traffic is never dropped or delayed.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import type { JsonValue } from "@/lib/openapi";

const paramsSchema = z.object({
  projectId: z.string().uuid(),
  _: z.string().optional(),
});

interface ProjectRecord {
  id: string;
  target_api_url: string;
  openapi_spec: JsonValue;
  updated_at: string;
}

const PROJECT_TTL_MS = 30_000;

const globalScope = globalThis as typeof globalThis & {
  __driftguardProjects?: Map<string, { at: number; record: ProjectRecord | null }>;
};

function projectCache(): Map<string, { at: number; record: ProjectRecord | null }> {
  if (!globalScope.__driftguardProjects) globalScope.__driftguardProjects = new Map();
  return globalScope.__driftguardProjects;
}

async function loadProject(projectId: string): Promise<ProjectRecord | null> {
  const cached = projectCache().get(projectId);
  if (cached && Date.now() - cached.at < PROJECT_TTL_MS) return cached.record;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("projects")
    .select("id, target_api_url, openapi_spec, updated_at")
    .eq("id", projectId)
    .maybeSingle();

  if (error) {
    console.error("[driftguard] project lookup failed", error.message);
    return cached?.record ?? null;
  }

  const record = (data as ProjectRecord | null) ?? null;
  projectCache().set(projectId, { at: Date.now(), record });
  return record;
}

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "content-encoding",
]);

function forwardHeaders(source: Headers): Headers {
  const headers = new Headers();
  source.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) headers.set(key, value);
  });
  return headers;
}

function schedule(task: () => Promise<void>): void {
  const run = () =>
    task().catch((error) => console.error("[driftguard] background task failed", error));
  const ctx = (globalThis as { __unstable_waitUntil?: (p: Promise<unknown>) => void })
    .__unstable_waitUntil;
  if (typeof ctx === "function") {
    ctx(run());
    return;
  }
  void run();
}

async function persistDrift(args: {
  project: ProjectRecord;
  requestPath: string;
  method: string;
  statusCode: number;
  bodyText: string;
  latencyMs: number;
}): Promise<void> {
  let payload: unknown;
  try {
    payload = JSON.parse(args.bodyText);
  } catch {
    return; // non-JSON upstream body — nothing to validate
  }

  const { detectDrift } = await import("@/lib/drift-engine.server");
  const findings = detectDrift({
    projectId: args.project.id,
    specVersion: args.project.updated_at,
    spec: args.project.openapi_spec,
    requestPath: args.requestPath,
    method: args.method,
    statusCode: args.statusCode,
    payload,
  });

  if (findings.length === 0) return;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("drift_events").insert(
    findings.map((finding) => ({
      project_id: args.project.id,
      method: finding.method,
      endpoint: finding.endpoint,
      status_code: finding.statusCode,
      severity: finding.severity,
      instance_path: finding.instancePath,
      expected_type: finding.expectedType,
      actual_value: finding.actualValue,
      message: finding.message,
      latency_ms: args.latencyMs,
    })),
  );

  if (error) console.error("[driftguard] drift persistence failed", error.message);
}

async function handle({
  request,
  params,
}: {
  request: Request;
  params: Record<string, string | undefined>;
}): Promise<Response> {
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    return Response.json({ error: "Invalid proxy target" }, { status: 400 });
  }

  const project = await loadProject(parsed.data.projectId);
  if (!project) {
    return Response.json({ error: "Unknown project" }, { status: 404 });
  }

  const incoming = new URL(request.url);
  const isMock = incoming.searchParams.get("mock") === "true" || request.headers.get("x-driftguard-mock") === "true";

  // Extract path suffix directly from incoming URL pathname
  const prefix = `/api/public/proxy/${parsed.data.projectId}`;
  const rawSuffix = incoming.pathname.startsWith(prefix)
    ? incoming.pathname.slice(prefix.length)
    : "";
  const suffix = rawSuffix.replace(/^\/+/, "");
  const requestPath = suffix ? `/${suffix}` : "/";

  // 1. Check Mock Mode
  if (isMock) {
    const { matchSpecPath, responseSchemaFor, generateMockData } = await import("@/lib/openapi");
    const specPath = matchSpecPath(project.openapi_spec, requestPath);
    const mockStatusCode = Number(incoming.searchParams.get("status") || "200");
    
    let mockPayload: any = null;
    let schemaFound = false;

    if (specPath) {
      const schema = responseSchemaFor(project.openapi_spec, specPath, request.method, mockStatusCode);
      if (schema) {
        const components = typeof project.openapi_spec === "object" && project.openapi_spec !== null && !Array.isArray(project.openapi_spec)
          ? (project.openapi_spec as any).components
          : undefined;
        mockPayload = generateMockData(schema, components);
        schemaFound = true;
      }
    }

    if (!schemaFound) {
      // Fallback response with warning
      mockPayload = {
        message: "Auto-generated mock. No exact schema found for this endpoint in your spec.",
        method: request.method,
        path: requestPath,
        status: mockStatusCode,
      };
    }

    return Response.json(mockPayload, {
      status: mockStatusCode,
      headers: {
        "x-driftguard-mocked": "true",
        "x-driftguard-project": project.id,
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
      }
    });
  }

  const base = project.target_api_url.replace(/\/+$/, "");
  const upstreamUrl = suffix
    ? `${base}/${suffix}${incoming.search}`
    : `${base}${incoming.search}`;

  console.log(`[driftguard] Upstream target: ${upstreamUrl}`);

  const startedAt = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers: forwardHeaders(request.headers),
      body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(),
      redirect: "manual",
    });
  } catch (error) {
    console.error("[driftguard] upstream unreachable", error);
    return Response.json({ error: "Upstream unreachable" }, { status: 502 });
  }
  const latencyMs = Date.now() - startedAt;

  const bodyText = await upstream.text();
  const responseHeaders = forwardHeaders(upstream.headers);
  responseHeaders.set("x-driftguard-project", project.id);
  responseHeaders.set("x-driftguard-latency", String(latencyMs));
  responseHeaders.set("Access-Control-Allow-Origin", "*");
  responseHeaders.set("Access-Control-Allow-Headers", "*");

  const isPlayground = request.headers.get("x-driftguard-playground") === "true";
  let driftFindingsJson = "[]";
  let driftCount = 0;

  if (isPlayground) {
    let payload: any = null;
    try {
      payload = JSON.parse(bodyText);
    } catch {}

    if (payload !== null) {
      const { detectDrift } = await import("@/lib/drift-engine.server");
      const findings = detectDrift({
        projectId: project.id,
        specVersion: project.updated_at,
        spec: project.openapi_spec,
        requestPath,
        method: request.method,
        statusCode: upstream.status,
        payload,
      });

      driftCount = findings.length;
      driftFindingsJson = JSON.stringify(findings);

      if (findings.length > 0) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error: dbErr } = await supabaseAdmin.from("drift_events").insert(
          findings.map((finding) => ({
            project_id: project.id,
            method: finding.method,
            endpoint: finding.endpoint,
            status_code: finding.statusCode,
            severity: finding.severity,
            instance_path: finding.instancePath,
            expected_type: finding.expectedType,
            actual_value: finding.actualValue,
            message: finding.message,
            latency_ms: latencyMs,
          })),
        );
        if (dbErr) {
          console.error("[driftguard] playground drift persistence failed", dbErr.message);
        }
      }
    }
    
    responseHeaders.set("x-driftguard-drift", driftCount > 0 ? "true" : "false");
    responseHeaders.set("x-driftguard-findings-count", String(driftCount));
    responseHeaders.set("x-driftguard-findings", encodeURIComponent(driftFindingsJson));
  } else {
    // Detached from the response cycle — validation never blocks the client.
    schedule(() =>
      persistDrift({
        project,
        requestPath,
        method: request.method,
        statusCode: upstream.status,
        bodyText,
        latencyMs,
      }),
    );
  }

  return new Response(bodyText, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const Route = createFileRoute("/api/public/proxy/$projectId/$")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
    },
  },
});