import type { Condition, RuntimeApp } from "./types.js";

/*
 * Conditions are data, not code: a property path, a comparison and a value. Nothing here ever
 * evaluates a string as an expression, and paths cannot reach inherited properties.
 */

const BLOCKED = new Set(["__proto__", "constructor", "prototype"]);
const SEGMENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Reads `a.b.c` from plain data. Returns undefined for anything missing, inherited or blocked. */
export function resolvePath(scope: unknown, path: string): unknown {
  let current: unknown = scope;
  for (const segment of path.split(".")) {
    if (!SEGMENT.test(segment) || BLOCKED.has(segment)) return undefined;
    if (current === null || typeof current !== "object") return undefined;
    if (!Object.hasOwn(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function isTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === "") return false;
  if (typeof value === "string") return !["false", "0"].includes(value.toLowerCase());
  return true;
}

function numeric(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return undefined;
}

function looseEqual(a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return a === b;
  const na = numeric(a);
  const nb = numeric(b);
  if (na !== undefined && nb !== undefined) return na === nb;
  return String(a) === String(b);
}

export function evaluateCondition(test: Condition, scope: unknown): boolean {
  const left = resolvePath(scope, test.left);
  switch (test.op) {
    case "truthy":
      return isTruthy(left);
    case "eq":
      return looseEqual(left, test.right);
    case "neq":
      return !looseEqual(left, test.right);
    case "gt":
    case "lt": {
      const a = numeric(left);
      const b = numeric(test.right);
      if (a === undefined || b === undefined) return false;
      return test.op === "gt" ? a > b : a < b;
    }
  }
}

/** Builds the data conditions can read: query results under their scope keys, then state values. */
export function buildScope(
  app: Pick<RuntimeApp, "queries">,
  queryResults: Readonly<Record<string, unknown>>,
  state: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const scope: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const query of Object.values(app.queries)) {
    if (Object.hasOwn(queryResults, query.id)) scope[query.scopeKey] = queryResults[query.id];
  }
  for (const [key, value] of Object.entries(state)) scope[key] = value;
  return scope;
}

/** "Get campaign" becomes "getCampaign". Used as the name of a query's result in conditions. */
export function scopeKey(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter((w) => w !== "");
  const key = words
    .map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("");
  return /^[A-Za-z_]/.test(key) ? key : `q${key}`;
}
