import { describe, expect, it } from "vitest";
import { normalizeRealmPath } from "./path";

const P = "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund";

describe("normalizeRealmPath", () => {
  it("accepts a plain path and tidies whitespace and trailing slashes", () => {
    expect(normalizeRealmPath(P)).toBe(P);
    expect(normalizeRealmPath(`  ${P}/  `)).toBe(P);
  });

  it("accepts explorer links, with or without a query, hash or render path", () => {
    const tail = "r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund";
    expect(normalizeRealmPath(`https://onyx.testnets.gno.land/${tail}`)).toBe(P);
    expect(normalizeRealmPath(`https://onyx.testnets.gno.land/${tail}?help&__func=ListJSON`)).toBe(P);
    expect(normalizeRealmPath(`http://localhost:8888/${tail}#top`)).toBe(P);
    expect(normalizeRealmPath(`/${tail}`)).toBe(P);
    expect(normalizeRealmPath(tail)).toBe(P);
    expect(normalizeRealmPath(`${P}:campaign/1`)).toBe(P);
  });

  it("rejects things that are not realms", () => {
    for (const bad of ["", "   ", "crowdfund", "gno.land/p/demo/avl", "gno.land/r/demo", "https://example.com/other", "gno.land/r/Demo/Thing", "gno.land/r/a/b c", "javascript:alert(1)"]) {
      expect(normalizeRealmPath(bad)).toBeUndefined();
    }
  });
});
