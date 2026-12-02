import { NODE_REGISTRY, type BlueprintNode, type NodeType } from "@pilotstudio/blueprint";

/** One short line that tells a node apart from its siblings on the canvas. */
export function subtitle(node: BlueprintNode): string {
  switch (node.type) {
    case "application":
      return node.props.title;
    case "page":
      return node.props.route;
    case "component":
      return node.props.kind;
    case "navigation":
      return node.props.label;
    case "form":
      return `${node.props.fields.length} field${node.props.fields.length === 1 ? "" : "s"}`;
    case "state":
      return `${node.props.key} (${node.props.valueType})`;
    case "realmQuery":
    case "realmAction":
      return `${node.props.functionName}(${node.props.params.map((p) => p.name).join(", ")})`;
    case "wallet":
      return node.props.provider;
    case "walletGuard":
      return "requires a connected wallet";
    case "condition":
      return `${node.props.left} ${node.props.op}${node.props.right === undefined ? "" : ` ${String(node.props.right)}`}`;
    case "dataDisplay":
      return node.props.format;
  }
}

/** Colours are CSS variables-free on purpose: they are saturated enough to read in both themes. */
export const NODE_COLORS: Record<NodeType, string> = {
  application: "#0f766e",
  page: "#2563eb",
  component: "#7c3aed",
  navigation: "#0891b2",
  form: "#c2410c",
  state: "#65a30d",
  realmQuery: "#b45309",
  realmAction: "#be123c",
  wallet: "#4338ca",
  walletGuard: "#6d28d9",
  condition: "#a16207",
  dataDisplay: "#0e7490",
};

export const typeLabel = (type: NodeType): string => NODE_REGISTRY[type].label;
