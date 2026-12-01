import { describe, expect, it } from "vitest";
import {
  bindParams,
  buildPath,
  buildScope,
  evaluateCondition,
  isTruthy,
  matchRoute,
  prepareSubmission,
  resolvePath,
  scopeKey,
  type RuntimeApp,
} from "../src/index.js";
import { compiled, only, page } from "./helpers.js";

describe("resolvePath", () => {
  const scope = { campaign: { goal: 5, status: "open", nested: { deep: true } }, list: [1, 2] };

  it("reads nested own properties", () => {
    expect(resolvePath(scope, "campaign.goal")).toBe(5);
    expect(resolvePath(scope, "campaign.nested.deep")).toBe(true);
    expect(resolvePath(scope, "campaign.missing")).toBeUndefined();
    expect(resolvePath(scope, "nothing.at.all")).toBeUndefined();
    expect(resolvePath(scope, "campaign.goal.toFixed")).toBeUndefined();
  });

  it("cannot reach inherited properties, prototypes or constructors", () => {
    for (const path of ["__proto__", "constructor", "campaign.constructor", "campaign.__proto__.polluted", "toString", "campaign.hasOwnProperty", "list.0", "a b", "x-y", "", "campaign."]) {
      expect(resolvePath(scope, path), path).toBeUndefined();
    }
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("allows the length of a list, so a condition can ask whether there are any items", () => {
    expect(resolvePath(scope, "list.length")).toBe(2);
  });
});

describe("conditions", () => {
  const scope = { n: 7, s: "7", name: "open", flag: true, off: "false", zero: 0 };
  const test = (op: "eq" | "neq" | "gt" | "lt" | "truthy", left: string, right?: string | number | boolean) =>
    evaluateCondition({ left, op, ...(right === undefined ? {} : { right }) }, scope);

  it("compares numbers and numeric text consistently", () => {
    expect(test("eq", "n", 7)).toBe(true);
    expect(test("eq", "s", 7)).toBe(true);
    expect(test("eq", "n", "7")).toBe(true);
    expect(test("neq", "n", 8)).toBe(true);
    expect(test("gt", "n", 3)).toBe(true);
    expect(test("lt", "n", 3)).toBe(false);
    expect(test("gt", "name", 3)).toBe(false);
    expect(test("lt", "missing", 3)).toBe(false);
  });

  it("compares text, booleans and missing values", () => {
    expect(test("eq", "name", "open")).toBe(true);
    expect(test("eq", "name", "closed")).toBe(false);
    expect(test("eq", "flag", true)).toBe(true);
    expect(test("eq", "missing", "x")).toBe(false);
    expect(test("neq", "missing", "x")).toBe(true);
  });

  it("truthiness treats empty, zero and 'false' as false", () => {
    for (const falsy of [false, 0, "", null, undefined, "false", "0", "FALSE"]) expect(isTruthy(falsy), String(falsy)).toBe(false);
    for (const truthy of [true, 1, "x", "true", {}, [], "10"]) expect(isTruthy(truthy), String(truthy)).toBe(true);
    expect(test("truthy", "flag")).toBe(true);
    expect(test("truthy", "off")).toBe(false);
    expect(test("truthy", "zero")).toBe(false);
  });
});

describe("scope", () => {
  it("exposes query results under their scope key and lets state override", () => {
    const app = compiled();
    const query = Object.values(app.queries).find((q) => q.functionName === "CampaignJSON");
    if (!query) throw new Error("no query");
    const scope = buildScope(app, { [query.id]: { goalMet: true } }, { local: 1 });
    expect(resolvePath(scope, "getCampaign.goalMet")).toBe(true);
    expect(resolvePath(scope, "local")).toBe(1);
    expect(resolvePath(scope, "listCampaigns")).toBeUndefined();
  });

  it("is safe against state keys that look like prototype tricks", () => {
    const scope = buildScope({ queries: {} }, {}, JSON.parse('{"__proto__": {"polluted": true}, "ok": 1}') as Record<string, unknown>);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(resolvePath(scope, "ok")).toBe(1);
    expect(resolvePath(scope, "__proto__")).toBeUndefined();
  });

  it("derives camelCase scope keys", () => {
    expect(scopeKey("Get campaign")).toBe("getCampaign");
    expect(scopeKey("List campaigns!")).toBe("listCampaigns");
    expect(scopeKey("  my-query_2 ")).toBe("myQuery2");
    expect(scopeKey("123 go")).toBe("q123Go");
  });
});

describe("routes", () => {
  const app = {
    pages: [
      { id: "page_a", route: "/" },
      { id: "page_b", route: "/campaign/:id" },
      { id: "page_c", route: "/campaign/new" },
      { id: "page_d", route: "/create" },
    ],
  } as unknown as Pick<RuntimeApp, "pages">;

  it("matches static and parameterised routes, preferring static", () => {
    expect(matchRoute(app, "/")?.page.id).toBe("page_a");
    expect(matchRoute(app, "/create")?.page.id).toBe("page_d");
    expect(matchRoute(app, "/campaign/new")?.page.id).toBe("page_c");
    const m = matchRoute(app, "/campaign/42?x=1#top");
    expect(m?.page.id).toBe("page_b");
    expect(m?.params).toEqual({ id: "42" });
  });

  it("decodes parameters and rejects unknown, partial or malformed paths", () => {
    expect(matchRoute(app, "/campaign/a%20b")?.params).toEqual({ id: "a b" });
    expect(matchRoute(app, "/nope")).toBeUndefined();
    expect(matchRoute(app, "/campaign")).toBeUndefined();
    expect(matchRoute(app, "/campaign/1/extra")).toBeUndefined();
    expect(matchRoute(app, "/campaign/%E0%A4%A")).toBeUndefined();
  });

  it("builds paths with encoded parameters and refuses missing ones", () => {
    expect(buildPath("/campaign/:id", { id: 7 })).toBe("/campaign/7");
    expect(buildPath("/campaign/:id", { id: "a/b" })).toBe("/campaign/a%2Fb");
    expect(buildPath("/")).toBe("/");
    expect(() => buildPath("/campaign/:id")).toThrow(/Missing route parameter "id"/);
  });
});

describe("bindParams", () => {
  const params = [{ name: "id", type: "int" as const }, { name: "title", type: "string" as const }];

  it("prefers form fields, then route parameters, then state", () => {
    const r = bindParams(params, { fields: { id: "1" }, route: { id: "2", title: "from route" }, state: { title: "from state" } });
    expect(r.ok && r.args.map((a) => a.text)).toEqual(["1", "from route"]);
    const s = bindParams(params, { route: { id: "2" }, state: { title: "from state" } });
    expect(s.ok && s.args.map((a) => a.text)).toEqual(["2", "from state"]);
  });

  it("reports missing and invalid values per parameter", () => {
    const r = bindParams(params, { route: { id: "abc" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => p.param).sort()).toEqual(["id", "title"]);
  });

  it("converts state numbers for text parameters and ignores inherited keys", () => {
    const r = bindParams([{ name: "title", type: "string" }], { state: { title: 5 } });
    expect(r.ok && r.args[0]?.text).toBe("5");
    const inherited = bindParams([{ name: "toString", type: "string" }], { state: {} });
    expect(inherited.ok).toBe(false);
  });
});

describe("prepareSubmission on the crowdfund app", () => {
  const app = compiled();
  const detail = page(app, "/campaign/:id");
  const contribute = only(only(detail.body[1], "guard").children[0], "form");
  const contributeAction = app.actions[contribute.actionId ?? ""]!;
  const create = only(only(page(app, "/create").body[0], "guard").children[0], "form");
  const createAction = app.actions[create.actionId ?? ""]!;

  it("builds the arguments and the funds to send for a contribution", () => {
    const r = prepareSubmission(contributeAction, contribute.fields, { amount: "1.5" }, { route: { id: "3" } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.args).toEqual([{ type: "int", text: "3" }]);
      expect(r.sendUgnot).toBe(1_500_000n);
    }
  });

  it("rejects missing, zero, malformed and over-precise amounts on the amount field", () => {
    for (const amount of [undefined, "", "0", "-1", "1e3", "abc", "1.0000001"]) {
      const r = prepareSubmission(contributeAction, contribute.fields, { amount }, { route: { id: "3" } });
      expect(r.ok, String(amount)).toBe(false);
      if (!r.ok) expect(Object.keys(r.fieldErrors), String(amount)).toContain("amount");
    }
  });

  it("rejects a hostile route parameter rather than passing it on", () => {
    const r = prepareSubmission(contributeAction, contribute.fields, { amount: "1" }, { route: { id: "3); evil(" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors)).toEqual(["id"]);
  });

  it("does not take the hidden id from a typed value that is empty, and needs it from the route", () => {
    const r = prepareSubmission(contributeAction, contribute.fields, { amount: "1" }, {});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors["id"]).toBeDefined();
  });

  it("validates the create form field by field", () => {
    const good = prepareSubmission(createAction, create.fields, { title: "Garden", description: "Seeds", goal: "2000000", durationSecs: "300" });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.args.map((a) => `${a.type}:${a.text}`)).toEqual(["string:Garden", "string:Seeds", "int64:2000000", "int64:300"]);
      expect(good.sendUgnot).toBeUndefined();
    }
    const bad = prepareSubmission(createAction, create.fields, { title: "", description: "Seeds", goal: "1.5", durationSecs: "x" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors).sort()).toEqual(["durationSecs", "goal", "title"]);
  });

  it("ignores field names that are prototype keys", () => {
    const r = prepareSubmission(createAction, create.fields, JSON.parse('{"__proto__": "x", "title": "T", "description": "D", "goal": "5", "durationSecs": "60"}') as Record<string, string>);
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
  });
});
