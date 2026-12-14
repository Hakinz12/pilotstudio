import type { NetworkConfig } from "@pilotstudio/blueprint";
import type { ParamType } from "@pilotstudio/gno-client";

/*
 * The runtime model: a Blueprint flattened into exactly what a renderer needs. It contains no
 * code and nothing executable, only data. A React preview and, later, a generated project can both be driven from it.
 */

export interface RuntimeParam {
  name: string;
  type: ParamType;
}

export interface RuntimeField {
  name: string;
  label: string;
  kind: "text" | "number" | "textarea" | "gnot" | "checkbox" | "hidden";
  required: boolean;
}

export interface RuntimeQuery {
  id: string;
  name: string;
  /** Root key under which this query's result is visible to conditions, e.g. "getCampaign". */
  scopeKey: string;
  realmPath: string;
  functionName: string;
  params: RuntimeParam[];
  resultKind: "render" | "string" | "json";
}

export type Effect =
  | { type: "navigate"; pageId: string; route: string }
  | { type: "refresh"; queryId: string };

export interface RuntimeAction {
  id: string;
  name: string;
  realmPath: string;
  functionName: string;
  params: RuntimeParam[];
  /** Name of the GNOT form field whose amount is attached to the call. */
  sendFromField?: string;
  onSuccess: Effect[];
  onError: Effect[];
}

export type Source = { type: "query"; queryId: string } | { type: "state"; key: string };

export interface RuntimeLink {
  label: string;
  pageId: string;
  route: string;
}

export interface Condition {
  left: string;
  op: "eq" | "neq" | "gt" | "lt" | "truthy";
  right?: string | number | boolean;
}

export type RuntimeElement =
  | { kind: "text" | "custom"; id: string; label: string; children: RuntimeElement[] }
  | {
      kind: "button";
      id: string;
      label: string;
      navigateTo?: RuntimeLink;
      invokeActionId?: string;
      refreshQueryId?: string;
      children: RuntimeElement[];
    }
  | { kind: "list" | "card"; id: string; label: string; source?: Source; itemLink?: RuntimeLink; children: RuntimeElement[] }
  | { kind: "hero"; id: string; label: string; body?: string; image?: string; cta?: string; navigateTo?: RuntimeLink }
  | { kind: "image"; id: string; label: string; image?: string }
  | { kind: "callout"; id: string; label: string; body?: string; tone: "info" | "success" | "warning" }
  | { kind: "nav"; id: string; label: string; links: RuntimeLink[] }
  | {
      kind: "form";
      id: string;
      title: string;
      submitLabel: string;
      fields: RuntimeField[];
      actionId?: string;
      onSuccess: Effect[];
      onError: Effect[];
    }
  | { kind: "display"; id: string; format: "text" | "markdown" | "list" | "progress" | "table"; title?: string; source?: Source }
  | { kind: "wallet"; id: string }
  | { kind: "guard"; id: string; message: string; children: RuntimeElement[] }
  | { kind: "condition"; id: string; test: Condition; whenTrue: RuntimeElement[]; whenFalse: RuntimeElement[] };

export interface RuntimePage {
  id: string;
  name: string;
  route: string;
  title: string;
  /** Route parameter names, e.g. ["id"] for /campaign/:id. */
  params: string[];
  body: RuntimeElement[];
  /** Queries to load when the page opens. */
  queryIds: string[];
}

export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
  nodeId?: string;
}

export interface AppLook {
  accent?: string;
  tagline?: string;
  logo?: string;
  theme?: "studio" | "midnight" | "paper" | "forest" | "sunset" | "ocean";
  font?: "sans" | "serif" | "rounded" | "mono";
  radius?: "sharp" | "soft" | "round";
  width?: "narrow" | "wide";
}

export interface RuntimeApp {
  id: string;
  title: string;
  /** Branding chosen by the app's author. */
  look: AppLook;
  network: NetworkConfig;
  homePageId: string | undefined;
  homeRoute: string;
  pages: RuntimePage[];
  /** Elements shown on every page: global navigation and the wallet button. */
  chrome: RuntimeElement[];
  queries: Record<string, RuntimeQuery>;
  actions: Record<string, RuntimeAction>;
  states: { key: string; valueType: "string" | "number" | "boolean" | "json" }[];
  diagnostics: Diagnostic[];
}
