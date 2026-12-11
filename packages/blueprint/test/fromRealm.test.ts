import { describe, expect, it } from "vitest";
import { blueprintFromRealm, nodesOfType, semanticHash, sequentialIds, validateBlueprint, type RealmFunctionInfo } from "../src/index.js";

const REALM = "gno.land/r/g1abc/crowdfund";
const fn = (name: string, params: [string, string][], crossing: boolean, results: string[] = []): RealmFunctionInfo => ({
  name,
  crossing,
  params: params.map(([n, t]) => ({ name: n, type: t })),
  results,
});

// The same functions that vm/qfuncs reports for the deployed crowdfund realm.
const crowdfund: RealmFunctionInfo[] = [
  fn("CreateCampaign", [["title", "string"], ["description", "string"], ["goal", "int64"], ["durationSecs", "int64"]], true, ["int"]),
  fn("Contribute", [["id", "int"]], true),
  fn("Withdraw", [["id", "int"]], true),
  fn("Refund", [["id", "int"]], true),
  fn("CampaignCount", [], false, ["int"]),
  fn("CampaignJSON", [["id", "int"]], false, ["string"]),
  fn("ListJSON", [], false, ["string"]),
  fn("Render", [["path", "string"]], false, ["string"]),
];

const build = (functions: RealmFunctionInfo[], name?: string) =>
  blueprintFromRealm({ realmPath: REALM, functions, ids: sequentialIds(), ...(name ? { name } : {}) });

describe("blueprintFromRealm", () => {
  it("builds a valid app from the real crowdfund function list", () => {
    const { blueprint, report } = build(crowdfund);
    const v = validateBlueprint(blueprint);
    expect(v.errors).toEqual([]);
    expect(report.actions).toEqual(["CreateCampaign", "Contribute", "Withdraw", "Refund"]);
    expect(report.reads).toEqual(["CampaignCount", "ListJSON"]);
    expect(report.render).toBe(true);
    expect(report.skipped).toEqual([{ name: "CampaignJSON", reason: expect.stringContaining("take arguments") }]);
    expect(blueprint.name).toBe("Crowdfund app");
  });

  it("gives every action a page behind a wallet guard, with a form that matches its parameters", () => {
    const { blueprint } = build(crowdfund);
    const actions = nodesOfType(blueprint, "realmAction");
    expect(actions).toHaveLength(4);
    const forms = nodesOfType(blueprint, "form");
    const create = forms.find((f) => f.name === "Create Campaign")!;
    expect(create.props.fields.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["title", "text", true],
      ["description", "text", true],
      ["goal", "number", true],
      ["durationSecs", "number", true],
      ["amount", "gnot", false],
    ]);
    const act = actions.find((a) => a.props.functionName === "CreateCampaign")!;
    expect(act.props.sendFromField).toBe("amount");
    expect(nodesOfType(blueprint, "walletGuard")).toHaveLength(4);
    const routes = nodesOfType(blueprint, "page").map((p) => p.props.route).sort();
    expect(routes).toEqual(["/", "/contribute", "/create-campaign", "/refund", "/withdraw"]);
  });

  it("shows Render and argument-free reads on the home page with the right result kinds", () => {
    const { blueprint } = build(crowdfund);
    const queries = nodesOfType(blueprint, "realmQuery");
    const kind = (name: string) => queries.find((q) => q.props.functionName === name)?.props.resultKind;
    expect(kind("Render")).toBe("render");
    expect(kind("ListJSON")).toBe("json");
    expect(kind("CampaignCount")).toBe("string");
    expect(queries.find((q) => q.props.functionName === "Render")?.props.params).toEqual([]);
  });

  it("is deterministic and ignores nothing important in the hash", () => {
    expect(semanticHash(build(crowdfund).blueprint)).toBe(semanticHash(build(crowdfund).blueprint));
    expect(semanticHash(build(crowdfund).blueprint)).not.toBe(semanticHash(build(crowdfund.slice(1)).blueprint));
  });

  it("skips what forms cannot handle, with reasons, and still produces a valid app", () => {
    const { blueprint, report } = build([
      fn("Ok", [["name", "string"]], true),
      fn("Bad1", [["items", "[]string"]], true),
      fn("Bad2", [["constructor", "string"]], true),
      fn("Bad3", [["a", "string"], ["a", "string"]], true),
      fn("Multi", [], false, ["string", "int"]),
      fn("Floaty", [], false, ["float64"]),
      fn("lowercase", [], false, ["string"]),
    ]);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
    expect(report.actions).toEqual(["Ok"]);
    expect(report.skipped.map((s) => s.name).sort()).toEqual(["Bad1", "Bad2", "Bad3", "Floaty", "Multi"]);
    expect(report.skipped.find((s) => s.name === "Bad1")?.reason).toContain("[]string");
  });

  it("does not add a GNOT field when a parameter is already called amount", () => {
    const { blueprint } = build([fn("Donate", [["amount", "int64"]], true)]);
    const form = nodesOfType(blueprint, "form")[0]!;
    expect(form.props.fields.map((f) => f.name)).toEqual(["amount"]);
    expect(nodesOfType(blueprint, "realmAction")[0]?.props.sendFromField).toBeUndefined();
    expect(validateBlueprint(blueprint).errors).toEqual([]);
  });

  it("makes route names unique and handles odd names", () => {
    const { blueprint } = build([fn("GetItem", [], true), fn("Get_Item", [], true), fn("X", [], true), fn("A1", [["flag", "bool"], ["who", "address"]], true)]);
    const routes = nodesOfType(blueprint, "page").map((p) => p.props.route);
    expect(new Set(routes).size).toBe(routes.length);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
    const form = nodesOfType(blueprint, "form").find((f) => f.name === "A1")!;
    expect(form.props.fields.slice(0, 2).map((f) => [f.kind, f.required])).toEqual([["checkbox", false], ["text", true]]);
  });

  it("caps the number of actions and reads", () => {
    const many = Array.from({ length: 20 }, (_, i) => fn(`Do${i}`, [], true));
    const reads = Array.from({ length: 12 }, (_, i) => fn(`Get${i}`, [], false, ["string"]));
    const { blueprint, report } = build([...many, ...reads]);
    expect(report.actions).toHaveLength(12);
    expect(report.reads).toHaveLength(8);
    expect(report.skipped).toHaveLength(8 + 4);
    expect(validateBlueprint(blueprint).errors).toEqual([]);
  });

  it("still produces a valid app for a realm with nothing usable", () => {
    for (const functions of [[], [fn("Weird", [["x", "map[string]int"]], true)]]) {
      const { blueprint, report } = build(functions);
      expect(validateBlueprint(blueprint).errors).toEqual([]);
      expect(report.actions).toEqual([]);
      expect(nodesOfType(blueprint, "component").some((c) => c.props.kind === "text")).toBe(true);
    }
  });

  it("accepts a custom name and truncates long ones", () => {
    expect(build(crowdfund, "My app").blueprint.name).toBe("My app");
    expect(build(crowdfund, "x".repeat(200)).blueprint.name).toHaveLength(80);
  });
});

describe("the shipped realm templates all import into valid apps", () => {
  const templates: Record<string, { fns: RealmFunctionInfo[]; actions: string[]; reads: string[] }> = {
    guestbook: {
      fns: [fn("Sign", [["name", "string"], ["message", "string"]], true, ["int"]), fn("EntryCount", [], false, ["int"]), fn("LatestJSON", [], false, ["string"]), fn("Render", [["_", "string"]], false, ["string"])],
      actions: ["Sign"],
      reads: ["EntryCount", "LatestJSON"],
    },
    poll: {
      fns: [fn("CreatePoll", [["question", "string"], ["options", "string"]], true, ["int"]), fn("Vote", [["id", "int"], ["option", "int"]], true), fn("ClosePoll", [["id", "int"]], true), fn("PollCount", [], false, ["int"]), fn("PollJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["CreatePoll", "Vote", "ClosePoll"],
      reads: ["PollCount", "ListJSON"],
    },
    tipjar: {
      fns: [fn("CreateJar", [["title", "string"], ["description", "string"]], true, ["int"]), fn("Tip", [["id", "int"], ["name", "string"], ["message", "string"]], true), fn("Withdraw", [["id", "int"]], true), fn("JarCount", [], false, ["int"]), fn("JarJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["CreateJar", "Tip", "Withdraw"],
      reads: ["JarCount", "ListJSON"],
    },
    rsvp: {
      fns: [fn("CreateEvent", [["title", "string"], ["details", "string"], ["capacity", "int"]], true, ["int"]), fn("RSVP", [["id", "int"]], true), fn("CancelRSVP", [["id", "int"]], true), fn("CloseEvent", [["id", "int"]], true), fn("EventCount", [], false, ["int"]), fn("EventJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["CreateEvent", "RSVP", "CancelRSVP", "CloseEvent"],
      reads: ["EventCount", "ListJSON"],
    },
    bounty: {
      fns: [fn("Post", [["title", "string"], ["description", "string"], ["durationSecs", "int64"]], true, ["int"]), fn("Submit", [["id", "int"], ["text", "string"]], true), fn("Award", [["id", "int"], ["n", "int"]], true), fn("Refund", [["id", "int"]], true), fn("BountyCount", [], false, ["int"]), fn("BountyJSON", [["id", "int"]], false, ["string"]), fn("SubmissionsJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["Post", "Submit", "Award", "Refund"],
      reads: ["BountyCount", "ListJSON"],
    },
    auction: {
      fns: [fn("Create", [["title", "string"], ["description", "string"], ["startingBid", "int64"], ["durationSecs", "int64"]], true, ["int"]), fn("Bid", [["id", "int"]], true), fn("Settle", [["id", "int"]], true), fn("Cancel", [["id", "int"]], true), fn("AuctionCount", [], false, ["int"]), fn("AuctionJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["Create", "Bid", "Settle", "Cancel"],
      reads: ["AuctionCount", "ListJSON"],
    },
    escrow: {
      fns: [fn("CreateListing", [["title", "string"], ["description", "string"], ["price", "int64"], ["windowSecs", "int64"]], true, ["int"]), fn("Buy", [["id", "int"]], true), fn("Ship", [["id", "int"], ["note", "string"]], true), fn("Confirm", [["id", "int"]], true), fn("Dispute", [["id", "int"], ["reason", "string"]], true), fn("Refund", [["id", "int"]], true), fn("Reclaim", [["id", "int"]], true), fn("Claim", [["id", "int"]], true), fn("Cancel", [["id", "int"]], true), fn("ListingCount", [], false, ["int"]), fn("ListingJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["CreateListing", "Buy", "Ship", "Confirm", "Dispute", "Refund", "Reclaim", "Claim", "Cancel"],
      reads: ["ListingCount", "ListJSON"],
    },
    dao: {
      fns: [fn("Fund", [], true), fn("Propose", [["title", "string"], ["description", "string"], ["amount", "int64"], ["durationSecs", "int64"]], true, ["int"]), fn("Vote", [["id", "int"], ["yes", "bool"]], true), fn("Execute", [["id", "int"]], true), fn("TreasuryBalance", [], false, ["int64"]), fn("MemberCount", [], false, ["int"]), fn("ProposalCount", [], false, ["int"]), fn("MemberJSON", [["addr", "string"]], false, ["string"]), fn("StatsJSON", [], false, ["string"]), fn("ProposalJSON", [["id", "int"]], false, ["string"]), fn("ListJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["Fund", "Propose", "Vote", "Execute"],
      reads: ["TreasuryBalance", "MemberCount", "ProposalCount", "StatsJSON", "ListJSON"],
    },
    site: {
      fns: [fn("SetSiteName", [["name", "string"]], true), fn("SetPage", [["slug", "string"], ["title", "string"], ["body", "string"]], true), fn("DeletePage", [["slug", "string"]], true), fn("PageCount", [], false, ["int"]), fn("SiteName", [], false, ["string"]), fn("PagesJSON", [], false, ["string"]), fn("Render", [["path", "string"]], false, ["string"])],
      actions: ["SetSiteName", "SetPage", "DeletePage"],
      reads: ["PageCount", "SiteName", "PagesJSON"],
    },
  };
  for (const [name, t] of Object.entries(templates)) {
    it(`${name}`, () => {
      const { blueprint, report } = build(t.fns, name);
      expect(validateBlueprint(blueprint).errors).toEqual([]);
      expect(report.actions).toEqual(t.actions);
      expect(report.reads).toEqual(t.reads);
      expect(report.render).toBe(true);
    });
  }

  it("with a payable list, only those actions get a Send GNOT amount", () => {
    const { blueprint } = blueprintFromRealm({ realmPath: "gno.land/r/g1x/escrow", functions: templates.escrow!.fns, payable: ["Buy"], ids: sequentialIds() });
    const sends = nodesOfType(blueprint, "realmAction").filter((n) => (n.props as { sendFromField?: string }).sendFromField !== undefined);
    expect(sends.map((n) => (n.props as { functionName: string }).functionName)).toEqual(["Buy"]);
    const none = blueprintFromRealm({ realmPath: "gno.land/r/g1x/escrow", functions: templates.escrow!.fns, payable: [], ids: sequentialIds() }).blueprint;
    expect(nodesOfType(none, "realmAction").some((n) => (n.props as { sendFromField?: string }).sendFromField !== undefined)).toBe(false);
  });

  it("payable actions of the new realms can carry GNOT", () => {
    for (const [realm, action] of [["bounty", "Post"], ["auction", "Bid"], ["escrow", "Buy"], ["dao", "Fund"]] as const) {
      const { blueprint } = build(templates[realm]!.fns);
      const node = nodesOfType(blueprint, "realmAction").find((n) => (n.props as { functionName?: string }).functionName === action);
      expect(node, `${realm}.${action}`).toBeDefined();
      expect((node!.props as { sendFromField?: string }).sendFromField, `${realm}.${action}`).toBe("amount");
    }
  });

  it("the tip jar's Tip action can carry GNOT", () => {
    const { blueprint } = build(templates["tipjar"]!.fns);
    const tip = nodesOfType(blueprint, "realmAction").find((n) => (n.props as { functionName?: string }).functionName === "Tip");
    expect(tip).toBeDefined();
    expect((tip!.props as { sendFromField?: string }).sendFromField).toBe("amount");
  });
});
