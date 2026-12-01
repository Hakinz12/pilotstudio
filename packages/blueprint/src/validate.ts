import { formatZodIssues } from "./errors.js";
import {
  getApplication,
  incoming,
  nodesOfType,
  outgoing,
  reachableVia,
  routeParams,
  sortedEdges,
  sortedNodes,
} from "./graph.js";
import { NODE_REGISTRY } from "./registry.js";
import { explainConnection } from "./rules.js";
import { blueprintSchema, type Blueprint, type BlueprintNode, type EdgeType } from "./schema.js";

export interface ValidationIssue {
  severity: "error" | "warning";
  /** Stable machine-readable code, e.g. FORM_PARAM_MISSING. */
  code: string;
  /** Written for a developer, not for a stack trace. */
  message: string;
  nodeId?: string;
  edgeId?: string;
  /** Distinguishes several issues of the same code on one node (a parameter or field name, a route). */
  ref?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

/** Identity of an issue that survives renames, used to tell new problems from existing ones. */
export function issueKey(issue: ValidationIssue): string {
  return [issue.code, issue.nodeId ?? "", issue.edgeId ?? "", issue.ref ?? ""].join("|");
}

const FLOW_EDGES: readonly EdgeType[] = [
  "renders",
  "navigatesTo",
  "onSuccess",
  "onError",
  "conditionalTrue",
  "conditionalFalse",
  "submitsTo",
  "invokes",
];

const INT_PARAMS = new Set(["int", "int64"]);

function describe(node: BlueprintNode): string {
  return `${NODE_REGISTRY[node.type].label} "${node.name}"`;
}

/**
 * Whole-graph validation. Accepts unknown input so it can check a file read from disk or a patch result.
 * Errors make the blueprint unsafe to generate from; warnings are advice.
 */
export function validateBlueprint(input: unknown): ValidationResult {
  const parsed = blueprintSchema.safeParse(input);
  if (!parsed.success) {
    return finish(
      formatZodIssues(parsed.error).map((line) => ({
        severity: "error" as const,
        code: "SCHEMA_INVALID",
        message: line,
        ref: line,
      })),
    );
  }
  const bp = parsed.data;
  const issues: ValidationIssue[] = [];
  const add = (
    severity: ValidationIssue["severity"],
    code: string,
    message: string,
    where: { nodeId?: string; edgeId?: string; ref?: string } = {},
  ) => {
    issues.push({ severity, code, message, ...where });
  };

  // ---- identity and structure ----
  for (const [key, node] of Object.entries(bp.nodes)) {
    if (node.id !== key) add("error", "KEY_MISMATCH", `Node stored under "${key}" says its id is "${node.id}".`, { nodeId: key });
  }
  for (const [key, edge] of Object.entries(bp.edges)) {
    if (edge.id !== key) add("error", "KEY_MISMATCH", `Edge stored under "${key}" says its id is "${edge.id}".`, { edgeId: key });
  }
  for (const key of Object.keys(bp.layout)) {
    if (!bp.nodes[key]) add("warning", "ORPHAN_LAYOUT", `A canvas position exists for "${key}", which is not a node.`, { ref: key });
  }

  const apps = nodesOfType(bp, "application");
  if (apps.length === 0) add("error", "NO_APPLICATION", "The blueprint has no application node.");
  if (apps.length > 1) add("error", "MULTIPLE_APPLICATIONS", "The blueprint has more than one application node.");

  // ---- edges: keep a clean copy containing only edges that are structurally sound ----
  const seenEdges = new Set<string>();
  const cleanEdges: Blueprint["edges"] = {};
  for (const edge of sortedEdges(bp)) {
    const source = bp.nodes[edge.source];
    const target = bp.nodes[edge.target];
    if (!source || !target) {
      add("error", "DANGLING_EDGE", `Edge ${edge.id} points at a node that does not exist.`, { edgeId: edge.id });
      continue;
    }
    if (edge.source === edge.target) {
      add("error", "SELF_LOOP", `${describe(source)} is connected to itself.`, { edgeId: edge.id });
      continue;
    }
    const reason = explainConnection(edge.type, source.type, target.type);
    if (reason) {
      add("error", "INVALID_CONNECTION", reason, { edgeId: edge.id });
      continue;
    }
    const key = `${edge.type}|${edge.source}|${edge.target}`;
    if (seenEdges.has(key)) {
      add("error", "DUPLICATE_EDGE", `${describe(source)} has the same connection to ${describe(target)} more than once.`, { edgeId: edge.id });
      continue;
    }
    seenEdges.add(key);
    cleanEdges[edge.id] = edge;
  }
  const clean: Blueprint = { ...bp, edges: cleanEdges };

  detectRenderCycles(clean, add);

  // ---- pages and routes ----
  const pages = nodesOfType(clean, "page");
  const routes = new Map<string, string>();
  for (const page of pages) {
    const normalised = page.props.route.replace(/:[A-Za-z0-9]+/g, ":");
    const first = routes.get(normalised);
    if (first) {
      add("error", "DUPLICATE_ROUTE", `${describe(page)} and "${clean.nodes[first]?.name ?? first}" use the same route (${page.props.route}).`, {
        nodeId: page.id,
        ref: page.props.route,
      });
    } else routes.set(normalised, page.id);
  }

  let homePageId: string | undefined;
  if (apps.length === 1) {
    const app = getApplication(clean);
    const declared = app.props.homePageId;
    if (declared !== undefined) {
      const target = clean.nodes[declared];
      if (target?.type === "page") homePageId = declared;
      else add("error", "INVALID_HOME_PAGE", `The home page must be an existing page, but "${declared}" is not.`, { nodeId: app.id });
    } else if (pages.length > 0) {
      add("warning", "NO_HOME_PAGE", "No home page is set. The generator will use the page with route / if there is one.", { nodeId: app.id });
      homePageId = pages.find((p) => p.props.route === "/")?.id ?? pages[0]?.id;
    }
  }

  if (pages.length > 0 && homePageId !== undefined) {
    const seeds = [homePageId, ...apps.map((a) => a.id)];
    const visited = reachableVia(clean, seeds, FLOW_EDGES);
    for (const page of pages) {
      if (page.id !== homePageId && !visited.has(page.id)) {
        add("warning", "UNREACHABLE_PAGE", `${describe(page)} cannot be reached from the home page by any navigation, success or error path.`, { nodeId: page.id });
      }
    }
  }

  // ---- state ----
  const stateKeys = new Map<string, string>();
  for (const state of nodesOfType(clean, "state")) {
    if (stateKeys.has(state.props.key)) {
      add("error", "DUPLICATE_STATE_KEY", `${describe(state)} reuses the state key "${state.props.key}".`, { nodeId: state.id, ref: state.props.key });
    } else stateKeys.set(state.props.key, state.id);
  }

  // ---- realm calls ----
  for (const query of nodesOfType(clean, "realmQuery")) {
    checkDuplicateParams(query.props.params, query, add);
    if (query.props.resultKind === "render" && query.props.functionName !== "Render") {
      add("error", "RENDER_QUERY_FUNCTION", `${describe(query)} has result type "render" but calls ${query.props.functionName}. Render queries must call Render.`, { nodeId: query.id });
    }
  }
  for (const action of nodesOfType(clean, "realmAction")) {
    checkDuplicateParams(action.props.params, action, add);
  }

  // ---- forms ----
  for (const form of nodesOfType(clean, "form")) {
    const names = new Set<string>();
    for (const f of form.props.fields) {
      if (names.has(f.name)) add("error", "DUPLICATE_FIELD", `${describe(form)} has two fields named "${f.name}".`, { nodeId: form.id, ref: f.name });
      names.add(f.name);
    }
    const submits = outgoing(clean, form.id, ["submitsTo"]);
    if (submits.length === 0) {
      add("warning", "FORM_NO_SUBMIT", `${describe(form)} does not submit anywhere. Connect it to a Realm Action.`, { nodeId: form.id });
      continue;
    }
    if (submits.length > 1) {
      add("error", "MULTIPLE_SUBMIT_TARGETS", `${describe(form)} submits to more than one Realm Action.`, { nodeId: form.id });
      continue;
    }
    const action = clean.nodes[submits[0]?.target ?? ""];
    if (action?.type !== "realmAction") continue;

    const sendField = action.props.sendFromField;
    if (sendField !== undefined) {
      const f = form.props.fields.find((x) => x.name === sendField);
      if (!f || f.kind !== "gnot") {
        add("error", "SEND_FIELD_INVALID", `${describe(action)} sends funds from field "${sendField}", but ${describe(form)} has no GNOT field with that name.`, { nodeId: form.id, ref: sendField });
      }
    }
    const usable = form.props.fields.filter((f) => f.name !== sendField);
    for (const p of action.props.params) {
      const f = usable.find((x) => x.name === p.name);
      if (!f) {
        add("error", "FORM_PARAM_MISSING", `${describe(action)} needs "${p.name}" (${p.type}), but ${describe(form)} has no field with that name.`, { nodeId: form.id, ref: p.name });
        continue;
      }
      if (!fieldFits(f.kind, p.type)) {
        add("warning", "FIELD_TYPE_MISMATCH", `Field "${f.name}" (${f.kind}) feeds a ${p.type} parameter in ${describe(action)}.`, { nodeId: form.id, ref: p.name });
      }
    }
    for (const f of usable) {
      if (!action.props.params.some((p) => p.name === f.name)) {
        add("warning", "FORM_EXTRA_FIELD", `Field "${f.name}" in ${describe(form)} is not used by ${describe(action)}.`, { nodeId: form.id, ref: f.name });
      }
    }
  }

  // ---- conditions and displays ----
  for (const cond of nodesOfType(clean, "condition")) {
    if (cond.props.op !== "truthy" && cond.props.right === undefined) {
      add("error", "CONDITION_MISSING_OPERAND", `${describe(cond)} compares with "${cond.props.op}" but has no value to compare against.`, { nodeId: cond.id });
    }
    if (outgoing(clean, cond.id, ["conditionalTrue", "conditionalFalse"]).length === 0) {
      add("warning", "CONDITION_NO_BRANCH", `${describe(cond)} has no "if true" or "if false" connection, so it does nothing.`, { nodeId: cond.id });
    }
  }
  for (const display of nodesOfType(clean, "dataDisplay")) {
    if (outgoing(clean, display.id, ["readsFrom"]).length === 0) {
      add("warning", "DISPLAY_NO_SOURCE", `${describe(display)} does not read from a Realm Query or State.`, { nodeId: display.id });
    }
  }

  // ---- parameter binding for calls made without a form ----
  const keysOf = (id: string): string[] =>
    outgoing(clean, id, ["readsFrom", "dependsOn"]).flatMap((e) => {
      const t = clean.nodes[e.target];
      return t?.type === "state" ? [t.props.key] : [];
    });
  const pageParamsFor = (id: string): string[] =>
    pages.flatMap((p) => (p.id === id || reachableVia(clean, p.id, ["renders"]).has(id) ? routeParams(p.props.route) : []));
  const boundFor = (id: string): Set<string> => new Set([...pageParamsFor(id), ...keysOf(id)]);

  for (const action of nodesOfType(clean, "realmAction")) {
    const callers = incoming(clean, action.id, ["invokes"]);
    for (const p of action.props.params) {
      for (const call of callers) {
        const bound = boundFor(call.source);
        if (!bound.has(p.name)) {
          add("warning", "ACTION_PARAM_UNBOUND", `${describe(action)} needs "${p.name}", but nothing provides it where ${describe(clean.nodes[call.source] as BlueprintNode)} calls it. Add a route parameter or a State with that key.`, { nodeId: action.id, edgeId: call.id, ref: p.name });
        }
      }
    }
  }
  for (const query of nodesOfType(clean, "realmQuery")) {
    if (query.props.functionName === "Render") continue;
    const readers = incoming(clean, query.id, ["readsFrom", "invokes"]);
    const own = new Set(keysOf(query.id));
    for (const p of query.props.params) {
      for (const read of readers) {
        if (!own.has(p.name) && !boundFor(read.source).has(p.name)) {
          add("warning", "QUERY_PARAM_UNBOUND", `${describe(query)} needs "${p.name}", but nothing provides it where ${describe(clean.nodes[read.source] as BlueprintNode)} uses it.`, { nodeId: query.id, edgeId: read.id, ref: p.name });
        }
      }
    }
  }

  // ---- wallet ----
  const wallets = nodesOfType(clean, "wallet");
  const actions = nodesOfType(clean, "realmAction");
  const guards = nodesOfType(clean, "walletGuard");
  if ((actions.length > 0 || guards.length > 0) && wallets.length === 0) {
    add("warning", "NO_WALLET_NODE", "The app sends transactions or guards on a wallet, but has no Wallet node for users to connect with.");
  }
  const protectedNodes = new Set<string>();
  for (const node of sortedNodes(clean)) {
    const guardsItself = node.type === "walletGuard" || outgoing(clean, node.id, ["requiresWallet"]).length > 0;
    if (guardsItself) {
      protectedNodes.add(node.id);
      for (const id of reachableVia(clean, node.id, ["renders"])) protectedNodes.add(id);
    }
  }
  for (const action of actions) {
    const callers = incoming(clean, action.id, ["invokes", "submitsTo"]).map((e) => e.source);
    if (!protectedNodes.has(action.id) && !callers.some((id) => protectedNodes.has(id))) {
      add("warning", "ACTION_WITHOUT_WALLET", `${describe(action)} can be reached without a connected wallet. Put it behind a Wallet Guard or connect it with "requires wallet".`, { nodeId: action.id });
    }
  }

  // ---- network ----
  if (bp.network.chainId === "gnoland-1") {
    add("warning", "MAINNET_NETWORK", "This blueprint targets Gno.land mainnet. PilotStudio's deploy flow only supports testnets.");
  }

  return finish(issues);
}

function finish(issues: ValidationIssue[]): ValidationResult {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { valid: errors.length === 0, errors, warnings };
}

type Add = (
  severity: ValidationIssue["severity"],
  code: string,
  message: string,
  where?: { nodeId?: string; edgeId?: string; ref?: string },
) => void;

function checkDuplicateParams(params: { name: string }[], node: BlueprintNode, add: Add): void {
  const seen = new Set<string>();
  for (const p of params) {
    if (seen.has(p.name)) add("error", "DUPLICATE_PARAM", `${describe(node)} has two parameters named "${p.name}".`, { nodeId: node.id, ref: p.name });
    seen.add(p.name);
  }
}

function fieldFits(kind: string, param: string): boolean {
  if (kind === "hidden") return true;
  if (INT_PARAMS.has(param)) return kind === "number" || kind === "gnot";
  if (param === "bool") return kind === "checkbox";
  return kind === "text" || kind === "textarea";
}

function detectRenderCycles(bp: Blueprint, add: Add): void {
  const adjacency = new Map<string, string[]>();
  for (const e of sortedEdges(bp)) {
    if (e.type !== "renders") continue;
    const list = adjacency.get(e.source);
    if (list) list.push(e.target);
    else adjacency.set(e.source, [e.target]);
  }
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (id: string): void => {
    state.set(id, 1);
    stack.push(id);
    for (const next of adjacency.get(id) ?? []) {
      const s = state.get(next);
      if (s === undefined) visit(next);
      else if (s === 1) {
        const loop = [...stack.slice(stack.indexOf(next)), next].map((n) => bp.nodes[n]?.name ?? n);
        add("error", "RENDER_CYCLE", `Components render each other in a loop: ${loop.join(" → ")}.`, { nodeId: next });
      }
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const id of [...adjacency.keys()].sort()) if (!state.has(id)) visit(id);
}
