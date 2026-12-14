import { createCrowdfundBlueprint, sequentialIds } from "@pilotstudio/blueprint";
import { describe, expect, it } from "vitest";
import { buildSite, crc32, ExportUnavailable, pageFor, zip } from "./exportSite";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const blueprint = () => createCrowdfundBlueprint({ ids: sequentialIds() });

const HTML = `<!doctype html><html><head><meta charset="UTF-8" /><link rel="icon" href="/favicon.svg" /><title>App</title>
<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet" /></head><body><div id="root"></div>
<script type="module" src="/assets/player-1.js"></script><link rel="modulepreload" href="/assets/src-2.js" /><link rel="stylesheet" href="/assets/src-3.css" /></body></html>`;

const SITE: Record<string, string> = {
  "/player.html": HTML,
  "/favicon.svg": "<svg/>",
  "/assets/player-1.js": 'import{a}from"./src-2.js";import("./late-4.js");',
  "/assets/src-2.js": "export const a=1",
  "/assets/late-4.js": "export const b=2",
  "/assets/src-3.css": "@font-face{src:url(/assets/font-5.woff2)}",
  "/assets/font-5.woff2": "FONT",
};
const fakeFetch = (files: Record<string, string>) => async (url: string) => {
  const body = files[url];
  return { ok: body !== undefined, status: body === undefined ? 404 : 200, arrayBuffer: async () => enc(body ?? "").buffer as ArrayBuffer };
};

describe("crc32 and zip", () => {
  it("matches the well-known check value", () => {
    expect(crc32(enc("123456789"))).toBe(0xcbf43926);
  });
  it("writes a readable archive: every name, size and checksum survives", () => {
    const files = [{ path: "a.txt", data: enc("hello") }, { path: "assets/b.js", data: enc("x".repeat(5000)) }, { path: "ünï.txt", data: enc("") }];
    const out = zip(files, new Date(2026, 11, 14, 10, 30, 0));
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(view.getUint32(out.length - 22, true)).toBe(0x06054b50);
    const count = view.getUint16(out.length - 22 + 10, true);
    expect(count).toBe(3);
    let p = view.getUint32(out.length - 22 + 16, true);
    const seen: [string, number, number][] = [];
    for (let i = 0; i < count; i++) {
      expect(view.getUint32(p, true)).toBe(0x02014b50);
      const crc = view.getUint32(p + 16, true);
      const size = view.getUint32(p + 24, true);
      const nameLen = view.getUint16(p + 28, true);
      const offset = view.getUint32(p + 42, true);
      const name = dec(out.subarray(p + 46, p + 46 + nameLen));
      expect(view.getUint32(offset, true)).toBe(0x04034b50);
      const dataAt = offset + 30 + view.getUint16(offset + 26, true);
      expect(crc32(out.subarray(dataAt, dataAt + size))).toBe(crc);
      seen.push([name, size, crc]);
      p += 46 + nameLen;
    }
    expect(seen.map((s) => s[0])).toEqual(["a.txt", "assets/b.js", "ünï.txt"]);
    expect(seen.map((s) => s[1])).toEqual([5, 5000, 0]);
  });
});

describe("the exported page", () => {
  it("embeds the app, points to local files, and cannot be broken out of by app text", () => {
    const bp = blueprint();
    bp.name = 'Evil </script><script>alert(1)</script> "name"';
    const page = pageFor(HTML, bp);
    expect(page).toContain('src="./assets/player-1.js"');
    expect(page).toContain('href="./favicon.svg"');
    expect(page).toContain('href="https://fonts.googleapis.com/css2?family=Inter"');
    expect(page).toContain("window.__PILOTSTUDIO_SITE__=");
    expect(page.match(/<script>/g)?.length).toBe(1);
    expect(page).not.toContain("</script><script>alert(1)");
    expect(page).toContain("<title>Evil &lt;/script&gt;");
  });
});

describe("the exported page keeps special characters", () => {
  it("does not let replacement patterns such as $& or $' change the app's text", () => {
    const bp = blueprint();
    bp.name = "Pay $& then $' now $1";
    const page = pageFor(HTML, bp);
    expect(page).toContain("<title>Pay $&amp; then $' now $1</title>");
    expect(page).toContain(`"name":"Pay $& then $' now $1"`);
  });
});

describe("buildSite", () => {
  it("gathers the page, every script and style it needs (including ones imported by other files), and the hosting files", async () => {
    const files = await buildSite(blueprint(), fakeFetch(SITE));
    const paths = files.map((f) => f.path).sort();
    expect(paths).toEqual(
      ["README.txt", "_redirects", "assets/font-5.woff2", "assets/late-4.js", "assets/player-1.js", "assets/src-2.js", "assets/src-3.css", "blueprint.json", "favicon.svg", "index.html", "vercel.json"].sort(),
    );
    const get = (p: string) => dec(files.find((f) => f.path === p)!.data);
    expect(JSON.parse(get("vercel.json")).rewrites[0]).toEqual({ source: "/rpc", destination: "https://rpc.onyx.testnets.gno.land:443/" });
    expect(get("_redirects")).toBe("/rpc https://rpc.onyx.testnets.gno.land:443/ 200\n");
    expect(JSON.parse(get("blueprint.json")).name).toBe("Crowdfund");
  });

  it("says why on the development server, where the studio's built files do not exist", async () => {
    const dev = { ...SITE, "/player.html": '<script type="module" src="/src/player/main.tsx"></script>' };
    await expect(buildSite(blueprint(), fakeFetch(dev))).rejects.toThrow(/published studio/);
  });

  it("names the file it could not read", async () => {
    const broken = { ...SITE };
    delete broken["/assets/src-2.js"];
    await expect(buildSite(blueprint(), fakeFetch(broken))).rejects.toBeInstanceOf(ExportUnavailable);
    await expect(buildSite(blueprint(), fakeFetch(broken))).rejects.toThrow("/assets/src-2.js");
  });
});
