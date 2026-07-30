/**
 * Browser-safe OpenAPI helpers shared by the proxy (server) and the portal (client).
 * No runtime dependency on ajv or the database layer.
 */
import * as jsyaml from "js-yaml";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export const HTTP_METHODS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface OperationSummary {
  method: HttpMethod;
  path: string;
  operationId: string | null;
  summary: string | null;
  statusCodes: string[];
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function specTitle(spec: JsonValue): string {
  if (!isObject(spec) || !isObject(spec.info)) return "Untitled API";
  return typeof spec.info.title === "string" ? spec.info.title : "Untitled API";
}

export function specVersion(spec: JsonValue): string {
  if (!isObject(spec) || !isObject(spec.info)) return "0.0.0";
  return typeof spec.info.version === "string" ? spec.info.version : "0.0.0";
}

export function listOperations(spec: JsonValue): OperationSummary[] {
  if (!isObject(spec) || !isObject(spec.paths)) return [];
  const operations: OperationSummary[] = [];

  for (const [path, pathItemValue] of Object.entries(spec.paths)) {
    if (!isObject(pathItemValue)) continue;
    for (const method of HTTP_METHODS) {
      const operation = pathItemValue[method];
      if (!isObject(operation)) continue;
      const responses = isObject(operation.responses) ? operation.responses : {};
      operations.push({
        method,
        path,
        operationId:
          typeof operation.operationId === "string" ? operation.operationId : null,
        summary: typeof operation.summary === "string" ? operation.summary : null,
        statusCodes: Object.keys(responses),
      });
    }
  }

  return operations.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

export interface SpecDiff {
  type: "added" | "removed" | "changed" | "breaking";
  path: string;
  method: string;
  message: string;
}

/**
 * Compare two OpenAPI specifications and identify additions, removals, and breaking changes.
 */
export function diffSpecs(oldSpec: JsonValue, newSpec: JsonValue): SpecDiff[] {
  const diffs: SpecDiff[] = [];
  const oldOps = listOperations(oldSpec);
  const newOps = listOperations(newSpec);

  const oldMap = new Map<string, OperationSummary>();
  for (const op of oldOps) {
    oldMap.set(`${op.method}:${op.path}`, op);
  }

  const newMap = new Map<string, OperationSummary>();
  for (const op of newOps) {
    newMap.set(`${op.method}:${op.path}`, op);
  }

  // 1. Check for added operations
  for (const newOp of newOps) {
    const key = `${newOp.method}:${newOp.path}`;
    if (!oldMap.has(key)) {
      diffs.push({
        type: "added",
        path: newOp.path,
        method: newOp.method,
        message: `Endpoint added: ${newOp.method.toUpperCase()} ${newOp.path}`
      });
    }
  }

  // 2. Check for removed or changed operations
  for (const oldOp of oldOps) {
    const key = `${oldOp.method}:${oldOp.path}`;
    if (!newMap.has(key)) {
      diffs.push({
        type: "breaking",
        path: oldOp.path,
        method: oldOp.method,
        message: `Endpoint removed (BREAKING): ${oldOp.method.toUpperCase()} ${oldOp.path}`
      });
    } else {
      const newOp = newMap.get(key)!;
      
      // Look for removed response codes
      for (const oldCode of oldOp.statusCodes) {
        if (!newOp.statusCodes.includes(oldCode)) {
          diffs.push({
            type: "breaking",
            path: oldOp.path,
            method: oldOp.method,
            message: `Response code ${oldCode} removed (BREAKING) from ${oldOp.method.toUpperCase()} ${oldOp.path}`
          });
        }
      }

      // Look for added response codes
      for (const newCode of newOp.statusCodes) {
        if (!oldOp.statusCodes.includes(newCode)) {
          diffs.push({
            type: "added",
            path: oldOp.path,
            method: oldOp.method,
            message: `Response code ${newCode} added to ${oldOp.method.toUpperCase()} ${oldOp.path}`
          });
        }
      }
    }
  }

  return diffs;
}

/**
 * Match a concrete request path (`/charges/ch_123`) against templated spec paths
 * (`/charges/{id}`). Literal segments win over templated ones so that
 * `/charges/summary` is preferred over `/charges/{id}` when both exist.
 */
export function matchSpecPath(spec: JsonValue, requestPath: string): string | null {
  if (!isObject(spec) || !isObject(spec.paths)) return null;
  const requestSegments = normalize(requestPath).split("/");

  let best: { path: string; score: number } | null = null;

  for (const candidate of Object.keys(spec.paths)) {
    const candidateSegments = normalize(candidate).split("/");
    if (candidateSegments.length !== requestSegments.length) continue;

    let score = 0;
    let matched = true;
    for (let i = 0; i < candidateSegments.length; i += 1) {
      const candidateSegment = candidateSegments[i];
      const requestSegment = requestSegments[i];
      const isTemplate =
        candidateSegment.startsWith("{") && candidateSegment.endsWith("}");
      if (isTemplate) continue;
      if (candidateSegment !== requestSegment) {
        matched = false;
        break;
      }
      score += 1;
    }

    if (matched && (best === null || score > best.score)) {
      best = { path: candidate, score };
    }
  }

  return best?.path ?? null;
}

function normalize(path: string): string {
  const trimmed = path.split("?")[0].replace(/\/+$/, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * Resolve the JSON response schema for an operation, falling back from the exact
 * status code to `2XX` and then `default`.
 */
export function responseSchemaFor(
  spec: JsonValue,
  specPath: string,
  method: string,
  statusCode: number,
): JsonValue | null {
  if (!isObject(spec) || !isObject(spec.paths)) return null;
  const pathItem = spec.paths[specPath];
  if (!isObject(pathItem)) return null;
  const operation = pathItem[method.toLowerCase()];
  if (!isObject(operation) || !isObject(operation.responses)) return null;

  const responses = operation.responses;
  const keys = [
    String(statusCode),
    `${String(statusCode)[0]}XX`,
    `${String(statusCode)[0]}xx`,
    "default",
  ];

  for (const key of keys) {
    const response = responses[key];
    if (!isObject(response) || !isObject(response.content)) continue;
    for (const [mediaType, media] of Object.entries(response.content)) {
      if (!mediaType.includes("json") || !isObject(media)) continue;
      if (media.schema !== undefined) return media.schema;
    }
  }

  return null;
}

/** Human label for a failing ajv keyword, used in the drift table. */
export function expectedLabel(
  keyword: string,
  params: Record<string, unknown>,
  schemaValue: unknown,
): string {
  switch (keyword) {
    case "type":
      return typeof params.type === "string" ? params.type : "type";
    case "enum":
      return Array.isArray(params.allowedValues)
        ? `enum(${params.allowedValues.join(",")})`
        : "enum";
    case "format":
      return `format:${String(params.format ?? "unknown")}`;
    case "required":
      return "required";
    case "additionalProperties":
      return "no additional properties";
    default:
      return typeof schemaValue === "string" || typeof schemaValue === "number"
        ? `${keyword}:${schemaValue}`
        : keyword;
  }
}

export function severityFor(keyword: string): "high" | "medium" | "low" {
  if (keyword === "type" || keyword === "required" || keyword === "enum") return "high";
  if (keyword === "format" || keyword === "additionalProperties") return "medium";
  return "low";
}

/**
 * Convert standard Postman Collection V2.1 JSON into an OpenAPI spec.
 */
export function convertPostmanToOpenApi(postman: any): JsonObject {
  const openapi: JsonObject = {
    openapi: "3.0.0",
    info: {
      title: (postman.info && postman.info.name) || "Imported Postman Collection",
      version: "1.0.0",
      description: (postman.info && postman.info.description) || "Converted from Postman Collection v2.1"
    },
    paths: {} as JsonObject
  };

  // Helper to generate schema from dynamic values
  function generateSchemaFromValue(value: unknown): any {
    if (value === null || value === undefined) return { type: "string" };
    if (typeof value === "string") return { type: "string" };
    if (typeof value === "number") return { type: "number" };
    if (typeof value === "boolean") return { type: "boolean" };
    if (Array.isArray(value)) {
      const itemSchema = value.length > 0 ? generateSchemaFromValue(value[0]) : { type: "string" };
      return { type: "array", items: itemSchema };
    }
    if (typeof value === "object") {
      const properties: Record<string, any> = {};
      const required: string[] = [];
      for (const [key, val] of Object.entries(value)) {
        properties[key] = generateSchemaFromValue(val);
        required.push(key);
      }
      return { type: "object", properties, required };
    }
    return { type: "string" };
  }

  // Parse path variables: e.g. /users/:id or /users/{{id}} -> /users/{id}
  function formatPath(urlObj: any): string {
    if (!urlObj) return "/";
    let pathStr = "";
    if (typeof urlObj === "string") {
      pathStr = urlObj.split("?")[0];
      try {
        if (pathStr.includes("://")) {
          pathStr = new URL(pathStr).pathname;
        }
      } catch {}
    } else if (Array.isArray(urlObj.path)) {
      pathStr = "/" + urlObj.path.map((segment: any) => {
        if (typeof segment === "object" && segment.value !== undefined) {
          return segment.value;
        }
        return String(segment);
      }).join("/");
    } else if (typeof urlObj.raw === "string") {
      pathStr = urlObj.raw.split("?")[0];
      try {
        if (pathStr.includes("://")) {
          pathStr = new URL(pathStr).pathname;
        } else if (pathStr.includes("/")) {
          pathStr = pathStr.replace(/^\{\{[^}]+\}\}/, "");
        }
      } catch {}
    }

    if (!pathStr.startsWith("/")) {
      pathStr = "/" + pathStr;
    }

    return pathStr
      .replace(/:([a-zA-Z0-9_]+)/g, "{$1}")
      .replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, "{$1}");
  }

  function processItems(items: any[]) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (Array.isArray(item.item)) {
        processItems(item.item);
      } else if (item.request) {
        const req = item.request;
        const method = String(req.method || "GET").toLowerCase();
        const path = formatPath(req.url);

        const paths = openapi.paths as JsonObject;
        if (!paths[path]) {
          paths[path] = {} as JsonObject;
        }

        const pathItem = paths[path] as JsonObject;
        const op: JsonObject = {
          summary: item.name || `${method.toUpperCase()} ${path}`,
          description: req.description || "",
          responses: {
            "200": {
              description: "Successful response",
              content: {
                "application/json": {
                  schema: { type: "object" }
                }
              }
            }
          } as JsonObject
        };

        const pathParamsMatch = path.match(/\{([a-zA-Z0-9_]+)\}/g);
        if (pathParamsMatch) {
          op.parameters = pathParamsMatch.map((pMatch) => {
            const pName = pMatch.slice(1, -1);
            return {
              name: pName,
              in: "path",
              required: true,
              schema: { type: "string" }
            };
          }) as any;
        }

        if (req.body && req.body.mode === "raw" && req.body.options?.raw?.language === "json") {
          try {
            const bodyVal = JSON.parse(req.body.raw);
            op.requestBody = {
              content: {
                "application/json": {
                  schema: generateSchemaFromValue(bodyVal)
                }
              }
            };
          } catch {}
        }

        if (Array.isArray(item.response) && item.response.length > 0) {
          const responsesObj: JsonObject = {};
          for (const resp of item.response) {
            const code = String(resp.code || "200");
            const respBody = resp.body;
            let schema = { type: "object" };
            if (respBody) {
              try {
                const parsedBody = JSON.parse(respBody);
                schema = generateSchemaFromValue(parsedBody);
              } catch {}
            }
            responsesObj[code] = {
              description: resp.name || `Status ${code}`,
              content: {
                "application/json": {
                  schema
                }
              }
            };
          }
          op.responses = responsesObj;
        }

        pathItem[method] = op;
      }
    }
  }

  processItems(postman.item || []);
  return openapi;
}

/**
 * Safely parse an OpenAPI spec string supporting both JSON and YAML formats,
 * as well as auto-detecting and converting Postman Collection JSON files.
 */
export function parseOpenApiSpec(rawInput: string): JsonValue {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Specification content is empty.");
  }

  // 1. Try standard JSON parse
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && (parsed.info?.schema?.includes("postman.com") || parsed.item)) {
        return convertPostmanToOpenApi(parsed) as JsonValue;
      }
      return parsed as JsonValue;
    } catch (err: any) {
      throw new Error(`Invalid JSON: ${err.message}`);
    }
  }

  // 2. Try YAML parse using js-yaml
  try {
    const parsed = jsyaml.load(trimmed);
    if (parsed && typeof parsed === "object") {
      const p = parsed as any;
      if (p.info?.schema?.includes("postman.com") || p.item) {
        return convertPostmanToOpenApi(p) as JsonValue;
      }
      if (p.openapi || p.swagger || p.info || p.paths) {
        return p as JsonValue;
      }
    }
    throw new Error("Unable to identify valid OpenAPI structure.");
  } catch (yamlErr: any) {
    throw new Error(`Failed to parse specification. Ensure valid JSON or YAML format. (${yamlErr.message})`);
  }
}

/**
 * Fetch and parse OpenAPI specification from a remote URL.
 */
export async function fetchAndParseSpec(url: string): Promise<{ spec: JsonValue; raw: string }> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json, application/yaml, text/yaml, */*" } });
  } catch (err: any) {
    throw new Error(`Network error fetching spec from URL: ${err.message}`);
  }

  if (!res.ok) {
    throw new Error(`Failed to fetch spec from URL (${res.status} ${res.statusText})`);
  }

  const raw = await res.text();
  const spec = parseOpenApiSpec(raw);
  return { spec, raw };
}

