import { describe, expect, it } from "vitest";
import { applyBlueprintPatch, nodesOfType, sequentialIds } from "@pilotstudio/blueprint";
import { compileBlueprint } from "../src/index.js";
import { crowdfund } from "./helpers.js";

describe("app look", () => {
  const appNode = nodesOfType(crowdfund(), "application")[0]!;
  const patchProps = (props: Record<string, unknown>) =>
    applyBlueprintPatch(crowdfund(), { ops: [{ op: "updateNode", id: appNode.id, props }] }, { ids: sequentialIds() });

  it("is empty until the author sets one", () => {
    const r = compileBlueprint(crowdfund());
    expect(r.ok && r.app.look).toEqual({});
  });

  it("carries accent, tagline and logo to the compiled app", () => {
    const patched = patchProps({ accent: "#f472b6", tagline: "Back ideas", logo: "🚀" });
    if (!patched.ok) throw patched.error;
    const r = compileBlueprint(patched.blueprint);
    expect(r.ok && r.app.look).toEqual({ accent: "#f472b6", tagline: "Back ideas", logo: "🚀" });
  });

  it("rejects an accent that is not a hex colour", () => {
    expect(patchProps({ accent: "red" }).ok).toBe(false);
    expect(patchProps({ logo: "far too long a logo" }).ok).toBe(false);
  });
});
