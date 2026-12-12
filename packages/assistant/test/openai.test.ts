import { describe, expect, it } from "vitest";
import { LlmError, createAdapterFromEnv, createOpenAiAdapter, type LlmRequest, type OpenAiFetch } from "../src/index.js";

const KEY = "gsk_SECRET_KEY_123456";
const request: LlmRequest = {
  system: "sys",
  messages: [
    { role: "user", parts: [{ type: "text", text: "hi" }] },
    { role: "model", parts: [{ type: "text", text: "checking" }, { type: "tool_call", id: "abc123XYZ", name: "t", args: { a: 1 } }] },
    { role: "user", parts: [{ type: "tool_result", id: "abc123XYZ", name: "t", result: { ok: true } }, { type: "text", text: "next" }] },
  ],
  tools: [{ name: "t", description: "d", parameters: { type: "object" } }],
};

function fake(status: number, body: unknown) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetch: OpenAiFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}
const reply = (message: object, finish = "stop") => ({ choices: [{ finish_reason: finish, message }] });
const make = (f: ReturnType<typeof fake>, extra: object = {}) => createOpenAiAdapter({ apiKey: KEY, baseUrl: "https://api.example.com/v1/", model: "llama-3.3-70b", fetch: f.fetch, ...extra });

describe("OpenAI-compatible adapter: request", () => {
  it("posts to /chat/completions with a bearer header and maps the conversation", async () => {
    const f = fake(200, reply({ content: "ok" }));
    await make(f).generate(request);
    const c = f.calls[0]!;
    expect(c.url).toBe("https://api.example.com/v1/chat/completions");
    expect(c.headers["authorization"]).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(c.body)).not.toContain(KEY);
    expect(c.body.model).toBe("llama-3.3-70b");
    expect(c.body.tool_choice).toBe("auto");
    expect(c.body.tools[0]).toEqual({ type: "function", function: { name: "t", description: "d", parameters: { type: "object" } } });
    expect(c.body.messages.map((m: any) => m.role)).toEqual(["system", "user", "assistant", "tool", "user"]);
    expect(c.body.messages[2]).toEqual({ role: "assistant", content: "checking", tool_calls: [{ id: "abc123XYZ", type: "function", function: { name: "t", arguments: '{"a":1}' } }] });
    expect(c.body.messages[3]).toEqual({ role: "tool", tool_call_id: "abc123XYZ", content: '{"ok":true}' });
    expect(c.body.messages[4]).toEqual({ role: "user", content: "next" });
  });

  it("sends null content for a tool-call-only assistant turn", async () => {
    const f = fake(200, reply({ content: "x" }));
    const req: LlmRequest = { ...request, messages: [{ role: "model", parts: [{ type: "tool_call", id: "i", name: "t", args: {} }] }] };
    await make(f).generate(req);
    expect(f.calls[0]!.body.messages[1].content).toBeNull();
  });

  it("rejects insecure or malformed base URLs and unsafe model names", () => {
    const base = { apiKey: KEY, model: "m" };
    expect(() => createOpenAiAdapter({ ...base, baseUrl: "http://evil.example.com/v1" })).toThrow(/https/);
    expect(() => createOpenAiAdapter({ ...base, baseUrl: "not a url" })).toThrow();
    expect(() => createOpenAiAdapter({ ...base, baseUrl: "http://localhost:11434/v1" })).not.toThrow();
    expect(() => createOpenAiAdapter({ apiKey: KEY, baseUrl: "https://a.example/v1", model: "x y;rm" })).toThrow();
    expect(() => createOpenAiAdapter({ apiKey: KEY, baseUrl: "https://a.example/v1", model: "meta-llama/llama-3.3-70b-instruct:free" })).not.toThrow();
  });
});

describe("OpenAI-compatible adapter: response", () => {
  const run = (body: unknown, status = 200, extra: object = {}) => make(fake(status, body), extra).generate(request);

  it("reads text and tool calls with string arguments", async () => {
    const r = await run(reply({ content: "hello", tool_calls: [{ id: "call_1", function: { name: "t", arguments: '{"x":2}' } }] }, "tool_calls"));
    expect(r.parts).toEqual([
      { type: "text", text: "hello" },
      { type: "tool_call", id: "call_1", name: "t", args: { x: 2 } },
    ]);
  });

  it("gives missing ids a nine-character alphanumeric form and tolerates object arguments", async () => {
    const r = await run(reply({ content: null, tool_calls: [{ function: { name: "t", arguments: { y: 1 } } }, { function: { name: "u" } }] }));
    expect(r.parts[0]).toMatchObject({ id: "call00001", args: { y: 1 } });
    expect(r.parts[1]).toMatchObject({ id: "call00002", args: {} });
    expect((r.parts[0] as { id: string }).id).toMatch(/^[a-zA-Z0-9]{9}$/);
  });

  it("turns malformed or non-object arguments into {} so the repair loop can handle them", async () => {
    for (const args of ["{not json", "[1,2]", '"str"', "", "null"]) {
      const r = await run(reply({ tool_calls: [{ id: "i", function: { name: "t", arguments: args } }] }));
      expect(r.parts[0]).toMatchObject({ type: "tool_call", args: {} });
    }
  });

  it("maps failures to LlmError kinds and never leaks the key", async () => {
    const cases: [number, string][] = [[429, "rate_limited"], [401, "auth"], [403, "auth"], [400, "bad_request"], [404, "bad_request"], [500, "unavailable"], [503, "unavailable"]];
    for (const [status, kind] of cases) {
      const e = await run({ error: { message: `bad key ${KEY}` } }, status).catch((x) => x);
      expect(e).toBeInstanceOf(LlmError);
      expect(e.kind).toBe(kind);
      expect(e.message).not.toContain(KEY);
    }
  });

  it("maps empty, filtered and unreachable cases", async () => {
    expect(await run({}).catch((e) => e.kind)).toBe("empty");
    expect(await run({ choices: [] }).catch((e) => e.kind)).toBe("empty");
    expect(await run(reply({ content: "  " })).catch((e) => e.kind)).toBe("empty");
    expect(await run(reply({ content: "x" }, "content_filter")).catch((e) => e.kind)).toBe("blocked");
    const down: OpenAiFetch = async () => { throw new Error(`connect failed ${KEY}`); };
    const e = await createOpenAiAdapter({ apiKey: KEY, baseUrl: "https://a.example/v1", model: "m", fetch: down }).generate(request).catch((x) => x);
    expect(e.kind).toBe("unavailable");
    expect(e.message).not.toContain(KEY);
  });

  it("reports the provider's error text to onError with the key removed", async () => {
    const seen: { status: number; detail: string }[] = [];
    await run({ error: { message: `Invalid API key ${KEY} for model` } }, 401, { onError: (i: { status: number; detail: string }) => seen.push(i) }).catch(() => undefined);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.status).toBe(401);
    expect(seen[0]!.detail).toContain("Invalid API key [key] for model");
    expect(seen[0]!.detail).not.toContain(KEY);
  });
});

describe("createAdapterFromEnv", () => {
  it("returns nothing when no provider is configured", () => {
    expect(createAdapterFromEnv({})).toBeUndefined();
    expect(createAdapterFromEnv({ LLM_API_KEY: "k", LLM_BASE_URL: "https://a.example/v1" })).toBeUndefined();
  });

  it("prefers the OpenAI-compatible settings over Gemini", async () => {
    const f = fake(200, reply({ content: "from openai" }));
    const adapter = createAdapterFromEnv({ LLM_API_KEY: KEY, LLM_BASE_URL: "https://a.example/v1", LLM_MODEL: "m", GEMINI_API_KEY: "g" }, { fetch: f.fetch as never });
    const r = await adapter!.generate(request);
    expect(f.calls[0]!.url).toBe("https://a.example/v1/chat/completions");
    expect(r.parts[0]).toMatchObject({ text: "from openai" });
  });

  it("falls back to Gemini", async () => {
    const f = fake(200, { candidates: [{ content: { parts: [{ text: "from gemini" }] } }] });
    const adapter = createAdapterFromEnv({ GEMINI_API_KEY: "gkey123456", GEMINI_MODEL: "m-1" }, { fetch: f.fetch as never });
    const r = await adapter!.generate(request);
    expect(f.calls[0]!.url).toContain("generativelanguage.googleapis.com");
    expect(r.parts[0]).toMatchObject({ text: "from gemini" });
  });

  it("tags errors with the provider", async () => {
    const f = fake(401, { error: { message: "nope" } });
    const seen: string[] = [];
    const adapter = createAdapterFromEnv({ GEMINI_API_KEY: "gkey123456" }, { fetch: f.fetch as never, onError: (i) => seen.push(`${i.provider}:${i.status}:${i.detail}`) });
    await adapter!.generate(request).catch(() => undefined);
    expect(seen).toEqual(["gemini:401:nope"]);
  });
});

describe("OpenAI-compatible adapter: readable limit errors", () => {
  it("explains a too-large request and includes what the service said (without the key)", async () => {
    const f = fake(413, { error: { message: `Request too large for model on tokens per minute (TPM): Limit 12000. key ${KEY}` } });
    const error = await make(f).generate(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).message).toMatch(/too big for this AI model/);
    expect((error as LlmError).message).toMatch(/Limit 12000/);
    expect((error as LlmError).message).not.toContain(KEY);
  });
  it("keeps the tool-calling hint for other 400s and adds the service's reason", async () => {
    const f = fake(400, { error: { message: "tools are not supported for this model" } });
    const error = (await make(f).generate(request).catch((e: unknown) => e)) as LlmError;
    expect(error.message).toMatch(/tool calling/);
    expect(error.message).toMatch(/tools are not supported/);
  });
});
