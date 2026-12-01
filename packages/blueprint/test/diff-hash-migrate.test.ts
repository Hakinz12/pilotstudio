import { describe, expect, it } from "vitest";
import {
  BlueprintError,
  SCHEMA_VERSION,
  applyBlueprintPatch,
  calculateBlueprintDiff,
  createCrowdfundBlueprint,
  migrateBlueprint,
  moveNode,
  parseBlueprint,
  semanticHash,
  sequentialIds,
  serializeBlueprint,
  sha256Hex,
  stableStringify,
  summarizeDiff,
  updateNode,
  type Blueprint,
} from "../src/index.js";
import { add, setup } from "./helpers.js";

const crowd = () => createCrowdfundBlueprint({ ids: sequentialIds() });
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof BlueprintError ? e.code : String(e);
  }
  return "no error";
};

describe("hashing", () => {
  it("matches the published SHA-256 test vector", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("stableStringify ignores key order and drops undefined", () => {
    expect(stableStringify({ b: 1, a: { d: undefined, c: [3, { z: 1, y: 2 }] } })).toBe('{"a":{"c":[3,{"y":2,"z":1}]},"b":1}');
  });

  it("semanticHash is independent of key order, layout and the blueprint id", () => {
    const bp = crowd();
    const reverseKeys = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
      }
      return value;
    };
    const reordered = reverseKeys(bp) as Blueprint;
    expect(Object.keys(reordered)).not.toEqual(Object.keys(bp));
    const shuffled: Blueprint = { ...reordered, id: "another_id", layout: {} };
    expect(semanticHash(shuffled)).toBe(semanticHash(bp));
  });

  it("semanticHash changes when anything semantic changes", () => {
    const bp = crowd();
    const first = Object.values(bp.nodes).find((n) => n.type === "page");
    if (!first) throw new Error("no page");
    const base = semanticHash(bp);
    expect(semanticHash(updateNode(bp, first.id, { name: "Renamed" }))).not.toBe(base);
    expect(semanticHash({ ...bp, name: "Other" })).not.toBe(base);
    expect(semanticHash({ ...bp, network: { ...bp.network, chainId: "other-1" } })).not.toBe(base);
    const edgeId = Object.keys(bp.edges)[0] as string;
    const fewer = { ...bp, edges: Object.fromEntries(Object.entries(bp.edges).filter(([id]) => id !== edgeId)) };
    expect(semanticHash(fewer)).not.toBe(base);
  });
});

describe("calculateBlueprintDiff", () => {
  it("is empty for identical blueprints and for pure moves", () => {
    const bp = crowd();
    expect(calculateBlueprintDiff(bp, bp).isEmpty).toBe(true);
    const id = Object.keys(bp.nodes)[0] as string;
    const moved = moveNode(bp, id, { x: 9999, y: 9999 });
    const diff = calculateBlueprintDiff(bp, moved);
    expect(diff.isEmpty).toBe(true);
    expect(diff.moved).toEqual([id]);
  });

  it("reports added, removed and changed nodes and edges in plain language", () => {
    const { bp, ids } = setup();
    const withPage = add(bp, ids, { type: "page", name: "Home", props: { route: "/", title: "Home" } });
    const withComp = add(withPage.bp, ids, { type: "component", name: "Hero" });
    const result = applyBlueprintPatch(
      withComp.bp,
      {
        ops: [
          { op: "createEdge", type: "renders", source: withPage.id, target: withComp.id },
          { op: "updateNode", id: withPage.id, props: { title: "Welcome" } },
          { op: "renameBlueprint", name: "Shop" },
        ],
      },
      { ids },
    );
    if (!result.ok) throw result.error;
    const lines = summarizeDiff(result.diff, result.blueprint, withComp.bp);
    expect(lines).toContain('Rename project to "Shop"');
    expect(lines).toContain('Change Page "Home": props.title');
    expect(lines).toContain('Connect "Home" renders "Hero"');

    const back = calculateBlueprintDiff(result.blueprint, withComp.bp);
    const undo = summarizeDiff(back, withComp.bp, result.blueprint);
    expect(undo).toContain('Disconnect "Home" renders "Hero"');

    const removal = calculateBlueprintDiff(withComp.bp, bp);
    expect(removal.nodes.removed.map((n) => n.name).sort()).toEqual(["Hero", "Home"]);
  });
});

describe("save and load", () => {
  it("round-trips and is stable: serialize(parse(serialize(x))) is identical", () => {
    const bp = crowd();
    const text = serializeBlueprint(bp);
    expect(text.endsWith("\n")).toBe(true);
    expect(parseBlueprint(text)).toEqual(bp);
    expect(serializeBlueprint(parseBlueprint(text))).toBe(text);
  });

  it("accepts already-parsed objects", () => {
    const bp = crowd();
    expect(parseBlueprint(JSON.parse(JSON.stringify(bp)))).toEqual(bp);
  });

  it("refuses blueprints from a newer PilotStudio, with a useful message", () => {
    const raw = { ...JSON.parse(serializeBlueprint(crowd())), schemaVersion: SCHEMA_VERSION + 1 };
    expect(codeOf(() => parseBlueprint(raw))).toBe("UNSUPPORTED_VERSION");
    try {
      parseBlueprint(raw);
    } catch (e) {
      expect((e as Error).message).toContain("Update PilotStudio");
    }
  });

  it("refuses malformed input", () => {
    expect(codeOf(() => parseBlueprint("{not json"))).toBe("SCHEMA_INVALID");
    expect(codeOf(() => parseBlueprint("[]"))).toBe("SCHEMA_INVALID");
    expect(codeOf(() => parseBlueprint(null))).toBe("SCHEMA_INVALID");
    expect(codeOf(() => parseBlueprint({ nodes: {} }))).toBe("SCHEMA_INVALID");
    expect(codeOf(() => parseBlueprint({ schemaVersion: 0 }))).toBe("SCHEMA_INVALID");
    expect(codeOf(() => parseBlueprint({ schemaVersion: 1.5 }))).toBe("SCHEMA_INVALID");
    const withExtra = { ...JSON.parse(serializeBlueprint(crowd())), surprise: true };
    expect(codeOf(() => parseBlueprint(withExtra))).toBe("SCHEMA_INVALID");
  });

  it("migrateBlueprint leaves a current-version blueprint as it is", () => {
    const raw = JSON.parse(serializeBlueprint(crowd())) as Record<string, unknown>;
    expect(migrateBlueprint(raw)).toEqual(raw);
  });
});
