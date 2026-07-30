/**
 * Browser-safe OpenAPI helpers shared by the proxy (server) and the portal (client).
 * No runtime dependency on ajv or the database layer.
 */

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
