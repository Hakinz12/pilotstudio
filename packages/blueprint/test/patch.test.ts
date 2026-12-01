import { describe, expect, it } from "vitest";
import {
  applyBlueprintPatch,
  getApplication,
  nodesOfType,
  parsePatch,
  BlueprintError,
  validateBlueprint,
  type Blueprint,
} from "../src/index.js";
import { setup } from "./helpers.js";

function ok(result: ReturnType<typeof applyBlueprintPatch>) {
  if (!result.ok) throw result.error;
  return result;
}
function failed(result: ReturnType<typeof applyBlueprintPatch>) {
  if (result.ok) throw new Error("expected the patch to fail");
  return result;
}

describe("parsePatch", () => {
  it("rejects unknown operations, empty patches, too many operations and stray fields", () => {
    const bad: unknown[] = [
      { ops: [] },
      { ops: [{ op: "setNetwork", chainId: "gnoland-1" }] },
      { ops: [{ op: "deleteNode", id: "page_a", force: true }] },
      { ops: Array.from({ length: 101 }, () => ({ op: "deleteNode", id: "page_a" })) },
      { ops: [{ op: "createNode", type: "teleporter" }] },
      { ops: [{ op: "createNode", ref: "home", type: "page" }] },
      "not an object",
      null,
    ];
    for (const input of bad) {
      let code = "";
      try {
        parsePatch(input);
      } catch (e) {
        code = e instanceof BlueprintError ? e.code : String(e);
      }
      expect(code, JSON.stringify(input)?.slice(0, 60)).toBe("PATCH_INVALID");
    }
  });

  it("accepts a well-formed patch", () => {
    expect(
      parsePatch({ ops: [{ op: "createNode", ref: "$p", type: "page", props: { route: "/x", title: "X" } }] }).ops,
    ).toHaveLength(1);
  });
});

describe("applyBlueprintPatch", () => {
  it("creates nodes and edges that refer to each other by $ref, and reports the ids", () => {
    const { bp, ids } = setup();
    const result = ok(
      applyBlueprintPatch(
        bp,
        {
          ops: [
            { op: "createNode", ref: "$home", type: "page", props: { route: "/", title: "Home" } },
            { op: "createNode", ref: "$btn", type: "component", props: { kind: "button", label: "Go" } },
            { op: "createEdge", ref: "$link", type: "renders", source: "$home", target: "$btn" },
            { op: "updateNode", id: getApplication(bp).id, props: { homePageId: "$home" } },
          ],
        },
        { ids },
      ),
    );
    expect(Object.keys(result.created).sort()).toEqual(["$btn", "$home", "$link"]);
    const homeId = result.created["$home"] as string;
    expect(result.blueprint.nodes[homeId]?.type).toBe("page");
    expect(getApplication(result.blueprint).props.homePageId).toBe(homeId);
    expect(result.diff.nodes.added.map((n) => n.type).sort()).toEqual(["component", "page"]);
    expect(result.diff.edges.added).toHaveLength(1);
    expect(result.diff.isEmpty).toBe(false);
    expect(result.validation.valid).toBe(true);
  });

  it("is atomic: a failing operation leaves the original untouched and names the operation", () => {
    const { bp, ids } = setup();
    const snapshot = JSON.stringify(bp);
    const result = failed(
      applyBlueprintPatch(
        bp,
        {
          ops: [
            { op: "createNode", ref: "$page", type: "page", props: { route: "/", title: "Home" } },
            { op: "createNode", ref: "$form", type: "form" },
            { op: "createEdge", type: "renders", source: "$form", target: "$page" },
          ],
        },
        { ids },
      ),
    );
    expect(result.error.code).toBe("INVALID_CONNECTION");
    expect(result.opIndex).toBe(2);
    expect(result.error.message).toContain("Operation 3");
    expect(JSON.stringify(bp)).toBe(snapshot);
  });

  it("rejects unknown and duplicated refs", () => {
    const { bp, ids } = setup();
    const unknown = failed(applyBlueprintPatch(bp, { ops: [{ op: "deleteNode", id: "$ghost" }] }, { ids }));
    expect(unknown.error.code).toBe("UNKNOWN_REF");
    const dupe = failed(
      applyBlueprintPatch(
        bp,
        {
          ops: [
            { op: "createNode", ref: "$a", type: "component" },
            { op: "createNode", ref: "$a", type: "component" },
          ],
        },
        { ids },
      ),
    );
    expect(dupe.error.code).toBe("DUPLICATE_ID");
  });

  it("refuses a patch that would introduce a validation error, even though each operation is individually valid", () => {
    const { bp, ids } = setup();
    const result = failed(
      applyBlueprintPatch(
        bp,
        {
          ops: [
            { op: "createNode", ref: "$form", type: "form", props: { fields: [{ name: "x", label: "X", kind: "text", required: true }] } },
            {
              op: "createNode",
              ref: "$act",
              type: "realmAction",
              props: { functionName: "Save", params: [{ name: "title", type: "string" }] },
            },
            { op: "createEdge", type: "submitsTo", source: "$form", target: "$act" },
          ],
        },
        { ids },
      ),
    );
    expect(result.error.code).toBe("PATCH_RESULT_INVALID");
    expect(result.error.message).toContain('"title"');
  });

  it("does not let errors that were already there block an unrelated patch", () => {
    const { bp, ids } = setup();
    const broken: Blueprint = JSON.parse(JSON.stringify(bp));
    broken.nodes["page_dup1"] = { id: "page_dup1", type: "page", name: "A", props: { route: "/same", title: "A" } };
    broken.nodes["page_dup2"] = { id: "page_dup2", type: "page", name: "B", props: { route: "/same", title: "B" } };
    expect(validateBlueprint(broken).errors.map((e) => e.code)).toContain("DUPLICATE_ROUTE");

    const unrelated = ok(applyBlueprintPatch(broken, { ops: [{ op: "renameBlueprint", name: "Renamed" }] }, { ids }));
    expect(unrelated.blueprint.name).toBe("Renamed");

    const strict = failed(applyBlueprintPatch(broken, { ops: [{ op: "renameBlueprint", name: "Renamed" }] }, { ids, requireValid: true }));
    expect(strict.error.code).toBe("PATCH_RESULT_INVALID");
  });

  it("supports updating, moving and deleting in one patch", () => {
    const { bp, ids } = setup();
    const created = ok(
      applyBlueprintPatch(bp, { ops: [{ op: "createNode", ref: "$p", type: "page", props: { route: "/a", title: "A" } }] }, { ids }),
    );
    const pageId = created.created["$p"] as string;
    const next = ok(
      applyBlueprintPatch(
        created.blueprint,
        {
          ops: [
            { op: "updateNode", id: pageId, name: "Alpha", props: { title: "Alpha" } },
            { op: "moveNode", id: pageId, position: { x: 5, y: 6 } },
          ],
        },
        { ids },
      ),
    );
    expect(nodesOfType(next.blueprint, "page")[0]?.name).toBe("Alpha");
    expect(next.diff.nodes.changed[0]?.changedFields).toEqual(["name", "props.title"]);
    expect(next.diff.moved).toEqual([pageId]);

    const removed = ok(applyBlueprintPatch(next.blueprint, { ops: [{ op: "deleteNode", id: pageId }] }, { ids }));
    expect(nodesOfType(removed.blueprint, "page")).toHaveLength(0);
  });

  it("turns malformed patches into a failed result rather than a thrown error", () => {
    const { bp } = setup();
    const result = failed(applyBlueprintPatch(bp, { ops: [{ op: "setNetwork" }] }));
    expect(result.error.code).toBe("PATCH_INVALID");
  });

  it("cannot change the network or delete the application", () => {
    const { bp } = setup();
    const del = failed(applyBlueprintPatch(bp, { ops: [{ op: "deleteNode", id: getApplication(bp).id }] }));
    expect(del.error.code).toBe("CANNOT_DELETE_APPLICATION");
    const props = failed(applyBlueprintPatch(bp, { ops: [{ op: "updateNode", id: getApplication(bp).id, props: { network: "x" } }] }));
    expect(props.error.code).toBe("INVALID_NODE");
  });
});
