import { describe, expect, it } from "vitest";
import { inkFor, lookStyle } from "./look";

describe("app look", () => {
  it("picks readable text for light and dark brand colours", () => {
    expect(inkFor("#facc15")).toBe("#0b0f14");
    expect(inkFor("#1e3a8a")).toBe("#ffffff");
  });
  it("only styles with a valid accent", () => {
    expect(lookStyle({})).toEqual({});
    expect(lookStyle({ accent: "red" })).toEqual({});
    expect((lookStyle({ accent: "#f472b6" }) as Record<string, string>)["--accent"]).toBe("#f472b6");
  });
});
