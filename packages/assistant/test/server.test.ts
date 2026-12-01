import { describe, expect, it } from "vitest";
import { LlmError, MAX_NODES, createRateLimiter, handleAssistantRequest } from "../src/index.js";
import { REALM, aboutProposal, blueprint, call, say, scripted } from "./helpers.js";

const body = (over: Record<string, unknown> = {}) => ({ blueprint: blueprint(), message: "hello", ...over });

describe("handleAssistantRequest", () => {
  it("answers a valid request", async () => {
    const r = await handleAssistantRequest(body(), { llm: scripted(say("hi")) }, "ip1");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, text: "hi" });
  });

  it("returns a proposal and the updated history", async () => {
    const r = await handleAssistantRequest(body({ catalogs: [{ template: "crowdfund", realmPath: REALM }] }), { llm: scripted(call(aboutProposal)) }, "ip");
    expect(r.body.ok && r.body.proposal?.summary).toBe("Add an About page.");
    expect(r.body.ok && r.body.history.length).toBeGreaterThan(1);
  });

  it("is not configured without a key or adapter", async () => {
    expect((await handleAssistantRequest(body(), {}, "ip")).status).toBe(503);
  });

  it("rejects bad bodies", async () => {
    const llm = scripted(say("x"));
    const cases: unknown[] = [
      null,
      {},
      body({ message: "" }),
      body({ message: "   " }),
      body({ message: "a".repeat(2001) }),
      body({ extra: 1 }),
      body({ history: Array.from({ length: 61 }, () => ({ role: "user", parts: [{ type: "text", text: "x" }] })) }),
      body({ history: [{ role: "admin", parts: [{ type: "text", text: "x" }] }] }),
      body({ catalogs: [{ template: "crowdfund", realmPath: "evil.com/x" }] }),
    ];
    for (const c of cases) expect((await handleAssistantRequest(c, { llm }, "ip")).status).toBe(400);
    expect(llm.requests).toHaveLength(0);
  });

  it("rejects an unreadable blueprint", async () => {
    const r = await handleAssistantRequest(body({ blueprint: { nope: true } }), { llm: scripted(say("x")) }, "ip");
    expect(r.status).toBe(400);
    expect(r.body.ok === false && r.body.error.code).toBe("bad_blueprint");
  });

  it("rejects an oversized blueprint", async () => {
    const bp = blueprint();
    const nodes: Record<string, unknown> = { ...bp.nodes };
    const sample = Object.values(bp.nodes).find((n) => n.type === "component")!;
    for (let i = 0; i < MAX_NODES + 1; i++) nodes[`component_x${String(i).padStart(5, "0")}`] = { ...sample, id: `component_x${String(i).padStart(5, "0")}` };
    const r = await handleAssistantRequest(body({ blueprint: { ...bp, nodes } }), { llm: scripted(say("x")) }, "ip");
    expect(r.status).toBe(400);
  });

  it("rate limits per client", async () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    const cfg = { llm: scripted(say("x")), limiter };
    expect((await handleAssistantRequest(body(), cfg, "a")).status).toBe(200);
    expect((await handleAssistantRequest(body(), cfg, "a")).status).toBe(200);
    expect((await handleAssistantRequest(body(), cfg, "a")).status).toBe(429);
    expect((await handleAssistantRequest(body(), cfg, "b")).status).toBe(200);
  });

  it("maps adapter errors to statuses and hides internals", async () => {
    const run = (e: Error) => handleAssistantRequest(body(), { llm: scripted(e) }, "ip");
    expect((await run(new LlmError("rate_limited", "busy"))).status).toBe(429);
    expect((await run(new LlmError("auth", "key AIza-xyz bad"))).status).toBe(503);
    expect((await run(new LlmError("blocked", "no"))).status).toBe(422);
    expect((await run(new LlmError("unavailable", "down"))).status).toBe(502);
    const crash = await run(new Error("secret stack AIza-xyz"));
    expect(crash.status).toBe(500);
    expect(JSON.stringify(crash.body)).not.toContain("AIza");
  });
});

describe("createRateLimiter", () => {
  it("frees capacity once the window passes", () => {
    const l = createRateLimiter({ max: 1, windowMs: 100 });
    expect(l.allow("k", 0)).toBe(true);
    expect(l.allow("k", 50)).toBe(false);
    expect(l.allow("k", 150)).toBe(true);
  });
});
