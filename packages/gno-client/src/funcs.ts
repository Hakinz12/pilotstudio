import { GnoDecodeError } from "./values.js";

/** One exported function of a deployed realm, as reported by the node's `vm/qfuncs` query. */
export interface RealmFunction {
  name: string;
  /** Parameters without the leading realm argument of crossing functions. `type` is simplified (see simplifyType). */
  params: { name: string; type: string }[];
  /** Simplified result types. */
  results: string[];
  /** True for functions that take `cur realm` first: they change state and need a transaction. */
  crossing: boolean;
}

/** `.uverse.address` becomes `address`; every other type is kept as the node reports it. */
export function simplifyType(type: string): string {
  return type === ".uverse.address" || type === "address" ? "address" : type;
}

/** The realm argument that crossing functions declare first looks like `interface {.seal func(); ...}`. */
function isRealmArgument(param: { Name?: unknown; Type?: unknown }): boolean {
  return param.Name === "cur" && typeof param.Type === "string" && param.Type.startsWith("interface {") && param.Type.includes("PkgPath");
}

interface WireFunc {
  FuncName?: unknown;
  Params?: { Name?: unknown; Type?: unknown }[] | null;
  Results?: { Type?: unknown }[] | null;
}

/** Reads the JSON text returned by `vm/qfuncs`. */
export function parseQfuncs(text: string): RealmFunction[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new GnoDecodeError("The node returned a function list that is not JSON.");
  }
  if (!Array.isArray(json)) throw new GnoDecodeError("The node returned an unexpected function list.");
  const out: RealmFunction[] = [];
  for (const raw of json as WireFunc[]) {
    if (typeof raw?.FuncName !== "string") continue;
    const params = raw.Params ?? [];
    const crossing = params.length > 0 && isRealmArgument(params[0] as { Name?: unknown; Type?: unknown });
    out.push({
      name: raw.FuncName,
      crossing,
      params: (crossing ? params.slice(1) : params).map((p) => ({
        name: typeof p.Name === "string" ? p.Name : "",
        type: simplifyType(typeof p.Type === "string" ? p.Type : "unknown"),
      })),
      results: (raw.Results ?? []).map((r) => simplifyType(typeof r.Type === "string" ? r.Type : "unknown")),
    });
  }
  return out;
}
