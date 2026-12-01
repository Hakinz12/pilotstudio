import { NODE_REGISTRY, EDGE_LABELS } from "./registry.js";
import { EDGE_TYPES, NODE_TYPES, type EdgeType, type NodeType } from "./schema.js";

interface Rule {
  from: readonly NodeType[];
  to: readonly NodeType[];
}

const CONTENT: readonly NodeType[] = [
  "component",
  "form",
  "dataDisplay",
  "navigation",
  "wallet",
  "walletGuard",
  "condition",
];

/**
 * Which node types an edge type may connect. This is the single source of truth:
 * the canvas uses it to light up valid targets, operations enforce it, and the AI
 * assistant is shown the same table.
 */
export const CONNECTION_RULES: Record<EdgeType, readonly Rule[]> = {
  renders: [
    // Application-level elements appear on every page (global navigation, a wallet button).
    { from: ["application"], to: ["navigation", "wallet", "walletGuard", "component"] },
    { from: ["page", "component"], to: CONTENT },
    { from: ["walletGuard"], to: ["component", "form", "dataDisplay", "navigation", "condition"] },
  ],
  navigatesTo: [{ from: ["navigation", "component"], to: ["page"] }],
  readsFrom: [
    { from: ["dataDisplay", "component", "condition", "form", "page"], to: ["realmQuery", "state"] },
    { from: ["state"], to: ["realmQuery"] },
  ],
  writesTo: [{ from: ["form", "component", "realmQuery", "realmAction"], to: ["state"] }],
  invokes: [{ from: ["component"], to: ["realmAction", "realmQuery"] }],
  requiresWallet: [{ from: ["page", "component", "form", "realmAction", "walletGuard"], to: ["wallet"] }],
  submitsTo: [{ from: ["form"], to: ["realmAction"] }],
  onSuccess: [{ from: ["realmAction", "form"], to: ["page", "component", "dataDisplay", "state", "realmQuery"] }],
  onError: [{ from: ["realmAction", "form"], to: ["page", "component", "dataDisplay", "state"] }],
  dependsOn: [
    {
      from: ["realmQuery", "realmAction", "dataDisplay", "component", "form", "condition", "state"],
      to: ["state", "realmQuery", "wallet"],
    },
  ],
  conditionalTrue: [
    {
      from: ["condition"],
      to: ["page", "component", "form", "dataDisplay", "navigation", "walletGuard", "realmAction", "realmQuery"],
    },
  ],
  conditionalFalse: [
    {
      from: ["condition"],
      to: ["page", "component", "form", "dataDisplay", "navigation", "walletGuard", "realmAction", "realmQuery"],
    },
  ],
};

export function canConnect(edge: EdgeType, source: NodeType, target: NodeType): boolean {
  return CONNECTION_RULES[edge].some((rule) => rule.from.includes(source) && rule.to.includes(target));
}

/** Node types that may sit at the target end of `edge` when starting from `source`. */
export function allowedTargetTypes(edge: EdgeType, source: NodeType): NodeType[] {
  const out = new Set<NodeType>();
  for (const rule of CONNECTION_RULES[edge]) {
    if (rule.from.includes(source)) for (const t of rule.to) out.add(t);
  }
  return NODE_TYPES.filter((t) => out.has(t));
}

/** Edge types that may join `source` to `target`. */
export function allowedEdgeTypes(source: NodeType, target: NodeType): EdgeType[] {
  return EDGE_TYPES.filter((e) => canConnect(e, source, target));
}

/** `null` when the connection is allowed, otherwise a sentence that says why not and what would work. */
export function explainConnection(edge: EdgeType, source: NodeType, target: NodeType): string | null {
  if (canConnect(edge, source, target)) return null;
  const s = NODE_REGISTRY[source].label;
  const t = NODE_REGISTRY[target].label;
  const allowed = CONNECTION_RULES[edge].flatMap((rule) =>
    rule.from.flatMap((f) => rule.to.map((to) => `${NODE_REGISTRY[f].label} → ${NODE_REGISTRY[to].label}`)),
  );
  const shown = allowed.length > 8 ? [...allowed.slice(0, 8), "…"] : allowed;
  const alternatives = allowedEdgeTypes(source, target);
  const hint =
    alternatives.length > 0
      ? ` A ${s} can be joined to a ${t} with: ${alternatives.map((e) => `"${EDGE_LABELS[e]}"`).join(", ")}.`
      : ` A ${s} cannot be connected directly to a ${t}.`;
  return `"${EDGE_LABELS[edge]}" cannot connect ${s} → ${t}. It can connect: ${shown.join(", ")}.${hint}`;
}
