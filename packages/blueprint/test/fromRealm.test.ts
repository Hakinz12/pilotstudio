import { describe, expect, it } from "vitest";
import { blueprintFromRealm, nodesOfType, semanticHash, sequentialIds, validateBlueprint, type RealmFunctionInfo } from "../src/index.js";

const REALM = "gno.land/r/g1abc/crowdfund";
const fn = (name: string, params: [string, string][], crossing: boolean, results: string[] = []): RealmFunctionInfo => ({
  name,
  crossing,
  params: params.map(([n, t]) => ({ name: n, type: t })),
  results,
});

// The same functions that vm/qfuncs reports for the deployed crowdfund realm.
const crowdfund: RealmFunctionInfo[] = [
  fn("CreateCampaign", [["title", "string"], ["description", "string"], ["goal", "int64"], ["durationSecs", "int64"]], true, ["int"]),
  fn("Contribute", [["id", "int"]], true),
  fn("Withdraw", [["id", "int"]], true),
  fn("Refund", [["id", "int"]], true),
  fn("CampaignCount", [], false, ["int"]),
  fn("CampaignJSON", [["id", "int"]], false, ["string"]),
  fn("ListJSON", [], false, ["string"]),
  fn("Render", [["path", "string"]], false, ["string"]),
];

const build = (functions: RealmFunctionInfo[], name?: string) =>
  blueprintFromRealm({ realmPath: REALM, functions, ids: sequentialIds(), ...(name ? { name } : {}) });

describe("blueprintFromRealm", () => {
  it("builds a valid app from the real crowdfund function list", () => {
    const { blueprint, report } = build(crowdfund);
    const v = validateBlueprint(blueprint);
    expect(v.errors).toEqual([]);
    expect(report.actions).toEqual(["CreateCampaign", "Contribute", "Withdraw", "Refund"]);
    expect(report.reads).toEqual(["CampaignCount", "ListJSON"]);
    expect(report.render).toBe(true);
    expect(report.skipped).toEqual([{ name: "CampaignJSON", reason: expect.stringContaining("take arguments") }]);
    expect(blueprint.name).toBe("Crowdfund app");
  });

  it("gives every action a page behind a wallet guard, with a form that matches its parameters", () => {
    const { blueprint } = build(crowdfund);
    const actions = nodesOfType(blueprint, "realmAction");
    expect(actions).toHaveLength(4);
    const forms = nodesOfType(blueprint, "form");
    const create = forms.find((f) => f.name === "Create Campaign")!;
    expect(create.props.fields.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["title", "text", true],
      ["description", "text", true],
      ["goal", "number", true],
      ["durationSecs", "number", true],
      ["amount", "gnot", false],
    ]);
    const act = actions.find((a) => a.props.functionName === "CreateCampaign")!;
    expect(act.props.sendFromField).toBe("amount");
    expect(nodesOfType(blueprint, "walletGuard")).toHaveLength(4);
    const routes = nodesOfType(blueprint, "page").map((p) => p.props.route).sort();
    expect(routes).toEqual(["/", "/contribute", "/create-campaign", "/refund", "/withdraw"]);
  });

  it("shows Render and argument-free reads on the home page with the right result kinds", () => {
    const { blueprint } = build(crowdfund);
    const queries = nodesOfType(blueprint, "realmQuery");
    const kind = (name: string) => queries.find((q) => q.props.functionName === name)?.props.resultKind;
    expect(kind("Render")).toBe("render");
    expect(kind("ListJSON")).toBe("json");
    expect(kind("CampaignCount")).toBe("string");
    expect(queries.find((q) => q.props.functionName === "Render")?.props.params).toEqual([]);
  });

  it("is deterministic and ignores nothing important in the hash", () => {
    expect(semanticHash(build(crowdfund).blueprint)).toBe(semanticHash(build(crowdfund).blueprint));
    expect(semanticHash(build(crowdfund).blueprint)).not.toBe(semanticHash(build(crowdfund.slice(1)).blueprint));
  });

  it("skips what forms cannot handle, with reasons, and still produces a valid app", () => {
    const { blueprint, report } = build([
      fn("Ok", [["name", "string"]], true),
      fn("Bad1", [["items", "[]string"]], true),
      fn("Bad2", [["constructor", "string"]], true),
      fn("Bad3", [["a", "string"], ["a", "string"]], true),
      fn("Multi", [], false, ["string", "int"]),
      fn("Floaty", [], false, ["float64"]),
      fn("lowercase", [], false, ["string"]),
    ]);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
    expect(report.actions).toEqual(["Ok"]);
    expect(report.skipped.map((s) => s.name).sort()).toEqual(["Bad1", "Bad2", "Bad3", "Floaty", "Multi"]);
    expect(report.skipped.find((s) => s.name === "Bad1")?.reason).toContain("[]string");
  });

  it("does not add a GNOT field when a parameter is already called amount", () => {
    const { blueprint } = build([fn("Donate", [["amount", "int64"]], true)]);
    const form = nodesOfType(blueprint, "form")[0]!;
    expect(form.props.fields.map((f) => f.name)).toEqual(["amount"]);
    expect(nodesOfType(blueprint, "realmAction")[0]?.props.sendFromField).toBeUndefined();
    expect(validateBlueprint(blueprint).errors).toEqual([]);
  });

  it("makes route names unique and handles odd names", () => {
    const { blueprint } = build([fn("GetItem", [], true), fn("Get_Item", [], true), fn("X", [], true), fn("A1", [["flag", "bool"], ["who", "address"]], true)]);
    const routes = nodesOfType(blueprint, "page").map((p) => p.props.route);
    expect(new Set(routes).size).toBe(routes.length);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
    const form = nodesOfType(blueprint, "form").find((f) => f.name === "A1")!;
    expect(form.props.fields.slice(0, 2).map((f) => [f.kind, f.required])).toEqual([["checkbox", false], ["text", true]]);
  });

  it("caps the number of actions and reads", () => {
    const many = Array.from({ length: 20 }, (_, i) => fn(`Do${i}`, [], true));
    const reads = Array.from({ length: 12 }, (_, i) => fn(`Get${i}`, [], false, ["string"]));
    const { blueprint, report } = build([...many, ...reads]);
    expect(report.actions).toHaveLength(12);
    expect(report.reads).toHaveLength(8);
    expect(report.skipped).toHaveLength(8 + 4);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
  });

  it("still produces a valid app for a realm with nothing usable", () => {
    for (const functions of [[], [fn("Weird", [["x", "map[string]int"]], true)]]) {
      const { blueprint, report } = build(functions);
      expect(validateBlueprint(blueprint).errors).toEqual([]);
      expect(report.actions).toEqual([]);
      expect(nodesOfType(blueprint, "component").some((c) => c.props.kind === "text")).toBe(true);
    }
  });

  it("accepts a custom name and truncates long ones", () => {
    expect(build(crowdfund, "My app").blueprint.name).toBe("My app");
    expect(build(crowdfund, "x".repeat(200)).blueprint.name).toHaveLength(80);
  });
});
