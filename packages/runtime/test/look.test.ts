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

describe("app design", () => {
  const appNode = nodesOfType(crowdfund(), "application")[0]!;
  const withDesign = (props: Record<string, unknown>) => {
    const r = applyBlueprintPatch(crowdfund(), { ops: [{ op: "updateNode", id: appNode.id, props }] }, { ids: sequentialIds() });
    if (!r.ok) throw r.error;
    return r.blueprint;
  };

  it("carries theme, font, corners and width to the compiled app", () => {
    const r = compileBlueprint(withDesign({ theme: "midnight", font: "serif", radius: "round", width: "wide" }));
    expect(r.ok && r.app.look).toEqual({ theme: "midnight", font: "serif", radius: "round", width: "wide" });
  });

  it("rejects values outside the design choices", () => {
    const bad = (props: Record<string, unknown>) =>
      applyBlueprintPatch(crowdfund(), { ops: [{ op: "updateNode", id: appNode.id, props }] }, { ids: sequentialIds() }).ok;
    expect(bad({ theme: "neon" })).toBe(false);
    expect(bad({ font: "comic" })).toBe(false);
    expect(bad({ width: "huge" })).toBe(false);
  });

  it("compiles hero, image and callout blocks, and refuses a picture that is not https", () => {
    const bp = crowdfund();
    const home = nodesOfType(bp, "page").find((p) => p.props.route === "/")!;
    const create = nodesOfType(bp, "page").find((p) => p.props.route === "/create")!;
    const make = (image: string) =>
      applyBlueprintPatch(
        bp,
        {
          ops: [
            { op: "createNode", ref: "$hero", type: "component", name: "Hero", props: { kind: "hero", label: "Fund the next big thing", body: "All or nothing.", image, cta: "Start a campaign" } },
            { op: "createNode", ref: "$pic", type: "component", name: "Picture", props: { kind: "image", label: "Team photo", image: "https://example.com/team.png" } },
            { op: "createNode", ref: "$note", type: "component", name: "Note", props: { kind: "callout", label: "Heads up", body: "Funds return if the goal is missed.", tone: "warning" } },
            { op: "createEdge", type: "renders", source: home.id, target: "$hero", props: { order: 0 } },
            { op: "createEdge", type: "navigatesTo", source: "$hero", target: create.id, props: {} },
            { op: "createEdge", type: "renders", source: home.id, target: "$pic", props: { order: 1 } },
            { op: "createEdge", type: "renders", source: home.id, target: "$note", props: { order: 2 } },
          ],
        },
        { ids: sequentialIds() },
      );
    const ok = make("https://example.com/banner.jpg");
    if (!ok.ok) throw ok.error;
    const r = compileBlueprint(ok.blueprint);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("; "));
    const body = r.app.pages.find((p) => p.route === "/")!.body;
    const [hero, pic, note] = ["hero", "image", "callout"].map((k) => body.find((e) => e.kind === k));
    expect(hero).toMatchObject({ kind: "hero", label: "Fund the next big thing", cta: "Start a campaign", image: "https://example.com/banner.jpg", navigateTo: { route: "/create" } });
    expect(pic).toMatchObject({ kind: "image", label: "Team photo", image: "https://example.com/team.png" });
    expect(note).toMatchObject({ kind: "callout", tone: "warning" });

    expect(make("http://example.com/banner.jpg").ok).toBe(false);
    expect(make('https://example.com/a" onerror="x').ok).toBe(false);
    expect(make("javascript:alert(1)").ok).toBe(false);
  });
});
