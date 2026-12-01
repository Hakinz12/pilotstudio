import { describe, expect, it } from "vitest";
import {
  createCrowdfundBlueprint,
  createEdge,
  createNode,
  getApplication,
  nodesOfType,
  sequentialIds,
  updateNode,
  validateBlueprint,
  type Blueprint,
} from "../src/index.js";
import { add, codes, setup } from "./helpers.js";

const clone = (bp: Blueprint): Blueprint => JSON.parse(JSON.stringify(bp)) as Blueprint;

function find<T extends "page" | "form" | "realmAction" | "realmQuery" | "component">(bp: Blueprint, type: T, pick: (n: ReturnType<typeof nodesOfType<T>>[number]) => boolean) {
  const node = nodesOfType(bp, type).find(pick);
  if (!node) throw new Error(`no ${type} found`);
  return node;
}

describe("validateBlueprint: structure", () => {
  it("reports garbage input as a schema error instead of throwing", () => {
    for (const input of [null, 42, "text", [], {}, { schemaVersion: 1 }]) {
      const result = validateBlueprint(input);
      expect(result.valid).toBe(false);
      expect(codes(result.errors)).toContain("SCHEMA_INVALID");
    }
  });

  it("catches problems introduced by hand-editing blueprint.json", () => {
    const base = createCrowdfundBlueprint({ ids: sequentialIds() });

    const dangling = clone(base);
    const firstEdge = Object.values(dangling.edges)[0];
    if (!firstEdge) throw new Error("no edges");
    dangling.edges[firstEdge.id] = { ...firstEdge, target: "page_nowhere" };
    expect(codes(validateBlueprint(dangling).errors)).toContain("DANGLING_EDGE");

    const mismatch = clone(base);
    const [someId] = Object.keys(mismatch.nodes);
    const someNode = someId ? mismatch.nodes[someId] : undefined;
    if (!someId || !someNode) throw new Error("no nodes");
    delete mismatch.nodes[someId];
    mismatch.nodes["page_zzzz"] = someNode;
    expect(codes(validateBlueprint(mismatch).errors)).toContain("KEY_MISMATCH");

    const twoApps = clone(base);
    twoApps.nodes["app_extra"] = { id: "app_extra", type: "application", name: "Second", props: { title: "Second" } };
    expect(codes(validateBlueprint(twoApps).errors)).toContain("MULTIPLE_APPLICATIONS");

    const noApp = clone(base);
    const appId = getApplication(noApp).id;
    delete noApp.nodes[appId];
    expect(codes(validateBlueprint(noApp).errors)).toContain("NO_APPLICATION");

    const badConnection = clone(base);
    badConnection.edges["edge_bad1"] = { id: "edge_bad1", type: "submitsTo", source: appId, target: appId, props: {} };
    expect(codes(validateBlueprint(badConnection).errors)).toContain("SELF_LOOP");
  });

  it("catches render cycles that bypassed the operations", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "component", name: "A" });
    const b = add(a.bp, ids, { type: "component", name: "B" });
    let current = createEdge(b.bp, { type: "renders", source: a.id, target: b.id }, ids).blueprint;
    current = clone(current);
    current.edges["edge_loop"] = { id: "edge_loop", type: "renders", source: b.id, target: a.id, props: {} };
    const result = validateBlueprint(current);
    expect(codes(result.errors)).toContain("RENDER_CYCLE");
    expect(result.errors.find((e) => e.code === "RENDER_CYCLE")?.message).toMatch(/A → B → A|B → A → B/);
  });

  it("flags duplicate edges and invalid connections in hand-edited data", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page" });
    const comp = add(page.bp, ids, { type: "component" });
    const withEdge = createEdge(comp.bp, { type: "renders", source: page.id, target: comp.id }, ids).blueprint;
    const edited = clone(withEdge);
    edited.edges["edge_dupe"] = { id: "edge_dupe", type: "renders", source: page.id, target: comp.id, props: {} };
    edited.edges["edge_wrong"] = { id: "edge_wrong", type: "submitsTo", source: page.id, target: comp.id, props: {} };
    const found = codes(validateBlueprint(edited).errors);
    expect(found).toContain("DUPLICATE_EDGE");
    expect(found).toContain("INVALID_CONNECTION");
  });
});

describe("validateBlueprint: pages", () => {
  it("rejects two pages with the same route, including parameter-name variants", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "page", props: { route: "/item/:id", title: "A" } });
    const b = add(a.bp, ids, { type: "page", props: { route: "/item/:slug", title: "B" } });
    expect(codes(validateBlueprint(b.bp).errors)).toContain("DUPLICATE_ROUTE");
  });

  it("warns about a missing home page and about unreachable pages", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "page", props: { route: "/", title: "Home" } });
    const b = add(a.bp, ids, { type: "page", props: { route: "/lonely", title: "Lonely" } });
    let result = validateBlueprint(b.bp);
    expect(codes(result.warnings)).toContain("NO_HOME_PAGE");
    expect(codes(result.warnings)).toContain("UNREACHABLE_PAGE");
    expect(result.warnings.find((w) => w.code === "UNREACHABLE_PAGE")?.nodeId).toBe(b.id);

    const homed = updateNode(b.bp, getApplication(b.bp).id, { props: { homePageId: a.id } });
    result = validateBlueprint(homed);
    expect(codes(result.warnings)).not.toContain("NO_HOME_PAGE");
    expect(codes(result.warnings)).toContain("UNREACHABLE_PAGE");

    const nav = add(homed, ids, { type: "navigation" });
    const linked = createEdge(nav.bp, { type: "navigatesTo", source: nav.id, target: b.id }, ids).blueprint;
    const rendered = createEdge(linked, { type: "renders", source: a.id, target: nav.id }, ids).blueprint;
    expect(codes(validateBlueprint(rendered).warnings)).not.toContain("UNREACHABLE_PAGE");
  });

  it("errors when the home page is not a page", () => {
    const { bp, ids } = setup();
    const comp = add(bp, ids, { type: "component" });
    const bad = clone(comp.bp);
    const app = getApplication(bad);
    bad.nodes[app.id] = { ...app, props: { title: app.props.title, homePageId: comp.id } };
    expect(codes(validateBlueprint(bad).errors)).toContain("INVALID_HOME_PAGE");
  });
});

describe("validateBlueprint: forms and realm calls", () => {
  const crowd = () => createCrowdfundBlueprint({ ids: sequentialIds() });

  it("requires a form field for every action parameter", () => {
    const bp = crowd();
    const form = find(bp, "form", (f) => f.name === "Contribute");
    const broken = updateNode(bp, form.id, { props: { fields: form.props.fields.filter((f) => f.name !== "id") } });
    const result = validateBlueprint(broken);
    const issue = result.errors.find((e) => e.code === "FORM_PARAM_MISSING");
    expect(issue?.nodeId).toBe(form.id);
    expect(issue?.ref).toBe("id");
    expect(issue?.message).toContain('"id"');
  });

  it("checks the send-from field names a GNOT field in the submitting form", () => {
    const bp = crowd();
    const action = find(bp, "realmAction", (a) => a.props.functionName === "Contribute");
    const broken = updateNode(bp, action.id, { props: { sendFromField: "nope" } });
    expect(codes(validateBlueprint(broken).errors)).toContain("SEND_FIELD_INVALID");
  });

  it("warns about extra fields and field/parameter type mismatches", () => {
    const bp = crowd();
    const form = find(bp, "form", (f) => f.name === "New campaign");
    const fields = form.props.fields.map((f) => (f.name === "goal" ? { ...f, kind: "text" as const } : f));
    fields.push({ name: "bonus", label: "Bonus", kind: "text" as const, required: false });
    const result = validateBlueprint(updateNode(bp, form.id, { props: { fields } }));
    expect(codes(result.warnings)).toContain("FIELD_TYPE_MISMATCH");
    expect(codes(result.warnings)).toContain("FORM_EXTRA_FIELD");
    expect(result.valid).toBe(true);
  });

  it("flags duplicate fields and parameters, and a form with two submit targets", () => {
    const { bp, ids } = setup();
    const form = add(bp, ids, {
      type: "form",
      props: {
        fields: [
          { name: "a", label: "A", kind: "text", required: true },
          { name: "a", label: "A again", kind: "text", required: true },
        ],
      },
    });
    const act1 = add(form.bp, ids, {
      type: "realmAction",
      props: { params: [{ name: "p", type: "string" }, { name: "p", type: "string" }] },
    });
    const act2 = add(act1.bp, ids, { type: "realmAction", props: { functionName: "Other" } });
    let current = createEdge(act2.bp, { type: "submitsTo", source: form.id, target: act1.id }, ids).blueprint;
    expect(codes(validateBlueprint(current).errors)).toEqual(expect.arrayContaining(["DUPLICATE_FIELD", "DUPLICATE_PARAM"]));
    current = createEdge(current, { type: "submitsTo", source: form.id, target: act2.id }, ids).blueprint;
    expect(codes(validateBlueprint(current).errors)).toContain("MULTIPLE_SUBMIT_TARGETS");
  });

  it("warns when a form submits nowhere", () => {
    const { bp, ids } = setup();
    const form = add(bp, ids, { type: "form" });
    expect(codes(validateBlueprint(form.bp).warnings)).toContain("FORM_NO_SUBMIT");
  });

  it("requires render queries to call Render", () => {
    const { bp, ids } = setup();
    const q = add(bp, ids, { type: "realmQuery", props: { functionName: "ListJSON", resultKind: "render" } });
    expect(codes(validateBlueprint(q.bp).errors)).toContain("RENDER_QUERY_FUNCTION");
  });

  it("warns when a route parameter that feeds a call is renamed away", () => {
    const bp = crowd();
    const detail = find(bp, "page", (p) => p.props.route === "/campaign/:id");
    const result = validateBlueprint(updateNode(bp, detail.id, { props: { route: "/campaign/:slug" } }));
    expect(codes(result.warnings)).toContain("ACTION_PARAM_UNBOUND");
    expect(codes(result.warnings)).toContain("QUERY_PARAM_UNBOUND");
    expect(result.valid).toBe(true);
  });

  it("rejects two state nodes sharing a key", () => {
    const { bp, ids } = setup();
    const a = add(bp, ids, { type: "state", props: { key: "count" } });
    const b = add(a.bp, ids, { type: "state", props: { key: "count" } });
    expect(codes(validateBlueprint(b.bp).errors)).toContain("DUPLICATE_STATE_KEY");
  });
});

describe("validateBlueprint: conditions, displays, wallet, network", () => {
  it("requires a comparison value and warns about conditions with no branch", () => {
    const { bp, ids } = setup();
    const cond = add(bp, ids, { type: "condition", props: { left: "x.y", op: "eq" } });
    const result = validateBlueprint(cond.bp);
    expect(codes(result.errors)).toContain("CONDITION_MISSING_OPERAND");
    expect(codes(result.warnings)).toContain("CONDITION_NO_BRANCH");
    const fixed = updateNode(cond.bp, cond.id, { props: { right: 1 } });
    expect(codes(validateBlueprint(fixed).errors)).not.toContain("CONDITION_MISSING_OPERAND");
  });

  it("warns about a display with nothing to read", () => {
    const { bp, ids } = setup();
    const d = add(bp, ids, { type: "dataDisplay" });
    expect(codes(validateBlueprint(d.bp).warnings)).toContain("DISPLAY_NO_SOURCE");
  });

  it("warns about an action reachable without a wallet, and clears it once guarded", () => {
    const { bp, ids } = setup();
    const page = add(bp, ids, { type: "page", props: { route: "/", title: "Home" } });
    const btn = add(page.bp, ids, { type: "component", props: { kind: "button" } });
    const act = add(btn.bp, ids, { type: "realmAction", props: { functionName: "Increment" } });
    let current = createEdge(act.bp, { type: "renders", source: page.id, target: btn.id }, ids).blueprint;
    current = createEdge(current, { type: "invokes", source: btn.id, target: act.id }, ids).blueprint;
    let result = validateBlueprint(current);
    expect(codes(result.warnings)).toContain("ACTION_WITHOUT_WALLET");
    expect(codes(result.warnings)).toContain("NO_WALLET_NODE");

    const wallet = add(current, ids, { type: "wallet" });
    const guarded = createEdge(wallet.bp, { type: "requiresWallet", source: act.id, target: wallet.id }, ids).blueprint;
    result = validateBlueprint(guarded);
    expect(codes(result.warnings)).not.toContain("ACTION_WITHOUT_WALLET");
    expect(codes(result.warnings)).not.toContain("NO_WALLET_NODE");
  });

  it("warns about mainnet", () => {
    const { bp } = setup();
    const mainnet = { ...bp, network: { chainId: "gnoland-1", rpcUrl: "https://rpc.gno.land:443" } };
    expect(codes(validateBlueprint(mainnet).warnings)).toContain("MAINNET_NETWORK");
  });
});

describe("operations never produce a structurally broken blueprint", () => {
  // Seeded pseudo-random sequences of operations; each either throws a BlueprintError or keeps the invariants.
  function mulberry32(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const STRUCTURAL = new Set([
    "SCHEMA_INVALID", "KEY_MISMATCH", "DANGLING_EDGE", "SELF_LOOP", "INVALID_CONNECTION", "DUPLICATE_EDGE",
    "RENDER_CYCLE", "NO_APPLICATION", "MULTIPLE_APPLICATIONS", "INVALID_HOME_PAGE", "DUPLICATE_ROUTE", "DUPLICATE_STATE_KEY",
  ]);

  it("holds over 5 seeds of 300 random operations", async () => {
    const lib = await import("../src/index.js");
    for (let seed = 1; seed <= 5; seed++) {
      const rand = mulberry32(seed);
      const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T;
      const ids = lib.sequentialIds();
      let bp = lib.createBlueprint({ name: "Fuzz", ids });
      let accepted = 0;
      for (let i = 0; i < 300; i++) {
        const nodeIds = Object.keys(bp.nodes);
        const edgeIds = Object.keys(bp.edges);
        try {
          const roll = rand();
          if (roll < 0.3) bp = lib.createNode(bp, { type: pick(lib.NODE_TYPES) }, ids).blueprint;
          else if (roll < 0.7) bp = lib.createEdge(bp, { type: pick(lib.EDGE_TYPES), source: pick(nodeIds), target: pick(nodeIds) }, ids).blueprint;
          else if (roll < 0.8 && edgeIds.length) bp = lib.deleteEdge(bp, pick(edgeIds));
          else if (roll < 0.9) bp = lib.deleteNode(bp, pick(nodeIds));
          else bp = lib.moveNode(bp, pick(nodeIds), { x: rand() * 1000, y: rand() * 1000 });
          accepted++;
        } catch (error) {
          expect(error).toBeInstanceOf(lib.BlueprintError);
        }
        const structural = lib.validateBlueprint(bp).errors.filter((e) => STRUCTURAL.has(e.code));
        expect(structural, `seed ${seed} step ${i}`).toEqual([]);
      }
      expect(accepted).toBeGreaterThan(50);
      expect(Object.values(bp.nodes).filter((n) => n.type === "application")).toHaveLength(1);
    }
  });
});

void createNode;
