import { describe, expect, it } from "vitest";
import { LlmError, createGeminiAdapter, type GeminiFetch, type LlmRequest } from "../src/index.js";

const KEY = "AIza-SECRET-KEY-123";
const request: LlmRequest = {
  system: "sys",
  messages: [
    { role: "user", parts: [{ type: "text", text: "hi" }] },
    { role: "model", parts: [{ type: "tool_call", id: "local_0", name: "t", args: { a: 1 }, signature: "SIG" }] },
    { role: "user", parts: [{ type: "tool_result", id: "local_0", name: "t", result: { ok: true } }] },
  ],
  tools: [{ name: "t", description: "d", parameters: { type: "object" } }],
};

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetch: GeminiFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}
const ok = (parts: unknown[], extra: object = {}) => ({ candidates: [{ content: { parts }, ...extra }] });

describe("Gemini adapter: request", () => {
  it("sends the key only in a header and maps messages", async () => {
    const f = fakeFetch(200, ok([{ text: "hello" }]));
    await createGeminiAdapter({ apiKey: KEY, model: "m-1", fetch: f.fetch }).generate(request);
    const c = f.calls[0]!;
    expect(c.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/m-1:generateContent");
    expect(c.url).not.toContain(KEY);
    expect(c.headers["x-goog-api-key"]).toBe(KEY);
    expect(JSON.stringify(c.body)).not.toContain(KEY);
    expect(c.body.systemInstruction.parts[0].text).toBe("sys");
    expect(c.body.tools[0].functionDeclarations[0].name).toBe("t");
    expect(c.body.toolConfig.functionCallingConfig.mode).toBe("AUTO");
    const [, model, result] = c.body.contents;
    expect(model.parts[0]).toEqual({ functionCall: { name: "t", args: { a: 1 } }, thoughtSignature: "SIG" });
    expect(result.parts[0]).toEqual({ functionResponse: { name: "t", response: { result: { ok: true } } } });
  });

  it("keeps real ids and rejects unsafe model names", async () => {
    const f = fakeFetch(200, ok([{ text: "x" }]));
    const req: LlmRequest = { ...request, messages: [{ role: "model", parts: [{ type: "tool_call", id: "abc", name: "t", args: {} }] }] };
    await createGeminiAdapter({ apiKey: KEY, fetch: f.fetch }).generate(req);
    expect(f.calls[0]!.body.contents[0].parts[0].functionCall.id).toBe("abc");
    expect(() => createGeminiAdapter({ apiKey: KEY, model: "../evil?x=1" })).toThrow();
  });
});

describe("Gemini adapter: response", () => {
  const run = (body: unknown, status = 200) =>
    createGeminiAdapter({ apiKey: KEY, fetch: fakeFetch(status, body).fetch }).generate(request);

  it("maps text and function calls, preserving signatures and synthesising ids", async () => {
    const r = await run(ok([{ text: "a", thoughtSignature: "S1" }, { functionCall: { name: "t", args: { x: 1 } }, thoughtSignature: "S2" }, { text: "hidden", thought: true }], { finishReason: "STOP" }));
    expect(r.parts).toEqual([
      { type: "text", text: "a", signature: "S1" },
      { type: "tool_call", id: "local_1", name: "t", args: { x: 1 }, signature: "S2" },
    ]);
    expect(r.finishReason).toBe("STOP");
  });

  it("accepts snake_case signatures", async () => {
    const r = await run(ok([{ functionCall: { id: "q", name: "t" }, thought_signature: "S" }]));
    expect(r.parts[0]).toMatchObject({ id: "q", args: {}, signature: "S" });
  });

  it("maps failures to LlmError kinds without leaking the key", async () => {
    const cases: [number, unknown, string][] = [
      [429, {}, "rate_limited"],
      [401, { error: { message: `bad ${KEY}` } }, "auth"],
      [403, {}, "auth"],
      [400, { error: { message: "API key not valid" } }, "auth"],
      [400, { error: { message: "nope" } }, "bad_request"],
      [503, {}, "unavailable"],
    ];
    for (const [status, body, kind] of cases) {
      const e = await run(body, status).catch((x) => x);
      expect(e).toBeInstanceOf(LlmError);
      expect(e.kind).toBe(kind);
      expect(e.message).not.toContain(KEY);
    }
  });

  it("maps blocked and empty answers", async () => {
    expect(await run({ promptFeedback: { blockReason: "SAFETY" } }).catch((e) => e.kind)).toBe("blocked");
    expect(await run({ candidates: [{ finishReason: "SAFETY" }] }).catch((e) => e.kind)).toBe("blocked");
    expect(await run({ candidates: [{ content: { parts: [] }, finishReason: "STOP" }] }).catch((e) => e.kind)).toBe("empty");
    expect(await run({}).catch((e) => e.kind)).toBe("empty");
  });

  it("turns network failures into a generic error", async () => {
    const fetch: GeminiFetch = async () => {
      throw new Error(`connect failed for ${KEY}`);
    };
    const e = await createGeminiAdapter({ apiKey: KEY, fetch }).generate(request).catch((x) => x);
    expect(e).toBeInstanceOf(LlmError);
    expect(e.kind).toBe("unavailable");
    expect(e.message).not.toContain(KEY);
  });
});
