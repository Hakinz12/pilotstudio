import { stableStringify } from "./hash.js";
import { NODE_REGISTRY, EDGE_LABELS } from "./registry.js";
import type { Blueprint, BlueprintEdge, BlueprintNode } from "./schema.js";

export interface NodeChange {
  id: string;
  before: BlueprintNode;
  after: BlueprintNode;
  /** Dotted paths that differ, e.g. `name` or `props.route`. */
  changedFields: string[];
}

export interface EdgeChange {
  id: string;
  before: BlueprintEdge;
  after: BlueprintEdge;
  changedFields: string[];
}

export interface BlueprintDiff {
  nodes: { added: BlueprintNode[]; removed: BlueprintNode[]; changed: NodeChange[] };
  edges: { added: BlueprintEdge[]; removed: BlueprintEdge[]; changed: EdgeChange[] };
  metadata: { nameChanged: boolean; networkChanged: boolean };
  /** Canvas positions that moved. Not part of `isEmpty`. */
  moved: string[];
  /** True when nothing that affects generated code changed. */
  isEmpty: boolean;
}

export function calculateBlueprintDiff(before: Blueprint, after: Blueprint): BlueprintDiff {
  const nodes = diffRecords(before.nodes, after.nodes, nodeFields);
  const edges = diffRecords(before.edges, after.edges, edgeFields);
  const metadata = {
    nameChanged: before.name !== after.name,
    networkChanged: stableStringify(before.network) !== stableStringify(after.network),
  };
  const moved = Object.keys(after.layout)
    .filter((id) => stableStringify(before.layout[id]) !== stableStringify(after.layout[id]))
    .sort();

  const isEmpty =
    nodes.added.length === 0 &&
    nodes.removed.length === 0 &&
    nodes.changed.length === 0 &&
    edges.added.length === 0 &&
    edges.removed.length === 0 &&
    edges.changed.length === 0 &&
    !metadata.nameChanged &&
    !metadata.networkChanged;

  return { nodes, edges, metadata, moved, isEmpty };
}

/** Plain-language lines for the "review changes" panel and for AI approval prompts. */
export function summarizeDiff(diff: BlueprintDiff, after: Blueprint, before: Blueprint): string[] {
  const lines: string[] = [];
  const label = (n: BlueprintNode) => `${NODE_REGISTRY[n.type].label} "${n.name}"`;
  const nodeName = (id: string) => after.nodes[id]?.name ?? before.nodes[id]?.name ?? id;

  if (diff.metadata.nameChanged) lines.push(`Rename project to "${after.name}"`);
  if (diff.metadata.networkChanged) lines.push(`Change network to ${after.network.chainId}`);
  for (const n of diff.nodes.added) lines.push(`Add ${label(n)}`);
  for (const c of diff.nodes.changed) lines.push(`Change ${label(c.after)}: ${c.changedFields.join(", ")}`);
  for (const n of diff.nodes.removed) lines.push(`Remove ${label(n)}`);
  for (const e of diff.edges.added) lines.push(`Connect "${nodeName(e.source)}" ${EDGE_LABELS[e.type]} "${nodeName(e.target)}"`);
  for (const c of diff.edges.changed) lines.push(`Change connection "${nodeName(c.after.source)}" → "${nodeName(c.after.target)}": ${c.changedFields.join(", ")}`);
  for (const e of diff.edges.removed) lines.push(`Disconnect "${nodeName(e.source)}" ${EDGE_LABELS[e.type]} "${nodeName(e.target)}"`);
  return lines;
}

function nodeFields(a: BlueprintNode, b: BlueprintNode): string[] {
  const out: string[] = [];
  if (a.name !== b.name) out.push("name");
  const ap = a.props as Record<string, unknown>;
  const bp = b.props as Record<string, unknown>;
  for (const key of [...new Set([...Object.keys(ap), ...Object.keys(bp)])].sort()) {
    if (stableStringify(ap[key]) !== stableStringify(bp[key])) out.push(`props.${key}`);
  }
  return out;
}

function edgeFields(a: BlueprintEdge, b: BlueprintEdge): string[] {
  const out: string[] = [];
  if (a.type !== b.type) out.push("type");
  if (a.source !== b.source) out.push("source");
  if (a.target !== b.target) out.push("target");
  if (stableStringify(a.props) !== stableStringify(b.props)) out.push("props");
  return out;
}

function diffRecords<T extends { id: string }>(
  before: Record<string, T>,
  after: Record<string, T>,
  fields: (a: T, b: T) => string[],
): { added: T[]; removed: T[]; changed: { id: string; before: T; after: T; changedFields: string[] }[] } {
  const added: T[] = [];
  const removed: T[] = [];
  const changed: { id: string; before: T; after: T; changedFields: string[] }[] = [];
  for (const id of Object.keys(after).sort()) {
    const a = after[id];
    const b = before[id];
    if (!a) continue;
    if (!b) added.push(a);
    else {
      const changedFields = fields(b, a);
      if (changedFields.length > 0) changed.push({ id, before: b, after: a, changedFields });
    }
  }
  for (const id of Object.keys(before).sort()) {
    const b = before[id];
    if (b && !after[id]) removed.push(b);
  }
  return { added, removed, changed };
}
