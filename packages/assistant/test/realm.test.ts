/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkRealm, handleRealmRequest, hasErrors, runRealmTurn, REALM_TOOL_NAME, type LlmAdapter, type LlmRequest, type LlmResponse } from "../src/index.js";
import { REFERENCE_SOURCE, REFERENCE_TEST } from "../src/realm/reference.js";

const dir = new URL("../../../templates/realms/", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

describe("the reference realm in the prompt", () => {
  it("is the same as the tested guestbook files", () => {
    expect(REFERENCE_SOURCE).toBe(read("guestbook/guestbook.gno"));
    expect(REFERENCE_TEST).toBe(read("guestbook/guestbook_test.gno"));
  });
});

describe("checkRealm", () => {
  const good = { name: "guestbook", code: read("guestbook/guestbook.gno"), test: read("guestbook/guestbook_test.gno") };
  const errors = (f: ReturnType<typeof checkRealm>) => f.filter((x) => x.severity === "error").map((x) => x.message);

  it("accepts every shipped template", () => {
    for (const name of ["guestbook", "poll", "tipjar", "rsvp", "bounty", "auction", "escrow", "dao", "crowdfund"]) {
      const f = checkRealm({ name, code: read(`${name}/${name}.gno`), test: read(`${name}/${name}_test.gno`) });
      expect(errors(f), name).toEqual([]);
    }
  });

  it("flags a package that does not match the name", () => {
    expect(errors(checkRealm({ ...good, name: "other" }))[0]).toMatch(/must match/);
  });
  it("flags a missing Render, missing tests and an old std import", () => {
    expect(errors(checkRealm({ ...good, code: good.code.replace(/func Render/, "func Show") })).join()).toMatch(/Render/);
    expect(errors(checkRealm({ ...good, test: "" })).join()).toMatch(/no tests/);
    expect(errors(checkRealm({ ...good, code: good.code.replace('"strings"', '"std"\n\t"strings"') })).join()).toMatch(/not on the allowed list/);
  });
  it("flags imports that are not allowed and goroutines", () => {
    expect(errors(checkRealm({ ...good, code: good.code.replace('"strings"', '"net/http"\n\t"strings"') })).join()).toMatch(/net\/http/);
    expect(errors(checkRealm({ ...good, code: good.code + "\nfunc Bad() { go func() {}() }\n" })).join()).toMatch(/Goroutines/);
  });
  it("flags a realm parameter that is not first or not called cur", () => {
    expect(errors(checkRealm({ ...good, code: good.code + "\nfunc Oops(name string, cur realm) {}\n" })).join()).toMatch(/first parameter/);
  });
  it("warns about a state-changing function that is not crossing", () => {
    const code = good.code + "\nfunc Wipe() {\n\tentries = nil\n}\n";
    const f = checkRealm({ ...good, code });
    expect(f.some((x) => x.severity === "warning" && /Wipe/.test(x.message))).toBe(true);
    expect(hasErrors(f)).toBe(false);
  });
  it("warns when funds are sent out, and when attached coins are read without IsUserCall", () => {
    const f = checkRealm({ ...good, code: good.code + "\nfunc X(cur realm) { banker.NewBanker(banker.BankerTypeRealmSend).SendCoins(a, b, c) }\n" });
    expect(f.some((x) => /sends GNOT out/.test(x.message))).toBe(true);
    const g = checkRealm({ ...good, code: good.code + "\nfunc Y(cur realm) { _ = unsafe.OriginSend() }\n" });
    expect(g.some((x) => /IsUserCall/.test(x.message))).toBe(true);
  });
  it("warns about SetRealm inside a test helper", () => {
    const f = checkRealm({ ...good, test: good.test + "\nfunc login(t *testing.T) {\n\ttesting.SetRealm(testing.NewUserRealm(alice))\n}\n" });
    expect(f.some((x) => /helper login/.test(x.message))).toBe(true);
  });
});

const fake = (replies: LlmResponse[]): LlmAdapter & { requests: LlmRequest[] } => {
  const requests: LlmRequest[] = [];
  return {
    requests,
    async generate(request) {
      requests.push(request);
      return replies[Math.min(requests.length - 1, replies.length - 1)]!;
    },
  };
};
const submit = (args: Record<string, unknown>): LlmResponse => ({ parts: [{ type: "tool_call", id: "c1", name: REALM_TOOL_NAME, args }] });
const goodArgs = { name: "guestbook", summary: "A guestbook.", code: read("guestbook/guestbook.gno"), test: read("guestbook/guestbook_test.gno") };

describe("runRealmTurn", () => {
  it("returns a draft that passes the checks", async () => {
    const llm = fake([submit(goodArgs)]);
    const r = await runRealmTurn({ message: "a guestbook", history: [], llm });
    expect(r.draft?.name).toBe("guestbook");
    expect(llm.requests[0]!.system).toContain("Gno language version 0.9");
  });
  it("feeds errors back and accepts the corrected draft", async () => {
    const llm = fake([submit({ ...goodArgs, test: "" }), submit(goodArgs)]);
    const r = await runRealmTurn({ message: "a guestbook", history: [], llm });
    expect(r.draft).toBeDefined();
    expect(llm.requests).toHaveLength(2);
    expect(JSON.stringify(llm.requests[1]!.messages)).toContain("no tests");
  });
  it("gives up with a readable message after repeated failures", async () => {
    const llm = fake([submit({ ...goodArgs, test: "" })]);
    const r = await runRealmTurn({ message: "x", history: [], llm, maxRounds: 2 });
    expect(r.draft).toBeUndefined();
    expect(r.text).toMatch(/couldn't write a realm/);
  });
  it("passes the previous draft to the model as data", async () => {
    const llm = fake([{ parts: [{ type: "text", text: "What should it do?" }] }]);
    const r = await runRealmTurn({ message: "change it", previous: { name: "guestbook", summary: "", code: "package guestbook", test: "" }, history: [], llm });
    expect(r.text).toBe("What should it do?");
    expect(JSON.stringify(llm.requests[0]!.messages)).toContain("<existing>");
  });
});

describe("handleRealmRequest", () => {
  it("answers with the draft and findings", async () => {
    const res = await handleRealmRequest({ message: "a guestbook" }, { llm: fake([submit(goodArgs)]) }, "ip");
    expect(res.status).toBe(200);
    expect(res.body.ok && res.body.draft?.name).toBe("guestbook");
  });
  it("rejects empty and oversized requests and an unconfigured server", async () => {
    expect((await handleRealmRequest({ message: " " }, { llm: fake([]) }, "ip")).status).toBe(400);
    expect((await handleRealmRequest({ message: "x".repeat(2001) }, { llm: fake([]) }, "ip")).status).toBe(400);
    expect((await handleRealmRequest({ message: "hi" }, {}, "ip")).status).toBe(503);
  });
  it("applies the rate limit", async () => {
    const limiter = { allow: () => false };
    expect((await handleRealmRequest({ message: "hi" }, { llm: fake([]), limiter }, "ip")).status).toBe(429);
  });
});
