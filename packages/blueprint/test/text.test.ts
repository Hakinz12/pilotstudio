import { describe, expect, it } from "vitest";
import { analyzeBlueprintText, createCrowdfundBlueprint, locatePath, sequentialIds, serializeBlueprint } from "../src/index.js";

const good = () => serializeBlueprint(createCrowdfundBlueprint({ ids: sequentialIds() }));
const slice = (text: string, span?: { from: number; to: number }) => (span ? text.slice(span.from, span.to) : undefined);

describe("analyzeBlueprintText", () => {
  it("accepts the crowdfund example with no problems", () => {
    const a = analyzeBlueprintText(good());
    expect(a.blueprint?.name).toBe("Crowdfund");
    expect(a.problems).toEqual([]);
  });

  it("reports a syntax error with a line and no blueprint", () => {
    const text = good().replace('"name": "Crowdfund"', '"name": "Crowdfund",,');
    const a = analyzeBlueprintText(text);
    expect(a.blueprint).toBeUndefined();
    expect(a.problems[0]).toMatchObject({ code: "SYNTAX", severity: "error" });
    expect(a.problems[0]?.span?.line).toBeGreaterThan(1);
  });

  it("handles empty text and truncated JSON", () => {
    for (const text of ["", "   ", '{"schemaVersion":1,']) {
      const a = analyzeBlueprintText(text);
      expect(a.blueprint).toBeUndefined();
      expect(a.problems[0]?.code).toBe("SYNTAX");
    }
  });

  it("rejects non-object JSON and an unsupported version", () => {
    expect(analyzeBlueprintText("[]").problems[0]?.code).toBe("SCHEMA_INVALID");
    const future = analyzeBlueprintText(good().replace('"schemaVersion": 1', '"schemaVersion": 99'));
    expect(future.problems[0]?.code).toBe("UNSUPPORTED_VERSION");
  });

  it("points a schema error at the offending property", () => {
    const text = good().replace('"route": "/create"', '"route": "Create"');
    const a = analyzeBlueprintText(text);
    expect(a.blueprint).toBeUndefined();
    const p = a.problems.find((x) => x.message.includes("route"));
    expect(p).toBeDefined();
    expect(slice(text, p?.span)).toBe('"route"');
    expect(p?.nodeId).toMatch(/^page_/);
  });

  it("falls back to the nearest parent when a property is missing", () => {
    const text = good().replace(/\s*"label": "Menu"/, "").replace(/,(\s*)\}/g, "$1}");
    const a = analyzeBlueprintText(text);
    expect(a.blueprint).toBeUndefined();
    expect(a.problems.some((p) => p.span !== undefined)).toBe(true);
  });

  it("returns the blueprint together with validation problems for valid structure", () => {
    const bp = createCrowdfundBlueprint({ ids: sequentialIds() });
    const page = Object.values(bp.nodes).find((n) => n.type === "page" && n.name === "Create campaign")!;
    const text = good().replace('"route": "/create"', '"route": "/"');
    const a = analyzeBlueprintText(text);
    expect(a.blueprint).toBeDefined();
    const dup = a.problems.find((p) => p.code === "DUPLICATE_ROUTE");
    expect(dup).toBeDefined();
    expect(dup?.severity).toBe("error");
    expect(page.id).toBeDefined();
    expect(slice(text, dup?.span)).toContain("page_");
  });
});

describe("locatePath", () => {
  const text = '{\n  "a": [ {"x": 1}, {"y": "}" , "z": 2} ],\n  "b": {"c": "q\\"uote", "d": true}\n}';

  it("finds object keys, array items and values after tricky strings", () => {
    expect(slice(text, locatePath(text, ["b", "d"]))).toBe('"d"');
    expect(slice(text, locatePath(text, ["a", 1, "z"]))).toBe('"z"');
    expect(locatePath(text, ["a", 1, "z"])?.line).toBe(2);
    expect(locatePath(text, ["b", "d"])?.line).toBe(3);
  });

  it("returns the closest parent for a path that does not exist", () => {
    expect(slice(text, locatePath(text, ["b", "nope"]))).toBe('"b"');
    expect(locatePath(text, ["a", 9])).toBeDefined();
  });

  it("never throws on malformed text", () => {
    for (const t of ["", "{", '{"a"', '{"a":', "[", '{"a": [1,', '"unterminated']) {
      expect(() => locatePath(t, ["a", 0, "b"])).not.toThrow();
    }
  });
});
