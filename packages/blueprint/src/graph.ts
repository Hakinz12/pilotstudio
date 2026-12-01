import type { Blueprint, BlueprintEdge, BlueprintNode, EdgeType, NodeType, NodeOfType } from "./schema.js";

export function sortedNodes(bp: Blueprint): BlueprintNode[] {
  return Object.keys(bp.nodes)
    .sort()
    .map((id) => bp.nodes[id])
    .filter((n): n is BlueprintNode => n !== undefined);
}

export function sortedEdges(bp: Blueprint): BlueprintEdge[] {
  return Object.keys(bp.edges)
    .sort()
    .map((id) => bp.edges[id])
    .filter((e): e is BlueprintEdge => e !== undefined);
}

export function nodesOfType<T extends NodeType>(bp: Blueprint, type: T): NodeOfType<T>[] {
  return sortedNodes(bp).filter((n): n is NodeOfType<T> => n.type === type);
}

/** The single application node. Throws when the blueprint has none (validateBlueprint reports that case instead). */
export function getApplication(bp: Blueprint): NodeOfType<"application"> {
  const app = nodesOfType(bp, "application")[0];
  if (!app) throw new Error("blueprint has no application node");
  return app;
}

export function outgoing(bp: Blueprint, nodeId: string, types?: readonly EdgeType[]): BlueprintEdge[] {
  return sortedEdges(bp).filter((e) => e.source === nodeId && (!types || types.includes(e.type)));
}

export function incoming(bp: Blueprint, nodeId: string, types?: readonly EdgeType[]): BlueprintEdge[] {
  return sortedEdges(bp).filter((e) => e.target === nodeId && (!types || types.includes(e.type)));
}

/** All nodes reachable from `start` following only edges of the given types (`start` itself only if it sits on a cycle). */
export function reachableVia(
  bp: Blueprint,
  start: string | readonly string[],
  types: readonly EdgeType[],
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const e of sortedEdges(bp)) {
    if (!types.includes(e.type)) continue;
    const list = adjacency.get(e.source);
    if (list) list.push(e.target);
    else adjacency.set(e.source, [e.target]);
  }
  const seen = new Set<string>();
  const queue = [...(typeof start === "string" ? [start] : start)];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of adjacency.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** True if adding a `renders` edge source → target would make a component render itself, directly or indirectly. */
export function wouldCreateRenderCycle(bp: Blueprint, source: string, target: string): boolean {
  if (source === target) return true;
  return reachableVia(bp, target, ["renders"]).has(source);
}

/** Route parameter names in a route such as `/campaign/:id`. */
export function routeParams(route: string): string[] {
  return [...route.matchAll(/:([A-Za-z0-9]+)/g)].map((m) => m[1] as string);
}
