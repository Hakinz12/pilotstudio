import { describe, expect, it } from "vitest";
import { applyBlueprintPatch } from "@pilotstudio/blueprint";
import { PROPOSE_TOOL, patchFromToolArgs } from "../src/index.js";
import { aboutProposal, blueprint } from "./helpers.js";

describe("patchFromToolArgs", () => {
  it("converts a flat proposal into a patch", () => {
    const r = patchFromToolArgs(aboutProposal);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.summary).toBe("Add an About page.");
      expect(r.patch.ops).toHaveLength(1);
      expect(r.patch.ops[0]).toMatchObject({ op: "createNode", type: "page", props: { route: "/about" } });
    }
  });

  it("rejects non-object arguments and empty operation lists", () => {
    for (const bad of [null, "x", [], 5, { summary: "s" }, { summary: "s", operations: [] }]) {
      expect(patchFromToolArgs(bad).ok).toBe(false);
    }
  });

  it("reports unknown ops and malformed propsJson without throwing", () => {
    const r = patchFromToolArgs({
      summary: "s",
      operations: [{ op: "explode" }, { op: "createNode", type: "page", propsJson: "{not json" }, { op: "createNode", type: "page", propsJson: "[1]" }, "nope"],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(4);
  });

  it("passes bad property values through to be rejected when the patch is applied", () => {
    const r = patchFromToolArgs({ summary: "s", operations: [{ op: "createNode", type: "page", name: "X", propsJson: '{"route":"About","title":"X"}' }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(applyBlueprintPatch(blueprint(), r.patch).ok).toBe(false);
  });

  it("accepts numbers sent as strings and drops empty fields", () => {
    const r = patchFromToolArgs({
      summary: "s",
      operations: [{ op: "moveNode", id: "page_abc123", x: "10", y: 20.5, name: "" }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.patch.ops[0]).toEqual({ op: "moveNode", id: "page_abc123", position: { x: 10, y: 20.5 } });
  });

  it("truncates a very long summary", () => {
    const r = patchFromToolArgs({ ...aboutProposal, summary: "a".repeat(5000) });
    expect(r.ok && r.summary.length).toBe(500);
  });

  it("declares the tool with required summary and operations", () => {
    expect(PROPOSE_TOOL.parameters["required"]).toEqual(["summary", "operations"]);
  });
});
