import {
  CONNECTION_RULES,
  EDGE_TYPES,
  NODE_REGISTRY,
  NODE_TYPES,
  sortedEdges,
  sortedNodes,
  type Blueprint,
} from "@pilotstudio/blueprint";
import type { Catalog } from "./catalog.js";

const MAX_PROPS_CHARS = 700;
const MAX_BLUEPRINT_CHARS = 30_000;

function compact(value: unknown): string {
  const json = JSON.stringify(value);
  return json.length > MAX_PROPS_CHARS ? `${json.slice(0, MAX_PROPS_CHARS)}…` : json;
}

/** The current blueprint as text the model can read: every node and edge with its id. */
export function describeBlueprint(bp: Blueprint): string {
  const lines: string[] = [`project: ${JSON.stringify(bp.name)} on ${bp.network.chainId}`, "", "nodes:"];
  const typeRank = (t: string) => NODE_TYPES.indexOf(t as (typeof NODE_TYPES)[number]);
  const nodes = sortedNodes(bp).sort((a, b) => typeRank(a.type) - typeRank(b.type) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const n of nodes) lines.push(`- ${n.id} [${n.type}] ${JSON.stringify(n.name)} ${compact(n.props)}`);
  lines.push("", "edges:");
  const edges = sortedEdges(bp);
  if (edges.length === 0) lines.push("(none)");
  for (const e of edges) {
    const order = e.props.order !== undefined ? ` order=${e.props.order}` : "";
    const label = e.props.label ? ` label=${JSON.stringify(e.props.label)}` : "";
    lines.push(`- ${e.id}: ${e.source} (${JSON.stringify(bp.nodes[e.source]?.name ?? "?")}) -${e.type}${order}${label}-> ${e.target} (${JSON.stringify(bp.nodes[e.target]?.name ?? "?")})`);
  }
  const text = lines.join("\n");
  return text.length > MAX_BLUEPRINT_CHARS ? `${text.slice(0, MAX_BLUEPRINT_CHARS)}\n…(truncated)` : text;
}

/** Which node types each connection type may join, generated from the same table the editor enforces. */
export function describeRules(): string {
  return EDGE_TYPES.map((edge) => {
    const groups = CONNECTION_RULES[edge].map((rule) => `${rule.from.join(" | ")}  →  ${rule.to.join(" | ")}`);
    return `- ${edge}: ${groups.join("; ")}`;
  }).join("\n");
}

export function describeNodeTypes(): string {
  return NODE_TYPES.map((type) => {
    const entry = NODE_REGISTRY[type];
    return `- ${type}: ${entry.description} Example props: ${JSON.stringify(entry.defaults())}`;
  }).join("\n");
}

export function describeCatalogs(catalogs: readonly Catalog[]): string {
  if (catalogs.length === 0) return "(no realms are connected yet)";
  return catalogs
    .map((c) => {
      const fns = c.functions.map((f) => {
        const params = f.params.map((p) => `${p.name}: ${p.type}`).join(", ");
        const extra = f.kind === "query" ? ` -> resultKind "${f.resultKind ?? "string"}"` : f.sendsFunds ? " (attaches GNOT: set sendFromField to a gnot form field)" : "";
        return `  - ${f.kind} ${f.name}(${params})${extra}: ${f.description}`;
      });
      return `realm ${c.realmPath} (${c.title}): ${c.description}\n${fns.join("\n")}`;
    })
    .join("\n\n");
}
