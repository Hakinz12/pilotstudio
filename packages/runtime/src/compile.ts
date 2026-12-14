import {
  getApplication,
  nodesOfType,
  outgoing,
  routeParams,
  validateBlueprint,
  type Blueprint,
  type BlueprintEdge,
  type BlueprintNode,
  type EdgeType,
  type ValidationIssue,
} from "@pilotstudio/blueprint";
import { scopeKey } from "./eval.js";
import type {
  Diagnostic,
  Effect,
  RuntimeAction,
  RuntimeApp,
  RuntimeElement,
  RuntimeLink,
  RuntimePage,
  RuntimeQuery,
  Source,
} from "./types.js";

export type CompileResult = { ok: true; app: RuntimeApp } | { ok: false; errors: ValidationIssue[] };

/**
 * Flattens a Blueprint into the runtime model. Refuses a blueprint that has validation errors, so a
 * renderer never has to cope with a dangling reference or an impossible connection.
 */
export function compileBlueprint(bp: Blueprint): CompileResult {
  const validation = validateBlueprint(bp);
  if (!validation.valid) return { ok: false, errors: validation.errors };

  const diagnostics: Diagnostic[] = validation.warnings.map((w) => ({
    severity: "warning" as const,
    message: w.message,
    ...(w.nodeId ? { nodeId: w.nodeId } : {}),
  }));
  const warn = (message: string, nodeId?: string) =>
    diagnostics.push({ severity: "warning", message, ...(nodeId ? { nodeId } : {}) });

  // ---- helpers over the graph ----
  const byOrder = (a: BlueprintEdge, b: BlueprintEdge): number =>
    (a.props.order ?? 0) - (b.props.order ?? 0) ||
    (bp.nodes[a.target]?.name ?? "").localeCompare(bp.nodes[b.target]?.name ?? "") ||
    a.target.localeCompare(b.target);

  const edgesOf = (id: string, types: EdgeType[]): BlueprintEdge[] => outgoing(bp, id, types).sort(byOrder);
  const targetsOf = (id: string, types: EdgeType[]): BlueprintNode[] =>
    edgesOf(id, types).flatMap((e) => {
      const node = bp.nodes[e.target];
      return node ? [node] : [];
    });

  // ---- queries and actions ----
  const queries: Record<string, RuntimeQuery> = {};
  const keys = new Map<string, string>();
  for (const node of nodesOfType(bp, "realmQuery")) {
    const key = scopeKey(node.name);
    if (keys.has(key)) warn(`Two queries map to the condition name "${key}". Rename one so conditions can tell them apart.`, node.id);
    keys.set(key, node.id);
    queries[node.id] = {
      id: node.id,
      name: node.name,
      scopeKey: key,
      realmPath: node.props.realmPath,
      functionName: node.props.functionName,
      params: node.props.params.map((p) => ({ name: p.name, type: p.type })),
      resultKind: node.props.resultKind,
    };
  }

  const pageLink = (page: BlueprintNode, label?: string): RuntimeLink | undefined =>
    page.type === "page" ? { label: label ?? page.props.title, pageId: page.id, route: page.props.route } : undefined;

  const effectsFor = (id: string, type: "onSuccess" | "onError"): Effect[] => {
    const out: Effect[] = [];
    for (const target of targetsOf(id, [type])) {
      if (target.type === "page") out.push({ type: "navigate", pageId: target.id, route: target.props.route });
      else if (target.type === "realmQuery") out.push({ type: "refresh", queryId: target.id });
      else warn(`"${type}" to ${target.type} "${target.name}" is not supported in the preview and was ignored.`, id);
    }
    return out;
  };

  const actions: Record<string, RuntimeAction> = {};
  for (const node of nodesOfType(bp, "realmAction")) {
    actions[node.id] = {
      id: node.id,
      name: node.name,
      realmPath: node.props.realmPath,
      functionName: node.props.functionName,
      params: node.props.params.map((p) => ({ name: p.name, type: p.type })),
      ...(node.props.sendFromField === undefined ? {} : { sendFromField: node.props.sendFromField }),
      onSuccess: effectsFor(node.id, "onSuccess"),
      onError: effectsFor(node.id, "onError"),
    };
  }

  const sourceOf = (id: string): Source | undefined => {
    const target = targetsOf(id, ["readsFrom"])[0];
    if (target?.type === "realmQuery") return { type: "query", queryId: target.id };
    if (target?.type === "state") return { type: "state", key: target.props.key };
    return undefined;
  };
  const firstLink = (id: string): RuntimeLink | undefined => {
    const page = targetsOf(id, ["navigatesTo"])[0];
    return page ? pageLink(page) : undefined;
  };

  // ---- elements ----
  const elementsFrom = (nodes: BlueprintNode[], stack: string[]): RuntimeElement[] =>
    nodes.flatMap((n) => {
      const el = elementFor(n, stack);
      return el ? [el] : [];
    });

  const childrenOf = (id: string, stack: string[]): RuntimeElement[] => elementsFrom(targetsOf(id, ["renders"]), stack);

  const branch = (id: string, type: "conditionalTrue" | "conditionalFalse", stack: string[]): RuntimeElement[] => {
    const shown: BlueprintNode[] = [];
    for (const target of targetsOf(id, [type])) {
      if (["component", "form", "dataDisplay", "navigation", "walletGuard"].includes(target.type)) shown.push(target);
      else warn(`A condition leading to ${target.type} "${target.name}" is not supported in the preview and was ignored.`, id);
    }
    return elementsFrom(shown, stack);
  };

  function elementFor(node: BlueprintNode, stack: string[]): RuntimeElement | undefined {
    if (stack.includes(node.id)) {
      warn(`"${node.name}" ends up inside itself and was skipped.`, node.id);
      return undefined;
    }
    const next = [...stack, node.id];
    switch (node.type) {
      case "component": {
        const label = node.props.label || node.name;
        const children = childrenOf(node.id, next);
        switch (node.props.kind) {
          case "button": {
            const invoked = targetsOf(node.id, ["invokes"]);
            const action = invoked.find((n) => n.type === "realmAction");
            const query = invoked.find((n) => n.type === "realmQuery");
            const link = firstLink(node.id);
            return {
              kind: "button",
              id: node.id,
              label,
              ...(link ? { navigateTo: link } : {}),
              ...(action ? { invokeActionId: action.id } : {}),
              ...(query ? { refreshQueryId: query.id } : {}),
              children,
            };
          }
          case "list":
          case "card": {
            const source = sourceOf(node.id);
            const link = firstLink(node.id);
            return {
              kind: node.props.kind,
              id: node.id,
              label,
              ...(source ? { source } : {}),
              ...(link ? { itemLink: link } : {}),
              children,
            };
          }
          case "hero": {
            const link = firstLink(node.id);
            return {
              kind: "hero",
              id: node.id,
              label,
              ...(node.props.body ? { body: node.props.body } : {}),
              ...(node.props.image ? { image: node.props.image } : {}),
              ...(node.props.cta ? { cta: node.props.cta } : {}),
              ...(link ? { navigateTo: link } : {}),
            };
          }
          case "image":
            return { kind: "image", id: node.id, label, ...(node.props.image ? { image: node.props.image } : {}) };
          case "callout":
            return { kind: "callout", id: node.id, label, ...(node.props.body ? { body: node.props.body } : {}), tone: node.props.tone ?? "info" };
          default:
            return { kind: node.props.kind === "custom" ? "custom" : "text", id: node.id, label, children };
        }
      }
      case "navigation": {
        const links = edgesOf(node.id, ["navigatesTo"]).flatMap((e) => {
          const page = bp.nodes[e.target];
          const link = page ? pageLink(page, e.props.label) : undefined;
          return link ? [link] : [];
        });
        return { kind: "nav", id: node.id, label: node.props.label, links };
      }
      case "form": {
        const action = targetsOf(node.id, ["submitsTo"]).find((n) => n.type === "realmAction");
        return {
          kind: "form",
          id: node.id,
          title: node.name,
          submitLabel: node.props.submitLabel,
          fields: node.props.fields.map((f) => ({ name: f.name, label: f.label, kind: f.kind, required: f.required })),
          ...(action ? { actionId: action.id } : {}),
          onSuccess: effectsFor(node.id, "onSuccess"),
          onError: effectsFor(node.id, "onError"),
        };
      }
      case "dataDisplay": {
        const source = sourceOf(node.id);
        return {
          kind: "display",
          id: node.id,
          format: node.props.format,
          ...(node.props.title ? { title: node.props.title } : {}),
          ...(source ? { source } : {}),
        };
      }
      case "wallet":
        return { kind: "wallet", id: node.id };
      case "walletGuard":
        return { kind: "guard", id: node.id, message: node.props.message, children: childrenOf(node.id, next) };
      case "condition":
        return {
          kind: "condition",
          id: node.id,
          test: {
            left: node.props.left,
            op: node.props.op,
            ...(node.props.right === undefined ? {} : { right: node.props.right }),
          },
          whenTrue: branch(node.id, "conditionalTrue", next),
          whenFalse: branch(node.id, "conditionalFalse", next),
        };
      default:
        return undefined;
    }
  }

  // ---- pages ----
  const collectQueryIds = (elements: RuntimeElement[], into: Set<string>): void => {
    for (const el of elements) {
      if ((el.kind === "list" || el.kind === "card" || el.kind === "display") && el.source?.type === "query") into.add(el.source.queryId);
      if (el.kind === "button" && el.refreshQueryId) into.add(el.refreshQueryId);
      if ("children" in el) collectQueryIds(el.children, into);
      if (el.kind === "condition") {
        collectQueryIds(el.whenTrue, into);
        collectQueryIds(el.whenFalse, into);
      }
    }
  };

  const application = getApplication(bp);
  const chrome = childrenOf(application.id, [application.id]);
  const chromeQueries = new Set<string>();
  collectQueryIds(chrome, chromeQueries);

  const pages: RuntimePage[] = nodesOfType(bp, "page").map((page) => {
    const body = childrenOf(page.id, [page.id]);
    const ids = new Set<string>(chromeQueries);
    collectQueryIds(body, ids);
    for (const t of targetsOf(page.id, ["readsFrom"])) if (t.type === "realmQuery") ids.add(t.id);
    return {
      id: page.id,
      name: page.name,
      route: page.props.route,
      title: page.props.title,
      params: routeParams(page.props.route),
      body,
      queryIds: [...ids].sort(),
    };
  });

  const declaredHome = application.props.homePageId;
  const home = pages.find((p) => p.id === declaredHome) ?? pages.find((p) => p.route === "/") ?? pages[0];
  if (home && home.params.length > 0) warn(`The home page ${home.route} needs a route parameter, so it cannot open on its own.`, home.id);
  pages.sort((a, b) => (a.id === home?.id ? -1 : b.id === home?.id ? 1 : a.route.localeCompare(b.route)));

  return {
    ok: true,
    app: {
      id: bp.id,
      title: application.props.title,
      look: {
        ...(application.props.accent ? { accent: application.props.accent } : {}),
        ...(application.props.tagline ? { tagline: application.props.tagline } : {}),
        ...(application.props.logo ? { logo: application.props.logo } : {}),
        ...(application.props.theme ? { theme: application.props.theme } : {}),
        ...(application.props.font ? { font: application.props.font } : {}),
        ...(application.props.radius ? { radius: application.props.radius } : {}),
        ...(application.props.width ? { width: application.props.width } : {}),
      },
      network: bp.network,
      homePageId: home?.id,
      homeRoute: home?.route ?? "/",
      pages,
      chrome,
      queries,
      actions,
      states: nodesOfType(bp, "state").map((s) => ({ key: s.props.key, valueType: s.props.valueType })),
      diagnostics,
    },
  };
}
