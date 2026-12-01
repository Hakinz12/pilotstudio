import { describe, expect, it } from "vitest";
import {
  BlueprintError,
  checkConnection,
  createEdge,
  createNode,
  deleteEdge,
  deleteNode,
  getApplication,
  moveNode,
  semanticHash,
  updateEdge,
  updateNode,
  validateBlueprint,
} from "../src/index.js";
import { add, setup, thrown } from "./helpers.js";

const code = (e: unknown) => (e instanceof BlueprintError ? e.code : String(e));

describe("createBlueprint", () => {
  it("starts with exactly one valid application node and no problems", () => {
    const { bp } = setup();
    expect(Object.values(bp.nodes).map((n) => n.type)).toEqual(["application"]);
    expect(getApplication(bp).props.title).toBe("Test app");
    const result = validateBlueprint(bp);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe("createNode", () => {
  it("fills defaults, generates unique ids and records the position", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "page", position: { x: 10, y: 20 } });
    const b = add(a.bp, ids, { type: "page" });
    expect(a.id).not.toBe(b.id);
    expect(a.bp.layout[a.id]).toEqual({ x: 10, y: 20 });
    expect(b.bp.layout[b.id]).toBeUndefined();
  });

  it("gives new pages and state nodes distinct default routes and keys", () => {
    const { bp, ids } = setup();
    let current = bp;
    const routes: string[] = [];
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = add(current, ids, { type: "page" });
      const s = add(p.bp, ids, { type: "state" });
      current = s.bp;
      const page = current.nodes[p.id];
      const state = current.nodes[s.id];
      if (page?.type === "page") routes.push(page.props.route);
      if (state?.type === "state") keys.push(state.props.key);
    }
    expect(new Set(routes).size).toBe(3);
    expect(new Set(keys).size).toBe(3);
    expect(validateBlueprint(current).errors).toEqual([]);
  });

  it("allows only one application node", () => {
    const { bp, ids } = setup();
    expect(code(thrown(() => createNode(bp, { type: "application" }, ids)))).toBe("SINGLETON_EXISTS");
  });

  it("rejects invalid props with a readable message", () => {
    const { bp, ids } = setup();
    const error = thrown(() => createNode(bp, { type: "page", props: { route: "Bad Route" } }, ids));
    expect(code(error)).toBe("INVALID_NODE");
    expect((error as BlueprintError).message).toContain("route");
  });

  it("rejects unknown props, lowercase function names and a duplicate explicit id", () => {
    const { bp, ids } = setup();
    expect(code(thrown(() => createNode(bp, { type: "page", props: { nope: 1 } }, ids)))).toBe("INVALID_NODE");
    expect(code(thrown(() => createNode(bp, { type: "realmQuery", props: { functionName: "lower" } }, ids)))).toBe("INVALID_NODE");
    const first = add(bp, ids, { type: "page", id: "page_fixed1" });
    expect(code(thrown(() => createNode(first.bp, { type: "page", id: "page_fixed1" }, ids)))).toBe("DUPLICATE_ID");
  });
});

describe("updateNode", () => {
  it("merges props, removes keys set to undefined, and leaves the input untouched", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page", props: { route: "/a", title: "A" } });
    const before = JSON.stringify(page.bp);
    const renamed = updateNode(page.bp, page.id, { name: "Alpha", props: { title: "Alpha page" } });
    expect(JSON.stringify(page.bp)).toBe(before);
    const node = renamed.nodes[page.id];
    expect(node?.name).toBe("Alpha");
    expect(node?.type === "page" && node.props).toEqual({ route: "/a", title: "Alpha page" });

    const withHome = updateNode(renamed, getApplication(renamed).id, { props: { homePageId: page.id } });
    expect(getApplication(withHome).props.homePageId).toBe(page.id);
    const cleared = updateNode(withHome, getApplication(withHome).id, { props: { homePageId: undefined } });
    expect(getApplication(cleared).props.homePageId).toBeUndefined();
  });

  it("refuses a home page that is not a page, an invalid result, and a missing node", () => {
    const { bp, ids } = setup();
    const comp = add(bp, ids, { type: "component" });
    expect(code(thrown(() => updateNode(comp.bp, getApplication(comp.bp).id, { props: { homePageId: comp.id } })))).toBe("UNKNOWN_REF");
    expect(code(thrown(() => updateNode(comp.bp, comp.id, { props: { kind: "teleporter" } })))).toBe("INVALID_NODE");
    expect(code(thrown(() => updateNode(bp, "page_missing", { name: "x" })))).toBe("NODE_NOT_FOUND");
  });
});

describe("deleteNode", () => {
  it("removes the node, its edges and its position, and clears the home page", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page", position: { x: 1, y: 2 } });
    const comp = add(page.bp, ids, { type: "component" });
    const edge = createEdge(comp.bp, { type: "renders", source: page.id, target: comp.id }, ids);
    const home = updateNode(edge.blueprint, getApplication(edge.blueprint).id, { props: { homePageId: page.id } });

    const after = deleteNode(home, page.id);
    expect(after.nodes[page.id]).toBeUndefined();
    expect(Object.keys(after.edges)).toEqual([]);
    expect(after.layout[page.id]).toBeUndefined();
    expect(getApplication(after).props.homePageId).toBeUndefined();
    expect(after.nodes[comp.id]).toBeDefined();
    expect(validateBlueprint(after).errors).toEqual([]);
  });

  it("cannot delete the application or a missing node", () => {
    const { bp } = setup();
    expect(code(thrown(() => deleteNode(bp, getApplication(bp).id)))).toBe("CANNOT_DELETE_APPLICATION");
    expect(code(thrown(() => deleteNode(bp, "page_missing")))).toBe("NODE_NOT_FOUND");
  });
});

describe("edges", () => {
  function twoNodes() {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page" });
    const comp = add(page.bp, ids, { type: "component" });
    return { bp: comp.bp, ids, page: page.id, comp: comp.id };
  }

  it("creates a valid edge and rejects each kind of bad one", () => {
    const { bp, ids, page, comp } = twoNodes();
    const { blueprint } = createEdge(bp, { type: "renders", source: page, target: comp }, ids);
    expect(Object.keys(blueprint.edges)).toHaveLength(1);

    expect(code(thrown(() => createEdge(blueprint, { type: "renders", source: page, target: comp }, ids)))).toBe("DUPLICATE_EDGE");
    expect(code(thrown(() => createEdge(blueprint, { type: "renders", source: comp, target: page }, ids)))).toBe("INVALID_CONNECTION");
    expect(code(thrown(() => createEdge(blueprint, { type: "renders", source: comp, target: comp }, ids)))).toBe("SELF_LOOP");
    expect(code(thrown(() => createEdge(blueprint, { type: "renders", source: comp, target: "page_nowhere" }, ids)))).toBe("NODE_NOT_FOUND");
    expect(code(thrown(() => createEdge(blueprint, { type: "submitsTo", source: page, target: comp }, ids)))).toBe("INVALID_CONNECTION");
  });

  it("prevents render cycles", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "component", name: "A" });
    const b = add(a.bp, ids, { type: "component", name: "B" });
    const c = add(b.bp, ids, { type: "component", name: "C" });
    let current = createEdge(c.bp, { type: "renders", source: a.id, target: b.id }, ids).blueprint;
    current = createEdge(current, { type: "renders", source: b.id, target: c.id }, ids).blueprint;
    const error = thrown(() => createEdge(current, { type: "renders", source: c.id, target: a.id }, ids));
    expect(code(error)).toBe("RENDER_CYCLE");
    expect((error as BlueprintError).message).toContain("C");
  });

  it("checkConnection reports instead of throwing, for the canvas to use while dragging", () => {
    const { bp, page, comp } = twoNodes();
    expect(checkConnection(bp, "renders", page, comp)).toEqual({ ok: true });
    const bad = checkConnection(bp, "renders", comp, page);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain("cannot connect");
  });

  it("updates and deletes edges", () => {
    const { bp, ids, page, comp } = twoNodes();
    const { blueprint, edge } = createEdge(bp, { type: "renders", source: page, target: comp }, ids);
    const labelled = updateEdge(blueprint, edge.id, { props: { label: "shows" } });
    expect(labelled.edges[edge.id]?.props.label).toBe("shows");
    const gone = deleteEdge(labelled, edge.id);
    expect(Object.keys(gone.edges)).toHaveLength(0);
    expect(code(thrown(() => deleteEdge(gone, edge.id)))).toBe("EDGE_NOT_FOUND");
    expect(code(thrown(() => updateEdge(gone, edge.id, { props: {} })))).toBe("EDGE_NOT_FOUND");
  });
});

describe("moveNode", () => {
  it("changes the layout but not the semantic hash", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page" });
    const moved = moveNode(page.bp, page.id, { x: 500, y: -40 });
    expect(moved.layout[page.id]).toEqual({ x: 500, y: -40 });
    expect(semanticHash(moved)).toBe(semanticHash(page.bp));
  });

  it("rejects non-finite positions and missing nodes", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page" });
    expect(code(thrown(() => moveNode(page.bp, page.id, { x: Number.NaN, y: 0 })))).toBe("INVALID_NODE");
    expect(code(thrown(() => moveNode(bp, "page_missing", { x: 0, y: 0 })))).toBe("NODE_NOT_FOUND");
  });
});
