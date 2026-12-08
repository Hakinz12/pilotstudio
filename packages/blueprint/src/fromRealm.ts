import { getApplication } from "./graph.js";
import { randomId, type IdGenerator } from "./ids.js";
import { createBlueprint } from "./ops.js";
import { applyBlueprintPatch, type PatchOp } from "./patch.js";
import type { Blueprint, EdgeType, NodeType } from "./schema.js";

/** What the generator needs to know about one exported realm function. Types are already simplified (`address`, `string`, `int`, ...). */
export interface RealmFunctionInfo {
  name: string;
  params: { name: string; type: string }[];
  results: string[];
  /** Changes state (takes `cur realm`): becomes a form and a transaction. */
  crossing: boolean;
}

export interface RealmImportReport {
  /** Functions turned into a form and a transaction. */
  actions: string[];
  /** Functions whose result is shown on the home page. */
  reads: string[];
  /** Whether the realm's Render output is shown on the home page. */
  render: boolean;
  /** Functions left out, each with the reason. */
  skipped: { name: string; reason: string }[];
}

export interface RealmImportOptions {
  realmPath: string;
  functions: RealmFunctionInfo[];
  name?: string;
  ids?: IdGenerator;
  /**
   * Names of the functions that accept payment. When given, only those get a "Send GNOT" amount; when
   * omitted (an unknown realm) every action gets an optional one, because payment can't be detected.
   */
  payable?: readonly string[];
}

const SUPPORTED = new Set(["string", "int", "int64", "bool", "address"]);
const RESERVED = new Set(["__proto__", "constructor", "prototype"]);
const MAX_ACTIONS = 12;
const MAX_READS = 8;

const humanize = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim().slice(0, 70) || name;
const sentence = (name: string): string => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim().toLowerCase();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 80) || name;
};
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();

function skipReason(fn: RealmFunctionInfo): string | undefined {
  for (const p of fn.params) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.name) || RESERVED.has(p.name)) return `parameter "${p.name}" has a name the studio cannot use`;
    if (!SUPPORTED.has(p.type)) return `parameter "${p.name}" has type ${p.type}, which forms do not support yet`;
  }
  if (new Set(fn.params.map((p) => p.name)).size !== fn.params.length) return "it has duplicate parameter names";
  if (fn.params.length > 10) return "it has more than 10 parameters";
  return undefined;
}

function fieldKind(type: string): "text" | "number" | "checkbox" {
  return type === "int" || type === "int64" ? "number" : type === "bool" ? "checkbox" : "text";
}

/**
 * Builds a working starter app from the exported functions of a deployed realm: a home page that shows
 * `Render` and the realm's argument-free read functions, and one page per state-changing function with a
 * form behind a wallet guard. The result is an ordinary blueprint that can then be refined on the canvas,
 * in the JSON editor or through the assistant. It is built with a single patch and is guaranteed valid.
 */
export function blueprintFromRealm(options: RealmImportOptions): { blueprint: Blueprint; report: RealmImportReport } {
  const { realmPath } = options;
  const ids = options.ids ?? randomId;
  const realmName = realmPath.split("/").pop() ?? "Realm";
  const appName = (options.name ?? `${realmName.charAt(0).toUpperCase()}${realmName.slice(1)} app`).slice(0, 80);
  const base = createBlueprint({ name: appName, ids });
  const appId = getApplication(base).id;

  const report: RealmImportReport = { actions: [], reads: [], render: false, skipped: [] };
  const exported = options.functions.filter((f) => /^[A-Z][A-Za-z0-9_]*$/.test(f.name));

  const renderFn = exported.find((f) => f.name === "Render" && !f.crossing);
  const actions: RealmFunctionInfo[] = [];
  const reads: RealmFunctionInfo[] = [];
  for (const fn of exported) {
    if (fn === renderFn) continue;
    const reason = skipReason(fn);
    if (reason) {
      report.skipped.push({ name: fn.name, reason });
    } else if (fn.crossing) {
      if (actions.length < MAX_ACTIONS) actions.push(fn);
      else report.skipped.push({ name: fn.name, reason: `only the first ${MAX_ACTIONS} actions are imported` });
    } else if (fn.params.length > 0) {
      report.skipped.push({ name: fn.name, reason: "reads that take arguments need a route parameter; add them on the canvas" });
    } else if (!SUPPORTED.has(fn.results[0] ?? "") || fn.results.length !== 1) {
      report.skipped.push({ name: fn.name, reason: "its result is not a single string, number or boolean" });
    } else if (reads.length < MAX_READS) {
      reads.push(fn);
    } else {
      report.skipped.push({ name: fn.name, reason: `only the first ${MAX_READS} reads are shown` });
    }
  }

  const ops: PatchOp[] = [];
  const node = (ref: string, type: NodeType, name: string, props: Record<string, unknown>, x: number, y: number) =>
    ops.push({ op: "createNode", ref, type, name: name.slice(0, 80), props, position: { x, y } });
  const edge = (type: EdgeType, source: string, target: string, order?: number) =>
    ops.push({ op: "createEdge", type, source, target, ...(order === undefined ? {} : { props: { order } }) });

  node("$wallet", "wallet", "Adena wallet", { provider: "adena" }, 0, 420);
  node("$nav", "navigation", "Main menu", { label: "Menu" }, 0, 0);
  node("$home", "page", "Overview", { route: "/", title: "Overview" }, 320, 0);
  ops.push({ op: "moveNode", id: appId, position: { x: 0, y: 220 } });
  ops.push({ op: "updateNode", id: appId, props: { title: appName, homePageId: "$home" } });
  edge("renders", appId, "$nav", 0);
  edge("renders", appId, "$wallet", 1);
  edge("navigatesTo", "$nav", "$home", 0);

  // Home: Render output, then each readable value.
  let order = 0;
  let y = 0;
  if (renderFn) {
    report.render = true;
    node("$render", "dataDisplay", "Realm page", { format: "markdown", title: "Render output" }, 640, y);
    node("$qRender", "realmQuery", "Render", { realmPath, functionName: "Render", params: [], resultKind: "render" }, 960, y);
    edge("renders", "$home", "$render", order++);
    edge("readsFrom", "$render", "$qRender");
    y += 140;
  }
  reads.forEach((fn, i) => {
    report.reads.push(fn.name);
    const json = fn.results[0] === "string" && /JSON$/.test(fn.name);
    node(`$read${i}`, "dataDisplay", humanize(fn.name), { format: "text", title: humanize(fn.name) }, 640, y);
    node(`$qRead${i}`, "realmQuery", fn.name, { realmPath, functionName: fn.name, params: [], resultKind: json ? "json" : "string" }, 960, y);
    edge("renders", "$home", `$read${i}`, order++);
    edge("readsFrom", `$read${i}`, `$qRead${i}`);
    y += 140;
  });
  if (!renderFn && reads.length === 0) {
    node("$empty", "component", "Note", { kind: "text", label: "This realm exposes no argument-free read functions. Add queries on the canvas." }, 640, y);
    edge("renders", "$home", "$empty", 0);
    y += 140;
  }

  // One page per state-changing function.
  const routes = new Set<string>(["/"]);
  actions.forEach((fn, i) => {
    report.actions.push(fn.name);
    let route = `/${kebab(fn.name) || `action-${i + 1}`}`;
    for (let n = 2; routes.has(route); n++) route = `/${kebab(fn.name) || "action"}-${n}`;
    routes.add(route);

    const py = y + i * 300;
    const title = humanize(fn.name);
    const withSend = !fn.params.some((p) => p.name === "amount") && (options.payable === undefined || options.payable.includes(fn.name));
    node(`$p${i}`, "page", title, { route, title }, 320, py);
    node(`$g${i}`, "walletGuard", `Connect to ${title.toLowerCase()}`.slice(0, 80), { message: `Connect your wallet to ${title.toLowerCase()}.`.slice(0, 200) }, 640, py);
    node(
      `$f${i}`,
      "form",
      title,
      {
        submitLabel: title,
        fields: [
          ...fn.params.map((p) => ({ name: p.name, label: sentence(p.name), kind: fieldKind(p.type), required: p.type !== "bool" })),
          ...(withSend ? [{ name: "amount", label: "Send GNOT with this call (leave empty unless this action takes payment)", kind: "gnot", required: false }] : []),
        ],
      },
      960,
      py,
    );
    node(
      `$a${i}`,
      "realmAction",
      fn.name,
      { realmPath, functionName: fn.name, params: fn.params.map((p) => ({ name: p.name, type: p.type })), ...(withSend ? { sendFromField: "amount" } : {}) },
      1280,
      py,
    );
    edge("navigatesTo", "$nav", `$p${i}`, i + 1);
    edge("renders", `$p${i}`, `$g${i}`);
    edge("requiresWallet", `$g${i}`, "$wallet");
    edge("renders", `$g${i}`, `$f${i}`);
    edge("submitsTo", `$f${i}`, `$a${i}`);
    edge("requiresWallet", `$a${i}`, "$wallet");
    edge("onSuccess", `$f${i}`, "$home");
  });

  const result = applyBlueprintPatch(base, { ops }, { ids, requireValid: true, maxOps: 1000 });
  if (!result.ok) throw result.error;
  return { blueprint: result.blueprint, report };
}
