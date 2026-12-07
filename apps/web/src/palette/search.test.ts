import { describe, expect, it } from "vitest";
import { score, search, type Command } from "./search";

const cmd = (id: string, title: string, group = "Action", keywords?: string): Command => ({ id, title, group, ...(keywords ? { keywords } : {}), run() {} });

describe("palette search", () => {
  const all = [cmd("a", "Undo"), cmd("b", "Create campaign", "Node"), cmd("c", "Campaigns", "Node"), cmd("d", "Dark mode", "Action", "theme light")];

  it("matches words in any order and ignores case", () => {
    expect(search(all, "CAMPAIGN create").map((c) => c.id)).toEqual(["b"]);
  });
  it("ranks a prefix above a later match", () => {
    expect(search(all, "camp")[0]?.id).toBe("c");
  });
  it("matches letters in order", () => {
    expect(search(all, "ccamp").map((c) => c.id)).toContain("b");
  });
  it("uses keywords", () => {
    expect(search(all, "theme").map((c) => c.id)).toEqual(["d"]);
  });
  it("returns everything for an empty query and nothing for a miss", () => {
    expect(search(all, "").length).toBe(4);
    expect(search(all, "zzzz")).toEqual([]);
    expect(score("x", "abc")).toBe(0);
  });
});
