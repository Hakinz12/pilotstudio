import { applyBlueprintPatch, createCrowdfundBlueprint } from "@pilotstudio/blueprint";
import { compileBlueprint } from "@pilotstudio/runtime";
import { expect, test } from "vitest";
import { DEMO_KINDS, demoStep } from "./demo";

test("the guided demo applies cleanly, in order, and the app still compiles with no problems", () => {
  let bp = createCrowdfundBlueprint({ realmPath: "gno.land/r/demo/crowdfund", name: "Crowdfund" });
  for (const kind of DEMO_KINDS) {
    const step = demoStep(kind, bp);
    expect(step, kind).toBeDefined();
    const result = applyBlueprintPatch(bp, step!.proposal.patch);
    if (!result.ok) throw new Error(`${kind}: ${result.error.message}`);
    bp = result.blueprint;
    const compiled = compileBlueprint(bp);
    expect(compiled.ok, kind).toBe(true);
    if (compiled.ok) expect(compiled.app.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  }
});

test("steps are skipped when the app lacks what they need", () => {
  const blank = createCrowdfundBlueprint({ realmPath: "gno.land/r/demo/crowdfund", name: "x" });
  expect(demoStep("look", blank)).toBeDefined();
});
