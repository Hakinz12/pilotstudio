import { createCrowdfundBlueprint, serializeBlueprint } from "@pilotstudio/blueprint";
import type { GnoClient } from "@pilotstudio/gno-client";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_APP_BYTES,
  appPageUrl,
  compactJson,
  explainRegistryError,
  estimateDepositUgnot,
  fetchApp,
  forkTx,
  formatDeposit,
  likeTx,
  listApps,
  forgetPublished,
  parentOf,
  pickPublished,
  publishedOf,
  parseFetched,
  parseSummaries,
  publishProblems,
  publishTx,
  realmPathOf,
  rememberParent,
  rememberPublished,
  unpublishTx,
  updateTx,
  type RegistryApp,
} from "./registry";

const REALM = "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/appstore";
const CALLER = "g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw";
const base = { caller: CALLER, realmPath: REALM };
// Generated ids are random, so build the example once and reuse it.
const example = createCrowdfundBlueprint({ realmPath: "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund", name: "Crowdfund" });
const bp = () => structuredClone(example);

describe("what gets stored", () => {
  it("is compact, one line, and the same app as the pretty version", () => {
    const text = compactJson(bp());
    expect(text).not.toContain("\n");
    expect(JSON.parse(text)).toEqual(JSON.parse(serializeBlueprint(bp())));
    expect(new TextEncoder().encode(text).length).toBeLessThan(MAX_APP_BYTES);
  });

  it("finds the realm the app talks to", () => {
    expect(realmPathOf(bp())).toBe("gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund");
  });
});

describe("publishProblems", () => {
  it("accepts the example app", () => {
    expect(publishProblems(bp(), { name: "Crowdfund", tagline: "Raise GNOT" })).toEqual([]);
  });

  it("explains each reason the realm would refuse", () => {
    expect(publishProblems(bp(), { name: "  ", tagline: "" }).join(" ")).toMatch(/name/i);
    expect(publishProblems(bp(), { name: "x".repeat(61), tagline: "" }).join(" ")).toMatch(/60/);
    expect(publishProblems(bp(), { name: "ok", tagline: "t".repeat(141) }).join(" ")).toMatch(/140/);
    expect(publishProblems(bp(), { name: "a\nb", tagline: "" }).join(" ")).toMatch(/one line/);
  });

  it("counts bytes, not letters, because the realm does", () => {
    // 31 two-byte characters is 62 bytes: over the 60-byte limit although it is only 31 letters.
    expect(publishProblems(bp(), { name: "é".repeat(31), tagline: "" }).join(" ")).toMatch(/60/);
    expect(publishProblems(bp(), { name: "é".repeat(30), tagline: "" })).toEqual([]);
  });

  it("refuses an app that is too big", () => {
    const big = bp();
    const first = Object.values(big.nodes)[0]!;
    (first as { name: string }).name = "n";
    const stuffed = { ...big, name: "x".repeat(80) };
    // Stuff the description of the Application node until the stored text passes 16,000 bytes.
    for (const node of Object.values(stuffed.nodes)) {
      const props = node.props as Record<string, unknown>;
      if (node.type === "application") props["tagline"] = "y".repeat(17_000);
    }
    const problems = publishProblems(stuffed, { name: "Big", tagline: "" });
    expect(problems.join(" ")).toMatch(/16,000/);
  });
});

describe("the deposit", () => {
  it("is 100 ugnot per stored byte, counting the name and tagline", () => {
    const text = compactJson(bp());
    const bytes = new TextEncoder().encode(text).length + "Crowdfund".length + "Raise".length;
    expect(estimateDepositUgnot(bp(), { name: "Crowdfund", tagline: "Raise" })).toBe(BigInt(bytes) * 100n);
  });

  it("is shown with at most two decimals", () => {
    expect(formatDeposit(912_345n)).toBe("0.91");
    expect(formatDeposit(1_000_000n)).toBe("1");
  });
});

describe("reading the gallery", () => {
  it("keeps well-formed summaries and drops the rest", () => {
    const list = parseSummaries([
      { id: 3, owner: "g1a", name: "Tip jar", description: "Tips", realmPath: "gno.land/r/x/tipjar", forkOf: 1, forks: 2, likes: 5, version: 2, size: 4000, updated: 99 },
      { id: 0, name: "bad id" },
      "nope",
      null,
      { id: 4 },
    ]);
    expect(list.map((a) => a.id)).toEqual([3, 4]);
    expect(list[0]).toMatchObject({ name: "Tip jar", forkOf: 1, likes: 5, size: 4000 });
    expect(list[1]).toMatchObject({ name: "", likes: 0 });
    expect(parseSummaries({ not: "an array" })).toEqual([]);
  });

  it("opens an app only if its contents are a valid app", () => {
    const summary = { id: 1, owner: "g1a", name: "Crowdfund", description: "", realmPath: "", forkOf: 0, forks: 0, likes: 0, version: 1, size: 10, updated: 1 };
    const good = parseFetched({ ...summary, blueprint: compactJson(bp()) });
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.blueprint.name).toBe("Crowdfund");

    expect(parseFetched({ ...summary, blueprint: "{}" }).ok).toBe(false);
    expect(parseFetched({ ...summary, blueprint: "not json" }).ok).toBe(false);
    expect(parseFetched({ ...summary }).ok).toBe(false);
    expect(parseFetched(null)).toMatchObject({ ok: false, message: expect.stringMatching(/removed/) });
  });

  it("asks the realm for a page and for one app", async () => {
    const readJson = vi.fn(async (_realm: string, fn: string) => (fn === "ListJSON" ? [{ id: 2, name: "B" }, { id: 1, name: "A" }] : null));
    const read = vi.fn(async () => [12]);
    const client = { readJson, read } as unknown as GnoClient;
    const apps = await listApps(client, REALM, 10, 10);
    expect(apps.map((a) => a.name)).toEqual(["B", "A"]);
    expect(readJson).toHaveBeenCalledWith(REALM, "ListJSON", [{ type: "int", text: "10" }, { type: "int", text: "10" }]);
    expect(await fetchApp(client, REALM, 9)).toMatchObject({ ok: false });
    expect(readJson).toHaveBeenLastCalledWith(REALM, "AppJSON", [{ type: "int", text: "9" }]);
  });

  it("does not ask for a page of an empty gallery, or one past the end", async () => {
    const readJson = vi.fn(async () => [{ id: 1, name: "A" }]);
    const empty = { readJson, read: vi.fn(async () => [0]) } as unknown as GnoClient;
    expect(await listApps(empty, REALM, 0, 10)).toEqual([]);
    const three = { readJson, read: vi.fn(async () => [3]) } as unknown as GnoClient;
    expect(await listApps(three, REALM, 3, 10)).toEqual([]);
    expect(readJson).not.toHaveBeenCalled();
  });

  it("still reads the list when the count cannot be read", async () => {
    const readJson = vi.fn(async () => [{ id: 1, name: "A" }]);
    const client = { readJson, read: vi.fn(async () => { throw new Error("no AppCount"); }) } as unknown as GnoClient;
    expect((await listApps(client, REALM, 0, 10)).map((a) => a.name)).toEqual(["A"]);
  });
});

describe("the transactions", () => {
  const fields = { name: " My app ", tagline: " fast " };

  it("publishes with the name, tagline, realm and app, and asks for extra gas", () => {
    const tx = publishTx(base, bp(), fields);
    const { value } = tx.messages[0];
    expect(value).toMatchObject({ caller: CALLER, pkg_path: REALM, func: "Publish", send: "" });
    expect(value.args.slice(0, 3)).toEqual(["My app", "fast", "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund"]);
    expect(JSON.parse(value.args[3]!)).toEqual(JSON.parse(serializeBlueprint(bp())));
    expect(tx.gasWanted).toBe(30_000_000);
    expect(tx.gasFee).toBe(30_000);
  });

  it("forks, updates, unpublishes and likes with the arguments the realm expects", () => {
    expect(forkTx(base, 7, bp(), fields).messages[0].value.args.slice(0, 3)).toEqual(["7", "My app", "fast"]);
    expect(updateTx(base, 7, bp(), fields).messages[0].value).toMatchObject({ func: "Update" });
    expect(unpublishTx(base, 7).messages[0].value).toMatchObject({ func: "Unpublish", args: ["7"] });
    expect(likeTx(base, 7).messages[0].value).toMatchObject({ func: "Like", args: ["7"] });
    expect(likeTx(base, 7).gasWanted).toBeLessThan(publishTx(base, bp(), fields).gasWanted);
  });
});

describe("where an app came from", () => {
  it("remembers the gallery app a project was opened from", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    expect(parentOf("bp_1")).toBeUndefined();
    rememberParent("bp_1", { id: 3, name: "Tip jar" });
    expect(parentOf("bp_1")).toEqual({ id: 3, name: "Tip jar" });
    expect(parentOf("bp_2")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("does not break when storage is unavailable", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(parentOf("bp_1")).toBeUndefined();
    expect(() => rememberParent("bp_1", { id: 1, name: "x" })).not.toThrow();
    vi.unstubAllGlobals();
  });
});

it("links to an app's own page on the explorer", () => {
  expect(appPageUrl("https://onyx.testnets.gno.land", REALM, 4)).toBe(`https://onyx.testnets.gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/appstore:app/4`);
});

describe("explainRegistryError", () => {
  it("turns a missing-realm error from the node or from Adena into one plain sentence", () => {
    const node = "Data: vm.InvalidPkgPathError{abciError:vm.abciError{}} Msg Traces: 0 /gnoroot/errors.go:89 - package not found: gno.land/r/g1x/appstore";
    const adena = "ERROR: /std.InternalError: recovered: unexpected node with location gno.land/r/g1x/appstore:0:0";
    const lagging = 'package "gno.land/r/g1x/appstore" is not available';
    for (const text of [node, adena, lagging]) expect(explainRegistryError(text)).toMatch(/cannot be found on this network/);
    expect(explainRegistryError(node)).not.toContain("vm.");
  });

  it("explains a slow node and leaves other messages alone", () => {
    expect(explainRegistryError("The RPC node did not answer in time.")).toMatch(/did not answer/);
    expect(explainRegistryError("Post ...: context deadline exceeded")).toMatch(/did not answer/);
    expect(explainRegistryError("Cancelled. Nothing was sent.")).toBe("Cancelled. Nothing was sent.");
  });
});

describe("short links", () => {
  const app = (id: number, name: string) => ({ id, name, owner: "g1x", description: "", likes: 0, forks: 0, version: 1, size: 1, forkOf: 0, realmPath: "", updated: 0 }) as never;

  it("builds a short address without doubled slashes", async () => {
    const { shortAppUrl } = await import("./registry");
    expect(shortAppUrl("https://pilotstudio.vercel.app", 7, "Fundlight")).toBe("https://pilotstudio.vercel.app/a/fundlight-7");
    expect(shortAppUrl("https://pilotstudio.vercel.app/", 12, "My Cool App!")).toBe("https://pilotstudio.vercel.app/a/my-cool-app-12");
    expect(shortAppUrl("https://x.app", 3, "✦✦")).toBe("https://x.app/a/app-3");
  });

  it("reads the app number from /a/7 or ?app=7 and nothing else", async () => {
    const { appIdFromLocation } = await import("./registry");
    expect(appIdFromLocation("/a/7", "")).toBe(7);
    expect(appIdFromLocation("/a/fundlight-7", "")).toBe(7);
    expect(appIdFromLocation("/a/my-cool-app-12/", "")).toBe(12);
    expect(appIdFromLocation("/a/2024-7", "")).toBe(7);
    expect(appIdFromLocation("/a/7/", "")).toBe(7);
    expect(appIdFromLocation("/player.html", "?embed=1&app=12")).toBe(12);
    expect(appIdFromLocation("/player.html", "?app=3")).toBe(3);
    for (const [path, search] of [["/a/fundlight", ""], ["/a/fundlight-0", ""], ["/a/Fund-7", ""], ["/a/0", ""], ["/a/x", ""], ["/a/7/extra", ""], ["/player.html", "?app=-1"], ["/player.html", "?app=1e3"], ["/", ""], ["/a/99999999999", ""]] as const) {
      expect(appIdFromLocation(path, search)).toBeUndefined();
    }
  });

  it("makes a clean, short, lower-case slug from any name", async () => {
    const { appSlug } = await import("./registry");
    expect(appSlug("  Tavern Tips — Vol. 2 ")).toBe("tavern-tips-vol-2");
    expect(appSlug("A".repeat(80))).toBe("a".repeat(40));
    expect(appSlug("!!!")).toBe("app");
    expect(appSlug("Café Münch")).toBe("cafe-munch");
  });

  it("finds a person's published app by name, preferring the newest", async () => {
    const { publishedAs } = await import("./registry");
    const apps = [app(2, "Crowdfund"), app(5, "Crowdfund"), app(3, "Poll")];
    expect(publishedAs(apps, " Crowdfund ")?.id).toBe(5);
    expect(publishedAs(apps, "Raffle")).toBeUndefined();
  });
});

describe("which gallery app a project became", () => {
  const app = (id: number, name: string): RegistryApp => ({ id, owner: "g1x", name, description: "", realmPath: "", forkOf: 0, forks: 0, likes: 0, version: 1, size: 100, updated: 0 });

  it("remembers it per project and can forget it", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    expect(publishedOf("bp_1")).toBeUndefined();
    rememberPublished("bp_1", { id: 4, name: "Fundlight" });
    expect(publishedOf("bp_1")).toEqual({ id: 4, name: "Fundlight" });
    expect(publishedOf("bp_2")).toBeUndefined();
    expect(parentOf("bp_1")).toBeUndefined(); // kept apart from where the app came from
    forgetPublished("bp_1");
    expect(publishedOf("bp_1")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("ignores damaged entries", () => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ bp_1: { id: -2, name: "x" }, bp_2: { id: "3", name: "x" }, bp_3: "nope" }), setItem: () => undefined });
    expect(publishedOf("bp_1")).toBeUndefined();
    expect(publishedOf("bp_2")).toBeUndefined();
    expect(publishedOf("bp_3")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("prefers the remembered app (with the name it has on the chain), then the newest with the same name", () => {
    const apps = [app(3, "Fundlight"), app(5, "Other"), app(2, "Fundlight")];
    expect(pickPublished(apps, "Crowdfund", { id: 5, name: "Old name" })).toMatchObject({ id: 5, name: "Other" });
    expect(pickPublished(apps, "Fundlight")).toMatchObject({ id: 3 });
    expect(pickPublished(apps, "Crowdfund")).toBeUndefined();
    // The remembered app was unpublished: fall back to the name.
    expect(pickPublished(apps, "Fundlight", { id: 9, name: "Gone" })).toMatchObject({ id: 3 });
  });
});
