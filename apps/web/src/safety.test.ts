import { buildCallTx } from "@pilotstudio/gno-client";
import { beforeEach, describe, expect, it } from "vitest";
import { TEMPLATE_REALM_OWNER } from "./config";
import { isBuiltInRealm, isKnownRealm, isOnyx, rememberRealm, summarizeCall } from "./safety";

const caller = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
const own = `gno.land/r/${TEMPLATE_REALM_OWNER}/escrow`;
const other = "gno.land/r/g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec/thing";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe("realm trust", () => {
  it("treats the project's own realms as built in", () => {
    expect(isBuiltInRealm(own)).toBe(true);
    expect(isBuiltInRealm(other)).toBe(false);
    expect(isBuiltInRealm(`gno.land/r/${TEMPLATE_REALM_OWNER}x/escrow`)).toBe(false);
  });

  it("warns about other realms until the person approves them, then remembers", () => {
    expect(isKnownRealm(other)).toBe(false);
    rememberRealm(other);
    expect(isKnownRealm(other)).toBe(true);
    expect(isKnownRealm("gno.land/r/g1wdjkuer9wgc47h6lta047h6lta047h6l56jtjc/else")).toBe(false);
  });

  it("survives unreadable storage", () => {
    store.set("pilotstudio.trustedRealms.v1", "{not json");
    expect(isKnownRealm(other)).toBe(false);
    store.set("pilotstudio.trustedRealms.v1", '{"a":1}');
    expect(isKnownRealm(other)).toBe(false);
  });
});

describe("network lock", () => {
  it("accepts only onyx-1", () => {
    expect(isOnyx("onyx-1")).toBe(true);
    for (const v of ["gnoland1", "test12", "", undefined, null, 1]) expect(isOnyx(v)).toBe(false);
  });
});

describe("summarizeCall", () => {
  it("reads funds, arguments and realm from the message", () => {
    const tx = buildCallTx({ caller, realmPath: own, functionName: "Buy", args: [{ type: "int", text: "3" }], sendUgnot: 2500000n });
    expect(summarizeCall(tx)).toEqual({ realmPath: own, functionName: "Buy", sendUgnot: 2500000n, args: ["3"], caller, unfamiliarRealm: false });
  });

  it("reports no funds and flags an unfamiliar realm", () => {
    const s = summarizeCall(buildCallTx({ caller, realmPath: other, functionName: "Do", args: [] }));
    expect(s.sendUgnot).toBe(0n);
    expect(s.unfamiliarRealm).toBe(true);
  });
});
