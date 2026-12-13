import { describe, expect, it } from "vitest";
import {
  ArgError,
  GnoDecodeError,
  GnoRpcError,
  base64ToBytes,
  bytesToBase64,
  coerceArg,
  createGnoClient,
  decodeTypedValues,
  goUnquote,
  parseQevalText,
  type FetchLike,
} from "../src/index.js";

const REALM = "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/crowdfund";
const ADDR = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
const prim = (kind: string, v: Record<string, unknown>) => ({ T: { "@type": "/gno.PrimitiveType", value: kind }, ...v });
const str = (s: string) => prim("16", { V: { "@type": "/gno.StringValue", value: s } });

describe("decodeTypedValues (shapes from the Gno docs)", () => {
  it("reads the real Onyx response for CampaignCount() (wrapped in results, int, little-endian N)", () => {
    // Captured from rpc.onyx.testnets.gno.land on 1 Dec 2026.
    const real = JSON.parse('{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"32"},"N":"AQAAAAAAAAA="}]}');
    expect(decodeTypedValues(real)).toEqual([1]);
  });

  it("rejects a response that has neither a list nor results", () => {
    expect(() => decodeTypedValues({ nope: 1 })).toThrow(GnoDecodeError);
    expect(() => decodeTypedValues(null)).toThrow(GnoDecodeError);
  });

  it("decodes the documented counter example", () => {
    const doc = [{ T: { "@type": "/gno.PrimitiveType", value: "32" }, V: { "@type": "/gno.StringValue", value: "10" } }];
    expect(decodeTypedValues(doc)).toEqual([10]);
  });

  it("decodes strings, bools and N-encoded integers", () => {
    expect(decodeTypedValues([str('[{"id":1}]')])).toEqual(['[{"id":1}]']);
    expect(decodeTypedValues([{ N: "AQAAAAAAAAA=", T: { "@type": "/gno.PrimitiveType", value: "4" } }])).toEqual([true]);
    expect(decodeTypedValues([{ N: "AAAAAAAAAAA=", T: { "@type": "/gno.PrimitiveType", value: "4" } }])).toEqual([false]);
    expect(decodeTypedValues([prim("1024", { N: "KgAAAAAAAAA=" })])).toEqual([42]);
    expect(decodeTypedValues([prim("1024", { N: "//////////8=" })])).toEqual([-1]);
    expect(decodeTypedValues([prim("65536", { N: "//////////8=" })])).toEqual(["18446744073709551615"]);
  });

  it("keeps huge integers exact as text", () => {
    expect(decodeTypedValues([prim("32", { V: { "@type": "/gno.StringValue", value: "9007199254740993" } })])).toEqual(["9007199254740993"]);
  });

  it("unwraps declared types, returns several values, and handles nil", () => {
    const declared = { T: { "@type": "/gno.DeclaredType", Base: { "@type": "/gno.PrimitiveType", value: "16" } }, V: { "@type": "/gno.StringValue", value: "g1abc" } };
    expect(decodeTypedValues([declared, str("x"), {}])).toEqual(["g1abc", "x", null]);
  });

  it("explains unsupported return types", () => {
    const slice = [{ T: { "@type": "/gno.SliceType" } }];
    expect(() => decodeTypedValues(slice)).toThrow(GnoDecodeError);
    expect(() => decodeTypedValues(slice)).toThrow(/JSON string/);
    expect(() => decodeTypedValues([prim("2097152", {})])).toThrow(/Floating/);
    expect(() => decodeTypedValues({})).toThrow(GnoDecodeError);
  });
});

describe("parseQevalText", () => {
  it("parses strings, numbers, bools and several results", () => {
    expect(parseQevalText('("hello world" string)\n')).toEqual(["hello world"]);
    expect(parseQevalText("(10 int)")).toEqual([10]);
    expect(parseQevalText("(true bool)")).toEqual([true]);
    expect(parseQevalText('("a" string)\n(2 int64)')).toEqual(["a", 2]);
    expect(parseQevalText("")).toEqual([]);
  });

  it("unquotes Go escapes including JSON inside a string and \\x byte sequences", () => {
    expect(parseQevalText('("[{\\"id\\":1,\\"t\\":\\"a\\\\nb\\"}]" string)')).toEqual(['[{"id":1,"t":"a\\nb"}]']);
    expect(goUnquote('"caf\\xc3\\xa9"')).toBe("café");
    expect(goUnquote('"\\u00e9\\t\\\\"')).toBe("é\t\\");
    expect(goUnquote('"✓ ok"')).toBe("✓ ok");
  });

  it("rejects values it cannot represent", () => {
    expect(() => parseQevalText("(slice[1,2] []int)")).toThrow(GnoDecodeError);
    expect(() => parseQevalText("garbage")).toThrow(GnoDecodeError);
  });
});

// ---- client with a fake RPC node --------------------------------------------

type Handler = (path: string, data: string) => { data?: string; error?: string } | { http: number } | { rpcError: string } | "throw";

function fakeNode(handler: Handler) {
  const calls: { path: string; data: string; url: string }[] = [];
  const fetch: FetchLike = async (url, init) => {
    const body = JSON.parse(init.body) as { method: string; params: { path: string; data: string } };
    const data = new TextDecoder().decode(base64ToBytes(body.params.data));
    calls.push({ path: body.params.path, data, url });
    expect(body.method).toBe("abci_query");
    const out = handler(body.params.path, data);
    if (out === "throw") throw new TypeError("Failed to fetch");
    if ("http" in out) return { ok: false, status: out.http, json: async () => ({}) };
    if ("rpcError" in out) return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", error: { message: out.rpcError } }) };
    const base = out.error
      ? { Error: { "@type": "/std.Error" }, Data: null, Log: out.error }
      : { Error: null, Data: out.data === undefined ? null : bytesToBase64(new TextEncoder().encode(out.data)), Log: "" };
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: { response: { ResponseBase: base } } }) };
  };
  return { fetch, calls, client: createGnoClient({ rpcUrl: "https://rpc.test:443", fetch }) };
}

describe("createGnoClient", () => {
  it("renders a realm through vm/qrender", async () => {
    const node = fakeNode(() => ({ data: "# Crowdfund\n" }));
    expect(await node.client.render(REALM, "3")).toBe("# Crowdfund\n");
    expect(node.calls[0]).toMatchObject({ path: "vm/qrender", data: `${REALM}:3`, url: "https://rpc.test:443" });
  });

  it("lists a realm's source files without tests, and reads one file", async () => {
    const node = fakeNode((_path, data) => (data.endsWith(".gno") ? { data: "package guestbook\n" } : { data: "guestbook.gno\nguestbook_test.gno\nx_filetest.gno\ngnomod.toml\n" }));
    expect(await node.client.files(REALM)).toEqual(["guestbook.gno"]);
    expect(await node.client.source(REALM, "guestbook.gno")).toBe("package guestbook\n");
    expect(node.calls[0]).toMatchObject({ path: "vm/qfile", data: REALM });
    expect(node.calls[1]).toMatchObject({ path: "vm/qfile", data: `${REALM}/guestbook.gno` });
  });

  it("refuses odd file names", async () => {
    const node = fakeNode(() => ({}));
    await expect(node.client.source(REALM, "../secret.gno")).rejects.toThrow(ArgError);
    await expect(node.client.source(REALM, "a/b.gno")).rejects.toThrow(ArgError);
  });

  it("returns an empty string for an empty render", async () => {
    expect(await fakeNode(() => ({})).client.render(REALM)).toBe("");
  });

  it("reads JSON through vm/qeval_json with a properly encoded expression", async () => {
    const payload = JSON.stringify([{ id: 1, title: 'Quote " test' }]);
    const node = fakeNode(() => ({ data: JSON.stringify([str(payload)]) }));
    const result = await node.client.readJson(REALM, "ListJSON");
    expect(result).toEqual([{ id: 1, title: 'Quote " test' }]);
    expect(node.calls[0]).toMatchObject({ path: "vm/qeval_json", data: `${REALM}.ListJSON()` });

    await node.client.readJson(REALM, "CampaignJSON", [coerceArg("int", "7")]);
    expect(node.calls[1]?.data).toBe(`${REALM}.CampaignJSON(7)`);
  });

  it("falls back to vm/qeval when qeval_json is not available", async () => {
    const node = fakeNode((path) =>
      path === "vm/qeval_json" ? { error: "unknown query path" } : { data: '("[1,2]" string)' },
    );
    expect(await node.client.readJson(REALM, "ListJSON")).toEqual([1, 2]);
    expect(node.calls.map((c) => c.path)).toEqual(["vm/qeval_json", "vm/qeval"]);
  });

  it("reports a realm panic from the final attempt, in a readable form", async () => {
    const node = fakeNode(() => ({ error: "panic: unknown campaign\n  stack line 1\n  stack line 2" }));
    await expect(node.client.read(REALM, "CampaignJSON", [coerceArg("int", "99")])).rejects.toThrow("panic: unknown campaign");
  });

  it("skips the error banner and stack trace, and keeps what went wrong", async () => {
    const log = "--= Error =--\nData: unknown message\nMsg: index out of range\nStacktrace:\nat foo.gno:3\n--= /Error =--";
    const node = fakeNode(() => ({ error: log }));
    await expect(node.client.read(REALM, "ListJSON")).rejects.toThrow("Data: unknown message Msg: index out of range");
    const plain = fakeNode(() => ({ error: "--= Error =--\n\n" }));
    await expect(plain.client.read(REALM, "ListJSON")).rejects.toThrow("The query failed.");
  });

  it("reads numbers and rejects non-JSON text from readJson", async () => {
    const node = fakeNode(() => ({ data: JSON.stringify([prim("32", { V: { "@type": "/gno.StringValue", value: "4" } })]) }));
    expect(await node.client.read(REALM, "CampaignCount")).toEqual([4]);
    await expect(node.client.readJson(REALM, "CampaignCount")).rejects.toThrow(/must return a JSON string/);
    const bad = fakeNode(() => ({ data: JSON.stringify([str("not json")]) }));
    await expect(bad.client.readJson(REALM, "ListJSON")).rejects.toThrow(/not valid JSON/);
  });

  it("maps transport failures to GnoRpcError kinds", async () => {
    const http = fakeNode(() => ({ http: 403 }));
    const e403 = await http.client.render(REALM).catch((e: unknown) => e);
    expect(e403).toBeInstanceOf(GnoRpcError);
    expect((e403 as GnoRpcError).kind).toBe("http");
    expect((e403 as GnoRpcError).message).toContain("code execution");

    const net = fakeNode(() => "throw");
    const eNet = (await net.client.render(REALM).catch((e: unknown) => e)) as GnoRpcError;
    expect(eNet.kind).toBe("network");
    expect(eNet.message).toContain("CORS");

    const rpc = fakeNode(() => ({ rpcError: "Invalid params" }));
    expect(((await rpc.client.render(REALM).catch((e: unknown) => e)) as GnoRpcError).kind).toBe("rpc");
  });

  it("times out a node that never answers", async () => {
    const hang: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    const client = createGnoClient({ rpcUrl: "https://rpc.test", fetch: hang, timeoutMs: 20 });
    await expect(client.render(REALM)).rejects.toThrow("did not answer in time");
  });

  it("reads a native balance", async () => {
    const node = fakeNode(() => ({ data: '"2500000ugnot"' }));
    expect(await node.client.balance(ADDR)).toBe(2_500_000n);
    expect(node.calls[0]?.path).toBe(`bank/balances/${ADDR}`);
    expect(await fakeNode(() => ({ data: '""' })).client.balance(ADDR)).toBe(0n);
    await expect(node.client.balance("nope")).rejects.toThrow(ArgError);
  });

  it("refuses invalid realm paths before any request is made", async () => {
    const node = fakeNode(() => ({ data: "" }));
    await expect(node.client.render("https://evil.example/x")).rejects.toThrow(ArgError);
    await expect(node.client.read("gno.land/p/demo/avl", "Get")).rejects.toThrow(ArgError);
    expect(node.calls).toHaveLength(0);
  });
});

describe("base64 helpers", () => {
  it("round-trips arbitrary bytes, including large buffers", () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});
