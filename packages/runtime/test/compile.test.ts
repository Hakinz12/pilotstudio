import { describe, expect, it } from "vitest";
import {
  applyBlueprintPatch,
  nodesOfType,
  sequentialIds,
  updateEdge,
  type Blueprint,
} from "@pilotstudio/blueprint";
import { compileBlueprint } from "../src/index.js";
import { compiled, crowdfund, only, page } from "./helpers.js";

function patched(bp: Blueprint, ops: unknown[]): Blueprint {
  const result = applyBlueprintPatch(bp, { ops }, { ids: sequentialIds() });
  if (!result.ok) throw result.error;
  return result.blueprint;
}

describe("compileBlueprint: crowdfund example", () => {
  const app = compiled();

  it("produces the three pages with the home page first and no diagnostics", () => {
    expect(app.pages.map((p) => p.route)).toEqual(["/", "/campaign/:id", "/create"]);
    expect(app.homeRoute).toBe("/");
    expect(app.title).toBe("Crowdfund");
    expect(app.network.chainId).toBe("onyx-1");
    expect(app.diagnostics).toEqual([]);
    expect(page(app, "/campaign/:id").params).toEqual(["id"]);
  });

  it("puts the menu then the wallet button in the shared chrome, in order", () => {
    expect(app.chrome.map((e) => e.kind)).toEqual(["nav", "wallet"]);
    const nav = only(app.chrome[0], "nav");
    expect(nav.links.map((l) => [l.label, l.route])).toEqual([
      ["Campaigns", "/"],
      ["Create a campaign", "/create"],
    ]);
  });

  it("builds the home page: a list reading ListJSON that links to the detail page", () => {
    const home = page(app, "/");
    const list = only(home.body[0], "list");
    expect(home.body).toHaveLength(1);
    expect(list.source?.type).toBe("query");
    const query = list.source?.type === "query" ? app.queries[list.source.queryId] : undefined;
    expect(query?.functionName).toBe("ListJSON");
    expect(query?.scopeKey).toBe("listCampaigns");
    expect(list.itemLink?.route).toBe("/campaign/:id");
    expect(home.queryIds).toEqual([list.source?.type === "query" ? list.source.queryId : ""]);
  });

  it("builds the create page: a wallet guard around the form, which navigates home on success", () => {
    const create = page(app, "/create");
    const guard = only(create.body[0], "guard");
    const form = only(guard.children[0], "form");
    expect(form.fields.map((f) => f.name)).toEqual(["title", "description", "goal", "durationSecs"]);
    expect(form.onSuccess).toEqual([{ type: "navigate", pageId: page(app, "/").id, route: "/" }]);
    const action = app.actions[form.actionId ?? ""];
    expect(action?.functionName).toBe("CreateCampaign");
    expect(action?.params.map((p) => `${p.name}:${p.type}`)).toEqual(["title:string", "description:string", "goal:int64", "durationSecs:int64"]);
  });

  it("builds the detail page in the authored order: display, then a guard with form and two buttons", () => {
    const detail = page(app, "/campaign/:id");
    expect(detail.body.map((e) => e.kind)).toEqual(["display", "guard"]);
    const display = only(detail.body[0], "display");
    expect(display.format).toBe("progress");
    const guard = only(detail.body[1], "guard");
    expect(guard.children.map((c) => c.kind)).toEqual(["form", "button", "button"]);
    const [form, withdraw, refund] = guard.children;
    const contribute = app.actions[only(form, "form").actionId ?? ""];
    expect(contribute?.functionName).toBe("Contribute");
    expect(contribute?.sendFromField).toBe("amount");
    expect(contribute?.onSuccess).toEqual([]);
    expect(only(form, "form").onSuccess).toHaveLength(1);
    expect(only(form, "form").onSuccess[0]?.type).toBe("refresh");
    expect(app.actions[only(withdraw, "button").invokeActionId ?? ""]?.functionName).toBe("Withdraw");
    expect(app.actions[only(refund, "button").invokeActionId ?? ""]?.functionName).toBe("Refund");
    expect(app.actions[only(withdraw, "button").invokeActionId ?? ""]?.onSuccess[0]?.type).toBe("refresh");
  });

  it("loads only the queries a page needs", () => {
    const detail = page(app, "/campaign/:id");
    const names = detail.queryIds.map((id) => app.queries[id]?.functionName);
    expect(names).toEqual(["CampaignJSON"]);
  });

  it("is deterministic and carries no functions or class instances (pure data)", () => {
    expect(compiled(crowdfund())).toEqual(compiled(crowdfund()));
    expect(JSON.parse(JSON.stringify(app))).toEqual(app);
  });
});

describe("compileBlueprint: behaviour", () => {
  it("refuses a blueprint with validation errors and says why", () => {
    const bad = JSON.parse(JSON.stringify(crowdfund())) as Blueprint;
    const edge = Object.values(bad.edges)[0];
    if (!edge) throw new Error("no edge");
    bad.edges[edge.id] = { ...edge, target: "page_nowhere" };
    const result = compileBlueprint(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => e.code)).toContain("DANGLING_EDGE");
  });

  it("follows the order set on edges, not the order they were created", () => {
    const bp = crowdfund();
    const nav = nodesOfType(bp, "navigation")[0];
    const toCreate = Object.values(bp.edges).find((e) => e.type === "navigatesTo" && e.source === nav?.id && bp.nodes[e.target]?.name === "Create campaign");
    const toHome = Object.values(bp.edges).find((e) => e.type === "navigatesTo" && e.source === nav?.id && bp.nodes[e.target]?.name === "Campaigns");
    if (!toCreate || !toHome) throw new Error("edges not found");
    const swapped = updateEdge(updateEdge(bp, toCreate.id, { props: { order: 0 } }), toHome.id, { props: { order: 1 } });
    const links = only(compiled(swapped).chrome[0], "nav").links;
    expect(links.map((l) => l.route)).toEqual(["/create", "/"]);
  });

  it("compiles conditions into two branches", () => {
    const bp = patched(crowdfund(), [
      { op: "createNode", ref: "$c", type: "condition", props: { left: "getCampaign.goalMet", op: "truthy" } },
      { op: "createNode", ref: "$yes", type: "component", props: { kind: "text", label: "Goal reached!" } },
      { op: "createNode", ref: "$no", type: "component", props: { kind: "text", label: "Still raising" } },
      { op: "createEdge", type: "conditionalTrue", source: "$c", target: "$yes" },
      { op: "createEdge", type: "conditionalFalse", source: "$c", target: "$no" },
    ]);
    // Attach the condition to the detail page.
    const detail = nodesOfType(bp, "page").find((p) => p.props.route === "/campaign/:id");
    const cond = nodesOfType(bp, "condition")[0];
    if (!detail || !cond) throw new Error("setup failed");
    const attached = patched(bp, [{ op: "createEdge", type: "renders", source: detail.id, target: cond.id, props: { order: 5 } }]);
    const detailPage = page(compiled(attached), "/campaign/:id");
    const el = only(detailPage.body[2], "condition");
    expect(el.test).toEqual({ left: "getCampaign.goalMet", op: "truthy" });
    expect(only(el.whenTrue[0], "text").label).toBe("Goal reached!");
    expect(only(el.whenFalse[0], "text").label).toBe("Still raising");
  });

  it("survives an element that ends up inside itself through a condition, with a warning", () => {
    const bp = patched(crowdfund(), [
      { op: "createNode", ref: "$box", type: "component", name: "Box", props: { kind: "text", label: "Box" } },
      { op: "createNode", ref: "$c", type: "condition", props: { left: "x", op: "truthy" } },
      { op: "createEdge", type: "renders", source: "$box", target: "$c" },
      { op: "createEdge", type: "conditionalTrue", source: "$c", target: "$box" },
    ]);
    const home = nodesOfType(bp, "page").find((p) => p.props.route === "/");
    const box = nodesOfType(bp, "component").find((c) => c.name === "Box");
    if (!home || !box) throw new Error("setup failed");
    const attached = patched(bp, [{ op: "createEdge", type: "renders", source: home.id, target: box.id, props: { order: 9 } }]);
    const app = compiled(attached);
    expect(app.diagnostics.some((d) => d.message.includes("inside itself"))).toBe(true);
  });

  it("warns about effects the preview cannot perform instead of silently dropping them", () => {
    const bp = crowdfund();
    const withdraw = nodesOfType(bp, "realmAction").find((a) => a.props.functionName === "Withdraw");
    const patchedBp = patched(bp, [
      { op: "createNode", ref: "$note", type: "dataDisplay", props: { format: "text" } },
      { op: "createNode", ref: "$s", type: "state", props: { key: "note", valueType: "string" } },
      { op: "createEdge", type: "readsFrom", source: "$note", target: "$s" },
      { op: "createEdge", type: "onSuccess", source: withdraw?.id ?? "", target: "$note" },
    ]);
    const app = compiled(patchedBp);
    expect(app.diagnostics.some((d) => d.message.includes("not supported in the preview"))).toBe(true);
    expect(app.states).toEqual([{ key: "note", valueType: "string" }]);
  });

  it("warns when two queries would share a condition name", () => {
    const bp = patched(crowdfund(), [
      { op: "createNode", type: "realmQuery", name: "list campaigns!", props: { realmPath: "gno.land/r/demo/crowdfund", functionName: "CampaignCount", resultKind: "string" } },
    ]);
    expect(compiled(bp).diagnostics.some((d) => d.message.includes('"listCampaigns"'))).toBe(true);
  });
});
