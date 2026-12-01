import { describe, expect, it } from "vitest";
import {
  ADDRESS,
  ArgError,
  buildCallExpr,
  buildCallTx,
  coerceArg,
  formatGnot,
  goQuote,
  parseGnot,
  toGnokeyCommand,
  ugnotFromCoins,
} from "../src/index.js";

const ADDR = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
const REALM = "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/crowdfund";

const argError = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ArgError) return e;
    throw e;
  }
  throw new Error("expected ArgError");
};

describe("coerceArg", () => {
  it("accepts canonical values and normalises integers", () => {
    expect(coerceArg("int", " 42 ").text).toBe("42");
    expect(coerceArg("int64", "-0007").text).toBe("-7");
    expect(coerceArg("int", 5).text).toBe("5");
    expect(coerceArg("bool", true).text).toBe("true");
    expect(coerceArg("bool", "false").text).toBe("false");
    expect(coerceArg("string", 'he said "hi"').text).toBe('he said "hi"');
    expect(coerceArg("address", ADDR).text).toBe(ADDR);
  });

  it("rejects anything that is not a plain integer, with the field name in the message", () => {
    for (const bad of ["1.5", "1e3", "0x10", "+5", "5)", "1); evil(", "", "abc", "٣", "--1", "9223372036854775808"]) {
      expect(argError(() => coerceArg("int64", bad, "goal")).message, bad).toContain('"goal"');
    }
    expect(argError(() => coerceArg("int", 1.5, "n")).param).toBe("n");
    expect(argError(() => coerceArg("int", Number.MAX_SAFE_INTEGER + 2, "n")).param).toBe("n");
  });

  it("accepts the int64 limits and nothing beyond", () => {
    expect(coerceArg("int64", "9223372036854775807").text).toBe("9223372036854775807");
    expect(coerceArg("int64", "-9223372036854775808").text).toBe("-9223372036854775808");
    expect(() => coerceArg("int64", "-9223372036854775809")).toThrow(ArgError);
  });

  it("rejects bad booleans, addresses and strings", () => {
    expect(() => coerceArg("bool", "yes")).toThrow(ArgError);
    expect(() => coerceArg("address", "g1short")).toThrow(ArgError);
    expect(() => coerceArg("address", `${ADDR}x`)).toThrow(ArgError);
    expect(() => coerceArg("address", ADDR.replace("g1", "cosmos1"))).toThrow(ArgError);
    expect(() => coerceArg("string", 5)).toThrow(ArgError);
    expect(() => coerceArg("string", "a\u0000b")).toThrow(ArgError);
    expect(() => coerceArg("string", "x".repeat(10_001))).toThrow(ArgError);
    expect(() => coerceArg("string", "bad \ud800 surrogate")).toThrow(ArgError);
    expect(ADDRESS.test(ADDR)).toBe(true);
  });
});

describe("goQuote and buildCallExpr (expression injection)", () => {
  it("escapes quotes, backslashes and control characters", () => {
    expect(goQuote('a"b\\c\nd\te')).toBe('"a\\"b\\\\c\\nd\\te"');
    expect(goQuote("\u0001\u007f")).toBe('"\\x01\\x7f"');
    expect(goQuote("héllo ✓")).toBe('"héllo ✓"');
  });

  it("keeps hostile strings inside a single string literal", () => {
    const hostile = '"); panic("x"); ("';
    const expr = buildCallExpr(REALM, "Echo", [coerceArg("string", hostile)]);
    expect(expr).toBe(`${REALM}.Echo("\\"); panic(\\"x\\"); (\\"")`);
    // Everything after the opening parenthesis must be exactly one literal: no unescaped quote inside.
    const inner = expr.slice(expr.indexOf("(") + 1, -1);
    expect(inner.slice(1, -1).replace(/\\./g, "")).not.toContain('"');
  });

  it("builds calls for each parameter type", () => {
    const expr = buildCallExpr(REALM, "Mix", [
      coerceArg("string", "a"),
      coerceArg("int", "1"),
      coerceArg("int64", "-2"),
      coerceArg("bool", "true"),
      coerceArg("address", ADDR),
    ]);
    expect(expr).toBe(`${REALM}.Mix("a", 1, -2, true, address("${ADDR}"))`);
    expect(buildCallExpr(REALM, "ListJSON", [])).toBe(`${REALM}.ListJSON()`);
  });

  it("refuses a hand-built argument that skipped validation", () => {
    expect(() => buildCallExpr(REALM, "F", [{ type: "int", text: "1); evil(" }])).toThrow(ArgError);
    expect(() => buildCallExpr(REALM, "F", [{ type: "address", text: `${ADDR}"+x` }])).toThrow(ArgError);
  });

  it("refuses bad realm paths and function names", () => {
    expect(() => buildCallExpr("gno.land/p/demo/avl", "Get", [])).toThrow(ArgError);
    expect(() => buildCallExpr("https://evil.example/r/a/b", "Get", [])).toThrow(ArgError);
    expect(() => buildCallExpr(REALM, "lower", [])).toThrow(ArgError);
    expect(() => buildCallExpr(REALM, "A(); B", [])).toThrow(ArgError);
  });
});

describe("GNOT amounts", () => {
  it("parses exactly, with no floating point", () => {
    expect(parseGnot("1")).toBe(1_000_000n);
    expect(parseGnot("0.000001")).toBe(1n);
    expect(parseGnot(" 12.5 ")).toBe(12_500_000n);
    expect(parseGnot("0.1")).toBe(100_000n);
    expect(parseGnot("999999999999.999999")).toBe(999_999_999_999_999_999n);
  });

  it("rejects zero, negatives, exponents, extra decimals and junk", () => {
    for (const bad of ["0", "0.0", "-1", "1e3", "1.1234567", ".5", "1.", "1,5", "abc", "", "1 2", "1000000000000"]) {
      expect(() => parseGnot(bad), bad).toThrow(RangeError);
    }
  });

  it("formats like the realm does and round-trips", () => {
    expect(formatGnot(1_500_000n)).toBe("1.5");
    expect(formatGnot(1n)).toBe("0.000001");
    expect(formatGnot(2_000_000)).toBe("2");
    expect(formatGnot("123456789")).toBe("123.456789");
    for (const text of ["1", "0.5", "42.000001", "7.25"]) expect(formatGnot(parseGnot(text))).toBe(text);
  });

  it("reads ugnot out of a coin string", () => {
    expect(ugnotFromCoins("1000000ugnot")).toBe(1_000_000n);
    expect(ugnotFromCoins("5foo,2500ugnot")).toBe(2500n);
    expect(ugnotFromCoins("")).toBe(0n);
    expect(ugnotFromCoins("12notugnot")).toBe(0n);
  });
});

describe("transactions", () => {
  it("builds the m_call message Adena expects", () => {
    const tx = buildCallTx({
      caller: ADDR,
      realmPath: REALM,
      functionName: "Contribute",
      args: [coerceArg("int", "3")],
      sendUgnot: 1_500_000n,
    });
    expect(tx.messages[0]).toEqual({
      type: "/vm.m_call",
      value: { caller: ADDR, send: "1500000ugnot", pkg_path: REALM, func: "Contribute", args: ["3"] },
    });
    expect(tx.gasFee).toBe(2000);
    expect(tx.gasWanted).toBe(3_000_000);
  });

  it("sends nothing by default and refuses invalid input", () => {
    const tx = buildCallTx({ caller: ADDR, realmPath: REALM, functionName: "Refund", args: [coerceArg("int", "1")] });
    expect(tx.messages[0].value.send).toBe("");
    expect(() => buildCallTx({ caller: "nope", realmPath: REALM, functionName: "X", args: [] })).toThrow(ArgError);
    expect(() => buildCallTx({ caller: ADDR, realmPath: REALM, functionName: "X", args: [], sendUgnot: 0n })).toThrow(ArgError);
    expect(() => buildCallTx({ caller: ADDR, realmPath: REALM, functionName: "x", args: [] })).toThrow(ArgError);
    expect(() => buildCallTx({ caller: ADDR, realmPath: REALM, functionName: "X", args: [{ type: "int", text: "1;" }] })).toThrow(ArgError);
  });

  it("prints an equivalent gnokey command with safe shell quoting", () => {
    const tx = buildCallTx({
      caller: ADDR,
      realmPath: REALM,
      functionName: "CreateCampaign",
      args: [coerceArg("string", "Bob's $garden"), coerceArg("int64", "2000000")],
    });
    const cmd = toGnokeyCommand(tx, "onyx-1", "https://rpc.onyx.testnets.gno.land:443", "mykey");
    expect(cmd).toContain("-func CreateCampaign");
    expect(cmd).toContain(`-args 'Bob'\\''s $garden'`);
    expect(cmd).toContain("-args '2000000'");
    expect(cmd).not.toContain("-send");
    expect(cmd.endsWith(" 'mykey'")).toBe(true);
  });
});
