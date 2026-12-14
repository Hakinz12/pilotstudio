import { describe, expect, it } from "vitest";
import { inkFor, lookStyle, surfaceStyle } from "./look";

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
  it("a theme sets surfaces and text; the accent still wins over the theme's own colour", () => {
    const themed = lookStyle({ theme: "midnight" }) as Record<string, string>;
    expect(themed["--bg"]).toBe("#0b1020");
    expect(themed["--accent"]).toBe("#818cf8");
    const both = lookStyle({ theme: "midnight", accent: "#f472b6" }) as Record<string, string>;
    expect(both["--bg"]).toBe("#0b1020");
    expect(both["--accent"]).toBe("#f472b6");
  });
  it("the studio theme and an empty look change nothing about the surface", () => {
    expect(lookStyle({ theme: "studio" })).toEqual({});
    expect(surfaceStyle({})).toEqual({});
    expect(surfaceStyle({ theme: "paper" })).toMatchObject({ background: "var(--bg)", color: "var(--ink)" });
  });
  it("font and corner choices become variables", () => {
    const s = lookStyle({ font: "serif", radius: "round" }) as Record<string, string>;
    expect(s["--font-sans"]).toContain("Georgia");
    expect(s["--radius"]).toBe("1rem");
  });
});
