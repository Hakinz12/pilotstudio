import { createCrowdfundBlueprint, serializeBlueprint } from "@pilotstudio/blueprint";
import { describe, expect, it, test } from "vitest";
import { decodeBlueprint, embedSnippet, embedUrl, encodeBlueprint } from "./share";

test("a blueprint survives the trip through an app link", async () => {
  const bp = createCrowdfundBlueprint({ realmPath: "gno.land/r/g1abc/crowdfund", name: "Crowdfund" });
  const encoded = await encodeBlueprint(bp);
  expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(serializeBlueprint(await decodeBlueprint(encoded))).toBe(serializeBlueprint(bp));
  console.log("link payload chars:", encoded.length);
});

test("garbage in the link gives an error, not a crash", async () => {
  await expect(decodeBlueprint("not-a-real-payload")).rejects.toThrow();
});


describe("embedding", () => {
  const url = "https://pilotstudio.vercel.app/player.html#bp=abc";
  it("adds embed mode before the hash", () => {
    expect(embedUrl(url)).toBe("https://pilotstudio.vercel.app/player.html?embed=1#bp=abc");
  });
  it("builds an iframe and escapes the title", () => {
    const html = embedSnippet(url, 'My "app" <3');
    expect(html).toContain('src="https://pilotstudio.vercel.app/player.html?embed=1#bp=abc"');
    expect(html).toContain('title="My &quot;app&quot; &lt;3"');
    expect(html.startsWith("<iframe ")).toBe(true);
  });
});

describe("short embedding", () => {
  it("embeds a short link in embed mode", async () => {
    const { shortEmbedSnippet } = await import("./share");
    const html = shortEmbedSnippet("https://pilotstudio.vercel.app/a/7", "My <app>");
    expect(html).toContain('src="https://pilotstudio.vercel.app/a/7?embed=1"');
    expect(html).toContain('title="My &lt;app&gt;"');
  });
});
