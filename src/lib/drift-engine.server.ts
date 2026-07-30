/**
 * Compiled-schema cache + validation engine.
 *
 * LLD: recompiling a large OpenAPI document per request destroys throughput, so
 * compiled ajv validators are memoised in a process-global LRU keyed by
 * `projectId:specVersion:path:method:status`. The cache survives across requests
 * inside a warm server instance and is bounded so a noisy tenant cannot exhaust
 * memory.
 */
import Ajv2020, { type ErrorObject, type ValidateFunction } from "ajv/dist/2020";
import addFormats from "ajv-formats";

import {
  expectedLabel,
  matchSpecPath,
  responseSchemaFor,
  severityFor,
  type JsonValue,
} from "@/lib/openapi";

export interface DriftFinding {
  method: string;
  endpoint: string;
  statusCode: number;
  severity: "high" | "medium" | "low";
  instancePath: string;
  expectedType: string;
  actualValue: string;
  message: string;
}

const MAX_CACHE_ENTRIES = 256;

interface CacheEntry {
  validate: ValidateFunction | null;
}

// Global singleton so HMR / multiple module graphs share one cache.
const globalScope = globalThis as typeof globalThis & {
  __driftguardSchemaCache?: Map<string, CacheEntry>;
  __driftguardAjv?: Ajv2020;
};

function cache(): Map<string, CacheEntry> {
  if (!globalScope.__driftguardSchemaCache) {
    globalScope.__driftguardSchemaCache = new Map<string, CacheEntry>();
  }
  return globalScope.__driftguardSchemaCache;
}

function ajv(): Ajv2020 {
  if (!globalScope.__driftguardAjv) {
    const instance = new Ajv2020({
      strict: false,
      allErrors: true,
      allowUnionTypes: true,
      validateFormats: true,
    });
    addFormats(instance);
    globalScope.__driftguardAjv = instance;
  }
  return globalScope.__driftguardAjv;
}

function lruGet(key: string): CacheEntry | undefined {
  const store = cache();
  const entry = store.get(key);
  if (entry) {
    // refresh recency
    store.delete(key);
    store.set(key, entry);
  }
  return entry;
}

function lruSet(key: string, entry: CacheEntry): void {
  const store = cache();
  store.set(key, entry);
  while (store.size > MAX_CACHE_ENTRIES) {
    const oldest = store.keys().next();
    if (oldest.done) break;
    store.delete(oldest.value);
  }
}

export function cacheStats(): { size: number; capacity: number } {
  return { size: cache().size, capacity: MAX_CACHE_ENTRIES };
}

function truncate(value: string, max = 240): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function valueAtPointer(root: unknown, pointer: string): unknown {
  if (!pointer) return root;
  let current: unknown = root;
  for (const rawSegment of pointer.split("/").slice(1)) {
    const segment = rawSegment.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(current)) {
      current = current[Number(segment)];
    } else if (typeof current === "object" && current !== null) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function describe(error: ErrorObject): string {
  switch (error.keyword) {
    case "type":
      return `Type mismatch: expected ${String(error.params.type)}`;
    case "required":
      return `Required property "${String(error.params.missingProperty)}" missing from response payload`;
    case "enum":
      return "Value not permitted by enum constraint";
    case "format":
      return `String does not match required format "${String(error.params.format)}"`;
    case "additionalProperties":
      return `Undocumented property "${String(error.params.additionalProperty)}" present in response`;
    default:
      return error.message ?? `Constraint "${error.keyword}" violated`;
  }
}

/**
 * Compile (or reuse) the validator for one operation. Returns `null` when the
 * spec documents no JSON schema for this operation/status — an undocumented
 * response is not treated as drift by the MVP.
 */
function getValidator(params: {
  projectId: string;
  specVersion: string;
  spec: JsonValue;
  specPath: string;
  method: string;
  statusCode: number;
}): ValidateFunction | null {
  const key = `${params.projectId}:${params.specVersion}:${params.specPath}:${params.method}:${params.statusCode}`;
  const cached = lruGet(key);
  if (cached) return cached.validate;

  const schema = responseSchemaFor(
    params.spec,
    params.specPath,
    params.method,
    params.statusCode,
  );

  if (schema === null) {
    lruSet(key, { validate: null });
    return null;
  }

  // Inline the component registry so local $ref pointers resolve.
  const components =
    typeof params.spec === "object" && params.spec !== null && !Array.isArray(params.spec)
      ? (params.spec as Record<string, JsonValue>).components
      : undefined;

  const rootSchema =
    typeof schema === "object" && schema !== null && !Array.isArray(schema)
      ? { ...(schema as Record<string, JsonValue>), ...(components ? { components } : {}) }
      : schema;

  const validate = ajv().compile(rootSchema as object);
  lruSet(key, { validate });
  return validate;
}

/**
 * Validate an upstream JSON payload against the project's OpenAPI contract.
 * Never throws — a broken spec produces zero findings rather than dropping traffic.
 */
export function detectDrift(input: {
  projectId: string;
  specVersion: string;
  spec: JsonValue;
  requestPath: string;
  method: string;
  statusCode: number;
  payload: unknown;
}): DriftFinding[] {
  try {
    const specPath = matchSpecPath(input.spec, input.requestPath);
    if (!specPath) return [];

    const validate = getValidator({
      projectId: input.projectId,
      specVersion: input.specVersion,
      spec: input.spec,
      specPath,
      method: input.method,
      statusCode: input.statusCode,
    });
    if (!validate) return [];

    if (validate(input.payload)) return [];

    const errors = validate.errors ?? [];
    const findings: DriftFinding[] = [];
    const seen = new Set<string>();

    for (const error of errors.slice(0, 25)) {
      const instancePath =
        error.keyword === "required"
          ? `${error.instancePath}/${String(error.params.missingProperty)}`
          : error.instancePath || "/";
      const dedupeKey = `${instancePath}:${error.keyword}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const actual =
        error.keyword === "required"
          ? "undefined"
          : truncate(JSON.stringify(valueAtPointer(input.payload, error.instancePath)) ?? "undefined");

      findings.push({
        method: input.method.toUpperCase(),
        endpoint: specPath,
        statusCode: input.statusCode,
        severity: severityFor(error.keyword),
        instancePath,
        expectedType: expectedLabel(
          error.keyword,
          error.params as Record<string, unknown>,
          error.schema,
        ),
        actualValue: actual,
        message: describe(error),
      });
    }

    return findings;
  } catch (error) {
    // Fail-safe: validation must never surface to the caller.
    console.error("[driftguard] validation engine error", error);
    return [];
  }
}
