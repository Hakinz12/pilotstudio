import { describe, expect, it } from "vitest";
import { QFUNCS_CROWDFUND } from "./fixtures/qfuncs-crowdfund.js";
import { GnoDecodeError, createGnoClient, parseQfuncs, simplifyType } from "../src/index.js";

const real = QFUNCS_CROWDFUND;

describe("parseQfuncs", () => {
  const fns = parseQfuncs(real);
  const byName = Object.fromEntries(fns.map((f) => [f.name, f]));

  it("reads every function from the real Onyx response", () => {
    expect(fns.map((f) => f.name)).toEqual(["CreateCampaign", "Contribute", "Withdraw", "Refund", "CampaignCount", "CampaignJSON", "ListJSON", "Render"]);
  });

  it("recognises crossing functions and drops the realm argument", () => {
    expect(byName["CreateCampaign"]).toEqual({
      name: "CreateCampaign",
      crossing: true,
      params: [
        { name: "title", type: "string" },
        { name: "description", type: "string" },
        { name: "goal", type: "int64" },
        { name: "durationSecs", type: "int64" },
      ],
      results: ["int"],
    });
    expect(byName["Contribute"]?.params).toEqual([{ name: "id", type: "int" }]);
    expect(byName["Contribute"]?.results).toEqual([]);
  });

  it("treats functions without the realm argument as reads", () => {
    for (const name of ["CampaignCount", "CampaignJSON", "ListJSON", "Render"]) expect(byName[name]?.crossing).toBe(false);
    expect(byName["CampaignCount"]?.params).toEqual([]);
    expect(byName["Render"]?.params).toEqual([{ name: "path", type: "string" }]);
  });

  it("does not mistake an ordinary parameter named cur for the realm argument", () => {
    const text = JSON.stringify([{ FuncName: "Odd", Params: [{ Name: "cur", Type: "string", Value: "" }], Results: null }]);
    expect(parseQfuncs(text)[0]).toMatchObject({ crossing: false, params: [{ name: "cur", type: "string" }] });
  });

  it("simplifies the address type", () => {
    expect(simplifyType(".uverse.address")).toBe("address");
    expect(simplifyType("[]string")).toBe("[]string");
  });

  it("rejects bad input", () => {
    expect(() => parseQfuncs("nope")).toThrow(GnoDecodeError);
    expect(() => parseQfuncs("{}")).toThrow(GnoDecodeError);
    expect(parseQfuncs("[]")).toEqual([]);
    expect(parseQfuncs(JSON.stringify([null, { FuncName: 5 }, { FuncName: "Ok" }]))).toHaveLength(1);
  });
});

describe("client.functions", () => {
  it("queries vm/qfuncs and validates the realm path", async () => {
    const sent: { path: string; data: string }[] = [];
    const client = createGnoClient({
      rpcUrl: "https://rpc.test",
      fetch: (async (_url: string, init: { body: string }) => {
        const params = JSON.parse(init.body).params;
        sent.push({ path: params.path, data: atob(params.data) });
        return { ok: true, status: 200, json: async () => ({ result: { response: { ResponseBase: { Data: btoa(real) } } } }) };
      }) as never,
    });
    const fns = await client.functions("gno.land/r/g1abc/crowdfund");
    expect(sent).toEqual([{ path: "vm/qfuncs", data: "gno.land/r/g1abc/crowdfund" }]);
    expect(fns).toHaveLength(8);
    await expect(client.functions("evil.com/x")).rejects.toThrow(/valid realm path/);
  });
});
