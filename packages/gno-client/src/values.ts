export type GnoValue = string | number | boolean | null;

export class GnoDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GnoDecodeError";
  }
}

const BOOL = "4";
const STRING = "16";
const FLOATS = new Set(["1048576", "2097152"]);

interface TypedValue {
  T?: { "@type"?: string; value?: string; Base?: { "@type"?: string; value?: string } };
  V?: { "@type"?: string; value?: string };
  N?: string;
}

/**
 * Decodes the response of `vm/qeval_json`: one entry per return value, primitives only.
 * Onyx wraps the list as `{"results":[...]}`; a bare array is accepted too.
 */
export function decodeTypedValues(json: unknown): GnoValue[] {
  const list = Array.isArray(json) ? json : (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(list)) throw new GnoDecodeError("Expected a list of return values.");
  return list.map(decodeOne);
}

function decodeOne(raw: unknown): GnoValue {
  if (raw === null || typeof raw !== "object") throw new GnoDecodeError("Unexpected value in response.");
  const tv = raw as TypedValue;
  if (!tv.T) return null;

  let type = tv.T;
  if (type["@type"] === "/gno.DeclaredType" && type.Base) type = type.Base;
  if (type["@type"] !== "/gno.PrimitiveType") {
    throw new GnoDecodeError(
      `The function returns a ${friendlyType(type["@type"])}. Only text, numbers and true/false can be read directly; have the realm return a JSON string instead.`,
    );
  }
  const kind = type.value ?? "";
  if (FLOATS.has(kind)) throw new GnoDecodeError("Floating-point results are not supported.");

  if (kind === STRING) {
    if (tv.V?.["@type"] === "/gno.StringValue") return tv.V.value ?? "";
    return "";
  }
  if (kind === BOOL) {
    return tv.N !== undefined && littleEndian(tv.N) !== 0n;
  }
  // Integers come either as a decimal StringValue or as a base64 little-endian N.
  if (tv.V?.["@type"] === "/gno.StringValue" && tv.V.value !== undefined) return toNumber(BigInt(tv.V.value));
  if (tv.N !== undefined) return toNumber(littleEndian(tv.N, isSigned(kind)));
  return 0;
}

function friendlyType(t: string | undefined): string {
  return (t ?? "value").replace("/gno.", "").replace(/Type$/, "").toLowerCase();
}

function isSigned(kind: string): boolean {
  // uint, uint8, uint16, uint32, uint64
  return !["2048", "4096", "8192", "32768", "65536"].includes(kind);
}

function littleEndian(base64: string, signed = false): bigint {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[i] as number);
  if (signed && bytes.length === 8 && value >= 2n ** 63n) value -= 2n ** 64n;
  return value;
}

/** Numbers beyond JavaScript's safe integer range are returned as decimal text so no precision is lost. */
function toNumber(value: bigint): number | string {
  return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString();
}

// ---- text output of `vm/qeval` (fallback) -----------------------------------

/** Parses lines such as `("hello" string)` or `(10 int)` as printed by `vm/qeval`. */
export function parseQevalText(text: string): GnoValue[] {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  if (lines.length === 0) return [];
  return lines.map((line) => {
    const match = /^\((.*)\s+(\S+)\)$/.exec(line);
    if (!match) throw new GnoDecodeError(`Could not read the result "${line.slice(0, 60)}".`);
    const value = match[1] as string;
    const type = match[2] as string;
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) return goUnquote(value);
    if (value.startsWith("`") && value.endsWith("`") && value.length >= 2) return value.slice(1, -1);
    if (value === "true" || value === "false") return value === "true";
    if (value === "nil") return null;
    if (/^-?\d+$/.test(value)) return toNumber(BigInt(value));
    throw new GnoDecodeError(`The function returns a ${type}, which cannot be read directly. Have the realm return a JSON string instead.`);
  });
}

/** Decodes a Go interpreted string literal, including \xNN byte escapes. */
export function goUnquote(literal: string): string {
  const body = literal.slice(1, -1);
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  const push = (s: string) => bytes.push(...encoder.encode(s));
  for (let i = 0; i < body.length; ) {
    const ch = body[i] as string;
    if (ch !== "\\") {
      const cp = body.codePointAt(i) as number;
      const s = String.fromCodePoint(cp);
      push(s);
      i += s.length;
      continue;
    }
    const next = body[i + 1];
    const simple: Record<string, string> = { a: "\u0007", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\", '"': '"', "'": "'" };
    if (next !== undefined && next in simple) {
      push(simple[next] as string);
      i += 2;
    } else if (next === "x") {
      bytes.push(parseInt(body.slice(i + 2, i + 4), 16));
      i += 4;
    } else if (next === "u") {
      push(String.fromCodePoint(parseInt(body.slice(i + 2, i + 6), 16)));
      i += 6;
    } else if (next === "U") {
      push(String.fromCodePoint(parseInt(body.slice(i + 2, i + 10), 16)));
      i += 10;
    } else if (next !== undefined && /[0-7]/.test(next)) {
      bytes.push(parseInt(body.slice(i + 1, i + 4), 8));
      i += 4;
    } else {
      throw new GnoDecodeError("Unsupported escape sequence in result.");
    }
  }
  return new TextDecoder().decode(Uint8Array.from(bytes));
}
