import { BlueprintError } from "./errors.js";
import { migrateBlueprint } from "./migrate.js";
import { blueprintSchema, type Blueprint } from "./schema.js";
import { validateBlueprint } from "./validate.js";

/** A character range in the text, plus its 1-based line, for squiggles and "jump to". */
export interface TextSpan {
  from: number;
  to: number;
  line: number;
}

export interface TextProblem {
  severity: "error" | "warning";
  /** SYNTAX, SCHEMA_INVALID, or a validation code such as FORM_PARAM_MISSING. */
  code: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
  span?: TextSpan;
}

export interface TextAnalysis {
  /** Set when the text is structurally a valid blueprint. It may still have validation errors. */
  blueprint?: Blueprint;
  problems: TextProblem[];
}

/**
 * Reads blueprint JSON as typed by a person: reports syntax errors with a position, structural
 * (schema) errors at the offending property, then the whole-graph validation errors and warnings.
 */
export function analyzeBlueprintText(text: string): TextAnalysis {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const offset = syntaxOffset(message, text);
    return {
      problems: [
        {
          severity: "error",
          code: "SYNTAX",
          message: `Not valid JSON: ${message.replace(/ in JSON at position \d+.*$/, "").replace(/\s*\(line \d+ column \d+\)/, "")}`,
          span: spanAt(text, offset, offset + 1),
        },
      ],
    };
  }

  let migrated: Record<string, unknown>;
  try {
    migrated = migrateBlueprint(raw);
  } catch (error) {
    if (error instanceof BlueprintError) {
      return { problems: [{ severity: "error", code: error.code, message: error.message, span: spanAt(text, 0, 1) }] };
    }
    throw error;
  }

  const parsed = blueprintSchema.safeParse(migrated);
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 50).map((issue): TextProblem => {
      const path = issue.path.filter((p): p is string | number => typeof p === "string" || typeof p === "number");
      const shown = path.length > 0 ? `${path.join(".")}: ` : "";
      const span = locatePath(text, path);
      const nodeId = path[0] === "nodes" && typeof path[1] === "string" ? path[1] : undefined;
      return { severity: "error", code: "SCHEMA_INVALID", message: `${shown}${issue.message}`, ...(nodeId ? { nodeId } : {}), ...(span ? { span } : {}) };
    });
    return { problems };
  }

  const blueprint = parsed.data;
  const result = validateBlueprint(blueprint);
  const problems = [...result.errors, ...result.warnings].map((issue): TextProblem => {
    const path = issue.nodeId ? ["nodes", issue.nodeId] : issue.edgeId ? ["edges", issue.edgeId] : [];
    const span = path.length > 0 ? locatePath(text, path) : undefined;
    return {
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      ...(issue.nodeId ? { nodeId: issue.nodeId } : {}),
      ...(issue.edgeId ? { edgeId: issue.edgeId } : {}),
      ...(span ? { span } : {}),
    };
  });
  return { blueprint, problems };
}

// ---- positions ----------------------------------------------------------------

function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function spanAt(text: string, from: number, to: number): TextSpan {
  const start = Math.max(0, Math.min(from, text.length));
  const end = Math.max(start, Math.min(to, text.length));
  return { from: start, to: end === start ? Math.min(start + 1, text.length) : end, line: lineOf(text, start) };
}

/** Engines word JSON errors differently; pull out a character position or line and column. */
function syntaxOffset(message: string, text: string): number {
  const pos = /position (\d+)/.exec(message);
  if (pos) return Number(pos[1]);
  const lc = /line (\d+) column (\d+)/.exec(message);
  if (lc) {
    const lines = text.split("\n");
    const line = Number(lc[1]);
    let offset = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) offset += (lines[i] as string).length + 1;
    return offset + Number(lc[2]) - 1;
  }
  return text.length; // for example "Unexpected end of JSON input"
}

/**
 * Finds where a property path starts in JSON text, e.g. ["nodes","page_x","props","route"]. If the full path is
 * not present (a missing property), the closest existing parent is returned.
 */
export function locatePath(text: string, path: readonly (string | number)[]): TextSpan | undefined {
  for (let len = path.length; len >= 0; len--) {
    const found = find(text, skipWs(text, 0), path.slice(0, len));
    if (found) return spanAt(text, found.from, found.to);
  }
  return undefined;
}

function skipWs(t: string, i: number): number {
  while (i < t.length && /\s/.test(t[i] as string)) i++;
  return i;
}

/** Index just past the string that starts at `i` (which must be a quote). */
function endOfString(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length && t[j] !== '"') j += t[j] === "\\" ? 2 : 1;
  return j + 1;
}

/** Index just past the value that starts at `i`. */
function endOfValue(t: string, i: number): number {
  const c = t[i];
  if (c === '"') return endOfString(t, i);
  if (c === "{" || c === "[") {
    let depth = 0;
    let j = i;
    while (j < t.length) {
      const d = t[j];
      if (d === '"') {
        j = endOfString(t, j);
        continue;
      }
      if (d === "{" || d === "[") depth++;
      else if (d === "}" || d === "]") {
        depth--;
        if (depth === 0) return j + 1;
      }
      j++;
    }
    return t.length;
  }
  let j = i;
  while (j < t.length && !/[,}\]\s]/.test(t[j] as string)) j++;
  return j;
}

function find(t: string, i: number, path: readonly (string | number)[]): { from: number; to: number } | undefined {
  if (path.length === 0) return { from: i, to: Math.min(endOfValue(t, i), i + 40) };
  const [head, ...rest] = path as [string | number, ...(string | number)[]];
  const c = t[i];

  if (c === "{" && typeof head === "string") {
    let j = skipWs(t, i + 1);
    while (j < t.length && t[j] === '"') {
      const keyStart = j;
      const keyEnd = endOfString(t, j);
      let key: string;
      try {
        key = JSON.parse(t.slice(keyStart, keyEnd)) as string;
      } catch {
        return undefined;
      }
      j = skipWs(t, keyEnd);
      if (t[j] !== ":") return undefined;
      j = skipWs(t, j + 1);
      if (key === head) {
        if (rest.length === 0) return { from: keyStart, to: keyEnd };
        return find(t, j, rest);
      }
      j = skipWs(t, endOfValue(t, j));
      if (t[j] === ",") j = skipWs(t, j + 1);
      else break;
    }
    return undefined;
  }

  if (c === "[" && typeof head === "number") {
    let j = skipWs(t, i + 1);
    for (let n = 0; j < t.length && t[j] !== "]"; n++) {
      if (n === head) return find(t, j, rest);
      j = skipWs(t, endOfValue(t, j));
      if (t[j] === ",") j = skipWs(t, j + 1);
      else break;
    }
  }
  return undefined;
}
