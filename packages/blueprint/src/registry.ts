import type { EdgeType, NodeType } from "./schema.js";

export interface NodeRegistryEntry {
  label: string;
  description: string;
  /** Lowercase prefix for generated ids. */
  idPrefix: string;
  /** At most one per blueprint. */
  singleton: boolean;
  /** Valid starting properties for a freshly created node. */
  defaults: () => Record<string, unknown>;
}

/** The node palette. Adding a node type means adding it here, to the schema and to the connection rules. */
export const NODE_REGISTRY: Record<NodeType, NodeRegistryEntry> = {
  application: {
    label: "Application",
    description: "The application itself and its global configuration.",
    idPrefix: "app",
    singleton: true,
    defaults: () => ({ title: "My App" }),
  },
  page: {
    label: "Page",
    description: "A route, screen or view.",
    idPrefix: "page",
    singleton: false,
    defaults: () => ({ route: "/new-page", title: "New page" }),
  },
  component: {
    label: "Component",
    description: "A reusable frontend component such as a button or card.",
    idPrefix: "comp",
    singleton: false,
    defaults: () => ({ kind: "text", label: "" }),
  },
  navigation: {
    label: "Navigation",
    description: "A navigation menu or routing relationship.",
    idPrefix: "nav",
    singleton: false,
    defaults: () => ({ label: "Menu" }),
  },
  form: {
    label: "Form",
    description: "User inputs, with validation, that submit to a realm action.",
    idPrefix: "form",
    singleton: false,
    defaults: () => ({ fields: [], submitLabel: "Submit" }),
  },
  state: {
    label: "State",
    description: "A piece of application state or a data model.",
    idPrefix: "state",
    singleton: false,
    defaults: () => ({ key: "value", valueType: "string" }),
  },
  realmQuery: {
    label: "Realm Query",
    description: "A read operation against a Gno realm. Costs no gas.",
    idPrefix: "query",
    singleton: false,
    defaults: () => ({
      realmPath: "gno.land/r/demo/counter",
      functionName: "Render",
      params: [],
      resultKind: "render",
    }),
  },
  realmAction: {
    label: "Realm Action",
    description: "A state-changing function call that the wallet must sign.",
    idPrefix: "action",
    singleton: false,
    defaults: () => ({ realmPath: "gno.land/r/demo/counter", functionName: "Increment", params: [] }),
  },
  wallet: {
    label: "Wallet",
    description: "Wallet connection and account access.",
    idPrefix: "wallet",
    singleton: false,
    defaults: () => ({ provider: "adena" }),
  },
  walletGuard: {
    label: "Wallet Guard",
    description: "Requires a connected wallet before the guarded functionality runs.",
    idPrefix: "guard",
    singleton: false,
    defaults: () => ({ message: "Connect your wallet to continue." }),
  },
  condition: {
    label: "Condition",
    description: "Conditional behaviour driven by state or a query result.",
    idPrefix: "cond",
    singleton: false,
    defaults: () => ({ left: "value", op: "truthy" }),
  },
  dataDisplay: {
    label: "Data Display",
    description: "Shows information from a realm query or application state.",
    idPrefix: "display",
    singleton: false,
    defaults: () => ({ format: "text" }),
  },
};

export const EDGE_LABELS: Record<EdgeType, string> = {
  renders: "renders",
  navigatesTo: "navigates to",
  readsFrom: "reads from",
  writesTo: "writes to",
  invokes: "invokes",
  requiresWallet: "requires wallet",
  submitsTo: "submits to",
  onSuccess: "on success",
  onError: "on error",
  dependsOn: "depends on",
  conditionalTrue: "if true",
  conditionalFalse: "if false",
};
