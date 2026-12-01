import { describe, expect, it } from "vitest";
import {
  createCrowdfundBlueprint,
  nodesOfType,
  parseBlueprint,
  semanticHash,
  sequentialIds,
  serializeBlueprint,
  validateBlueprint,
} from "../src/index.js";

describe("crowdfund example blueprint", () => {
  it("validates with no errors and no warnings", () => {
    const result = validateBlueprint(createCrowdfundBlueprint());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("has the pages, realm calls and wallet guards the demo needs", () => {
    const bp = createCrowdfundBlueprint();
    expect(nodesOfType(bp, "page").map((p) => p.props.route).sort()).toEqual(["/", "/campaign/:id", "/create"]);
    expect(nodesOfType(bp, "realmAction").map((a) => a.props.functionName).sort()).toEqual([
      "Contribute",
      "CreateCampaign",
      "Refund",
      "Withdraw",
    ]);
    expect(nodesOfType(bp, "realmQuery").map((q) => q.props.functionName).sort()).toEqual(["CampaignJSON", "ListJSON"]);
    expect(nodesOfType(bp, "walletGuard")).toHaveLength(2);
    const contribute = nodesOfType(bp, "realmAction").find((a) => a.props.functionName === "Contribute");
    expect(contribute?.props.sendFromField).toBe("amount");
  });

  it("points every realm call at the realm path it was given", () => {
    const realmPath = "gno.land/r/g1abcdefghijklmnopqrstuvwxyz0123456789ab/crowdfund";
    const bp = createCrowdfundBlueprint({ realmPath });
    const paths = [...nodesOfType(bp, "realmAction"), ...nodesOfType(bp, "realmQuery")].map((n) => n.props.realmPath);
    expect(paths.length).toBe(6);
    expect(new Set(paths)).toEqual(new Set([realmPath]));
  });

  it("is deterministic given a deterministic id generator, and survives a save and load", () => {
    const a = createCrowdfundBlueprint({ ids: sequentialIds() });
    const b = createCrowdfundBlueprint({ ids: sequentialIds() });
    expect(serializeBlueprint(a)).toBe(serializeBlueprint(b));
    const reloaded = parseBlueprint(serializeBlueprint(a));
    expect(reloaded).toEqual(a);
    expect(semanticHash(reloaded)).toBe(semanticHash(a));
    expect(validateBlueprint(reloaded).valid).toBe(true);
  });

  it("gives every node a canvas position", () => {
    const bp = createCrowdfundBlueprint();
    for (const id of Object.keys(bp.nodes)) expect(bp.layout[id], id).toBeDefined();
  });
});
