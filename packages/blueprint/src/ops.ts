import { BlueprintError, formatZodIssues, type BlueprintErrorCode } from "./errors.js";
import { wouldCreateRenderCycle } from "./graph.js";
import { freshId, randomId, type IdGenerator } from "./ids.js";
import { NODE_REGISTRY } from "./registry.js";
import { explainConnection } from "./rules.js";
import {
  ONYX_NETWORK,
  SCHEMA_VERSION,
  blueprintSchema,
  edgeSchema,
  nodeSchema,
  positionSchema,
  type Blueprint,
  type BlueprintEdge,
  type BlueprintNode,
  type EdgeProps,
  type EdgeType,
  type NetworkConfig,
  type NodeType,
  type Position,
} from "./schema.js";

/*
 * Every operation here is pure: it takes a blueprint and returns a new one, never mutating the input.
 * Nothing reads the clock or a random source directly; ids come from an injectable generator.
 */

export interface CreateBlueprintInput {
  name: string;
  id?: string;
  network?: NetworkConfig;
  ids?: IdGenerator;
}

/** A new blueprint containing just the application node. */
export function createBlueprint(input: CreateBlueprintInput): Blueprint {
  const ids = input.ids ?? randomId;
  const empty: Blueprint = {
    schemaVersion: SCHEMA_VERSION,
    id: input.id ?? ids("bp"),
    name: input.name,
    network: input.network ?? { ...ONYX_NETWORK },
    nodes: {},
    edges: {},
    layout: {},
  };
  const checked = blueprintSchema.safeParse(empty);
  if (!checked.success) {
    throw new BlueprintError("SCHEMA_INVALID", `Invalid blueprint: ${formatZodIssues(checked.error).join("; ")}`);
  }
  const title = input.name.slice(0, 80);
  return createNode(checked.data, { type: "application", name: title, props: { title } }, ids).blueprint;
}

// ---- nodes ------------------------------------------------------------------

export interface CreateNodeInput {
  type: NodeType;
  name?: string;
  props?: Record<string, unknown>;
  position?: Position;
  /** Supply to import or restore a node under a known id. Normally generated. */
  id?: string;
}

export function createNode(
  bp: Blueprint,
  input: CreateNodeInput,
  ids: IdGenerator = randomId,
): { blueprint: Blueprint; node: BlueprintNode } {
  const entry = NODE_REGISTRY[input.type];
  if (!entry) throw new BlueprintError("INVALID_NODE", `Unknown node type "${String(input.type)}".`);

  if (entry.singleton && Object.values(bp.nodes).some((n) => n.type === input.type)) {
    throw new BlueprintError("SINGLETON_EXISTS", `A blueprint can only have one ${entry.label} node.`);
  }
  if (input.id !== undefined && bp.nodes[input.id] !== undefined) {
    throw new BlueprintError("DUPLICATE_ID", `A node with id "${input.id}" already exists.`);
  }
  const id = input.id ?? freshId(entry.idPrefix, ids, (candidate) => candidate in bp.nodes || candidate in bp.edges);

  const defaults = entry.defaults();
  // A second page or state node should not start out colliding with the first.
  if (input.type === "page" && input.props?.["route"] === undefined) {
    defaults["route"] = uniqueValue(String(defaults["route"]), "-", (r) => taken(bp, "page", "route", r));
  }
  if (input.type === "state" && input.props?.["key"] === undefined) {
    defaults["key"] = uniqueValue(String(defaults["key"]), "", (k) => taken(bp, "state", "key", k));
  }

  const parsed = nodeSchema.safeParse({
    id,
    type: input.type,
    name: input.name ?? entry.label,
    props: { ...defaults, ...stripUndefined(input.props) },
  });
  if (!parsed.success) {
    throw new BlueprintError("INVALID_NODE", `Invalid ${entry.label}: ${formatZodIssues(parsed.error).join("; ")}`, {
      issues: formatZodIssues(parsed.error),
    });
  }
  const node = parsed.data;
  if (node.type === "application") assertHomePage(bp, node.props.homePageId);

  const layout = input.position ? { ...bp.layout, [id]: parsePosition(input.position) } : bp.layout;
  return { blueprint: { ...bp, nodes: { ...bp.nodes, [id]: node }, layout }, node };
}

export interface UpdateNodeInput {
  name?: string;
  /** Merged into the existing props. A key set to `undefined` is removed. */
  props?: Record<string, unknown>;
}

export function updateNode(bp: Blueprint, id: string, patch: UpdateNodeInput): Blueprint {
  const node = requireNode(bp, id);
  const merged = mergeProps(node.props, patch.props);
  const parsed = nodeSchema.safeParse({ id, type: node.type, name: patch.name ?? node.name, props: merged });
  if (!parsed.success) {
    throw new BlueprintError(
      "INVALID_NODE",
      `Invalid ${NODE_REGISTRY[node.type].label} "${node.name}": ${formatZodIssues(parsed.error).join("; ")}`,
      { nodeId: id, issues: formatZodIssues(parsed.error) },
    );
  }
  const updated = parsed.data;
  if (updated.type === "application") assertHomePage(bp, updated.props.homePageId);
  return { ...bp, nodes: { ...bp.nodes, [id]: updated } };
}

/** Removes the node, every edge touching it and its canvas position. Clears the home page if it was this node. */
export function deleteNode(bp: Blueprint, id: string): Blueprint {
  const node = requireNode(bp, id);
  if (node.type === "application") {
    throw new BlueprintError("CANNOT_DELETE_APPLICATION", "The application node cannot be deleted.");
  }
  const nodes: Record<string, BlueprintNode> = { ...bp.nodes };
  delete nodes[id];
  const edges: Record<string, BlueprintEdge> = {};
  for (const [edgeId, edge] of Object.entries(bp.edges)) {
    if (edge.source !== id && edge.target !== id) edges[edgeId] = edge;
  }
  const layout = { ...bp.layout };
  delete layout[id];

  for (const [nodeId, candidate] of Object.entries(nodes)) {
    if (candidate.type === "application" && candidate.props.homePageId === id) {
      nodes[nodeId] = { ...candidate, props: { title: candidate.props.title } };
    }
  }
  return { ...bp, nodes, edges, layout };
}

/** Canvas-only change. The semantic hash does not move. */
export function moveNode(bp: Blueprint, id: string, position: Position): Blueprint {
  requireNode(bp, id);
  return { ...bp, layout: { ...bp.layout, [id]: parsePosition(position) } };
}

// ---- edges ------------------------------------------------------------------

export type ConnectionCheck = { ok: true } | { ok: false; code: BlueprintErrorCode; message: string };

/** Everything createEdge verifies, without creating anything. The canvas calls this while a connection is being dragged. */
export function checkConnection(bp: Blueprint, type: EdgeType, sourceId: string, targetId: string): ConnectionCheck {
  const source = bp.nodes[sourceId];
  const target = bp.nodes[targetId];
  if (!source) return { ok: false, code: "NODE_NOT_FOUND", message: `Source node "${sourceId}" does not exist.` };
  if (!target) return { ok: false, code: "NODE_NOT_FOUND", message: `Target node "${targetId}" does not exist.` };
  if (sourceId === targetId) {
    return { ok: false, code: "SELF_LOOP", message: `"${source.name}" cannot be connected to itself.` };
  }
  const reason = explainConnection(type, source.type, target.type);
  if (reason) return { ok: false, code: "INVALID_CONNECTION", message: reason };
  const duplicate = Object.values(bp.edges).some(
    (e) => e.type === type && e.source === sourceId && e.target === targetId,
  );
  if (duplicate) {
    return {
      ok: false,
      code: "DUPLICATE_EDGE",
      message: `"${source.name}" already has this connection to "${target.name}".`,
    };
  }
  if (type === "renders" && wouldCreateRenderCycle(bp, sourceId, targetId)) {
    return {
      ok: false,
      code: "RENDER_CYCLE",
      message: `"${source.name}" cannot render "${target.name}" because "${target.name}" already renders "${source.name}".`,
    };
  }
  return { ok: true };
}

export interface CreateEdgeInput {
  type: EdgeType;
  source: string;
  target: string;
  props?: EdgeProps;
  id?: string;
}

export function createEdge(
  bp: Blueprint,
  input: CreateEdgeInput,
  ids: IdGenerator = randomId,
): { blueprint: Blueprint; edge: BlueprintEdge } {
  const check = checkConnection(bp, input.type, input.source, input.target);
  if (!check.ok) throw new BlueprintError(check.code, check.message, { source: input.source, target: input.target });
  if (input.id !== undefined && bp.edges[input.id] !== undefined) {
    throw new BlueprintError("DUPLICATE_ID", `An edge with id "${input.id}" already exists.`);
  }
  const id = input.id ?? freshId("edge", ids, (candidate) => candidate in bp.nodes || candidate in bp.edges);
  const parsed = edgeSchema.safeParse({
    id,
    type: input.type,
    source: input.source,
    target: input.target,
    props: stripUndefined(input.props),
  });
  if (!parsed.success) {
    throw new BlueprintError("INVALID_EDGE", `Invalid edge: ${formatZodIssues(parsed.error).join("; ")}`, {
      issues: formatZodIssues(parsed.error),
    });
  }
  const edge = parsed.data;
  return { blueprint: { ...bp, edges: { ...bp.edges, [id]: edge } }, edge };
}

export function updateEdge(bp: Blueprint, id: string, patch: { props?: EdgeProps }): Blueprint {
  const edge = bp.edges[id];
  if (!edge) throw new BlueprintError("EDGE_NOT_FOUND", `Edge "${id}" does not exist.`);
  const parsed = edgeSchema.safeParse({ ...edge, props: mergeProps(edge.props, patch.props) });
  if (!parsed.success) {
    throw new BlueprintError("INVALID_EDGE", `Invalid edge: ${formatZodIssues(parsed.error).join("; ")}`, {
      edgeId: id,
      issues: formatZodIssues(parsed.error),
    });
  }
  return { ...bp, edges: { ...bp.edges, [id]: parsed.data } };
}

export function deleteEdge(bp: Blueprint, id: string): Blueprint {
  if (!bp.edges[id]) throw new BlueprintError("EDGE_NOT_FOUND", `Edge "${id}" does not exist.`);
  const edges = { ...bp.edges };
  delete edges[id];
  return { ...bp, edges };
}

/** Rename the blueprint itself (the project name, not the application node's title). */
export function renameBlueprint(bp: Blueprint, name: string): Blueprint {
  const checked = blueprintSchema.safeParse({ ...bp, name });
  if (!checked.success) {
    throw new BlueprintError("SCHEMA_INVALID", `Invalid name: ${formatZodIssues(checked.error).join("; ")}`);
  }
  return { ...bp, name };
}

// ---- helpers ----------------------------------------------------------------

function taken(bp: Blueprint, type: NodeType, prop: string, value: string): boolean {
  return Object.values(bp.nodes).some(
    (n) => n.type === type && (n.props as Record<string, unknown>)[prop] === value,
  );
}

/** `/new-page`, `/new-page-2`, `/new-page-3`, ... (or `value`, `value2`, ... with an empty separator). */
function uniqueValue(base: string, separator: string, isTaken: (candidate: string) => boolean): string {
  if (!isTaken(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}${separator}${n}`;
    if (!isTaken(candidate)) return candidate;
  }
}

function requireNode(bp: Blueprint, id: string): BlueprintNode {
  const node = bp.nodes[id];
  if (!node) throw new BlueprintError("NODE_NOT_FOUND", `Node "${id}" does not exist.`, { nodeId: id });
  return node;
}

function assertHomePage(bp: Blueprint, homePageId: string | undefined): void {
  if (homePageId === undefined) return;
  const page = bp.nodes[homePageId];
  if (!page || page.type !== "page") {
    throw new BlueprintError("UNKNOWN_REF", `homePageId "${homePageId}" must be the id of an existing page.`);
  }
}

function parsePosition(position: Position): Position {
  const parsed = positionSchema.safeParse(position);
  if (!parsed.success) throw new BlueprintError("INVALID_NODE", "Position must be {x, y} with finite numbers.");
  return parsed.data;
}

function stripUndefined<T extends object>(value: T | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value ?? {})) if (v !== undefined) out[k] = v;
  return out;
}

function mergeProps(current: object, patch: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(current as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
