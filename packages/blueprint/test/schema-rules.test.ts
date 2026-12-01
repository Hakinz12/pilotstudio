import { describe, expect, it } from "vitest";
import {
  CONNECTION_RULES,
  EDGE_TYPES,
  NODE_REGISTRY,
  NODE_TYPES,
  allowedEdgeTypes,
  allowedTargetTypes,
  canConnect,
  explainConnection,
  nodeSchema,
} from "../src/index.js";

const node = (type: string, props: unknown, name = "X") => ({ id: "x_abc", type, name, props });

describe("node schema", () => {
  it("accepts valid routes and rejects malformed ones", () => {
    for (const route of ["/", "/create", "/campaign/:id", "/a/b-c/:itemId"]) {
      expect(nodeSchema.safeParse(node("page", { route, title: "T" })).success, route).toBe(true);
    }
    for (const route of ["create", "/Create", "/a/", "//", "/a b", "/:Id", "/a?x=1"]) {
      expect(nodeSchema.safeParse(node("page", { route, title: "T" })).success, route).toBe(false);
    }
  });

  it("only allows exported functions and well-formed realm paths in realm calls", () => {
    const base = { realmPath: "gno.land/r/demo/counter", functionName: "Render", params: [], resultKind: "render" };
    expect(nodeSchema.safeParse(node("realmQuery", base)).success).toBe(true);
    expect(nodeSchema.safeParse(node("realmQuery", { ...base, functionName: "render" })).success).toBe(false);
    expect(nodeSchema.safeParse(node("realmQuery", { ...base, functionName: "Render(); evil" })).success).toBe(false);
    expect(nodeSchema.safeParse(node("realmQuery", { ...base, realmPath: "gno.land/p/demo/avl" })).success).toBe(false);
    expect(nodeSchema.safeParse(node("realmQuery", { ...base, realmPath: "https://evil.example/r/x/y" })).success).toBe(false);
  });

  it("does not let a condition carry code", () => {
    const ok = nodeSchema.safeParse(node("condition", { left: "campaign.status", op: "eq", right: "open" }));
    expect(ok.success).toBe(true);
    for (const left of ["a.b(); alert(1)", "a[0]", "a b", "1abc", "a.", "x => y"]) {
      expect(nodeSchema.safeParse(node("condition", { left, op: "truthy" })).success, left).toBe(false);
    }
    expect(nodeSchema.safeParse(node("condition", { left: "a", op: "matches", right: "x" })).success).toBe(false);
  });

  it("rejects unknown properties and unknown node types", () => {
    expect(nodeSchema.safeParse(node("page", { route: "/", title: "T", extra: 1 })).success).toBe(false);
    expect(nodeSchema.safeParse(node("teleporter", {})).success).toBe(false);
    expect(nodeSchema.safeParse({ ...node("page", { route: "/", title: "T" }), extra: true }).success).toBe(false);
  });

  it("rejects malformed ids and empty names", () => {
    expect(nodeSchema.safeParse({ ...node("page", { route: "/", title: "T" }), id: "no-prefix" }).success).toBe(false);
    expect(nodeSchema.safeParse(node("page", { route: "/", title: "T" }, "")).success).toBe(false);
  });

  it("registry defaults are valid for every node type", () => {
    for (const type of NODE_TYPES) {
      const entry = NODE_REGISTRY[type];
      const parsed = nodeSchema.safeParse({ id: `${entry.idPrefix}_0001`, type, name: entry.label, props: entry.defaults() });
      expect(parsed.success, type).toBe(true);
    }
  });
});

describe("connection rules", () => {
  it("every edge type has at least one rule, and every rule uses real node types", () => {
    for (const edge of EDGE_TYPES) {
      const rules = CONNECTION_RULES[edge];
      expect(rules.length, edge).toBeGreaterThan(0);
      for (const rule of rules) {
        for (const t of [...rule.from, ...rule.to]) expect(NODE_TYPES).toContain(t);
      }
    }
  });

  it("explainConnection is null exactly when the connection is allowed", () => {
    for (const edge of EDGE_TYPES) {
      for (const s of NODE_TYPES) {
        for (const t of NODE_TYPES) {
          expect(explainConnection(edge, s, t) === null, `${edge} ${s}->${t}`).toBe(canConnect(edge, s, t));
        }
      }
    }
  });

  it("spot checks", () => {
    expect(canConnect("submitsTo", "form", "realmAction")).toBe(true);
    expect(canConnect("submitsTo", "page", "realmAction")).toBe(false);
    expect(canConnect("navigatesTo", "navigation", "page")).toBe(true);
    expect(canConnect("navigatesTo", "page", "page")).toBe(false);
    expect(allowedTargetTypes("navigatesTo", "navigation")).toEqual(["page"]);
    expect(allowedEdgeTypes("form", "realmAction")).toContain("submitsTo");
    expect(allowedEdgeTypes("realmAction", "realmAction")).not.toContain("submitsTo");
  });

  it("explains a refused connection and what would work instead", () => {
    const message = explainConnection("submitsTo", "component", "realmAction") ?? "";
    expect(message).toContain("cannot connect");
    expect(message).toContain("Component");
    expect(message).toContain("invokes");
  });
});

describe("reserved names", () => {
  it("cannot be used as identifiers, state keys, field names or condition paths", () => {
    for (const name of ["__proto__", "constructor", "prototype"]) {
      expect(nodeSchema.safeParse(node("state", { key: name, valueType: "string" })).success, name).toBe(false);
      expect(
        nodeSchema.safeParse(node("form", { submitLabel: "Go", fields: [{ name, label: "x", kind: "text", required: true }] })).success,
        name,
      ).toBe(false);
      expect(nodeSchema.safeParse(node("condition", { left: `a.${name}`, op: "truthy" })).success, name).toBe(false);
    }
    expect(nodeSchema.safeParse(node("state", { key: "constructorName", valueType: "string" })).success).toBe(true);
  });
});
