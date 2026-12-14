import { serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";

/*
 * "Download the site": the finished app as a folder of static files. It is the same player the studio hosts,
 * plus the app's blueprint written into index.html, so it opens with no studio and no account. Everything is
 * copied from the studio's own built files, so this only works on the built site (not the dev server).
 */

export interface SiteFile {
  path: string;
  data: Uint8Array;
}

/** The reason the export cannot run, in words for a person. */
export class ExportUnavailable extends Error {}

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Root-relative files an HTML page loads from its own site (`/assets/x.js`, `/favicon.svg`). */
const LOCAL_REF = /((?:src|href)=")(\/(?!\/)[^"]+)(")/g;

/** The Preview and the player read this global first, so the exported site never needs the studio's storage. */
export const SITE_GLOBAL = "__PILOTSTUDIO_SITE__";

export function pageFor(html: string, blueprint: Blueprint): string {
  const data = JSON.stringify(JSON.parse(serializeBlueprint(blueprint)))
    .replace(/</g, "\\u003c")
    .replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028")
    .replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
  return html
    .replace(LOCAL_REF, (_m, a: string, path: string, b: string) => `${a}.${path}${b}`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(blueprint.name)}</title>`)
    .replace("<head>", () => `<head>\n    <script>window.${SITE_GLOBAL}=${data};</script>`);
}

/** Every file a page or script points at that lives on the same site, found by reading the files themselves. */
async function collect(html: string, get: (path: string) => Promise<Uint8Array>): Promise<SiteFile[]> {
  const seen = new Map<string, Uint8Array>();
  const queue: string[] = [...html.matchAll(LOCAL_REF)].map((m) => m[2]!);
  while (queue.length > 0) {
    const path = queue.shift()!.split("?")[0]!.split("#")[0]!;
    if (seen.has(path)) continue;
    const data = await get(path);
    seen.set(path, data);
    if (/\.(js|css)$/.test(path)) {
      const text = decode(data);
      const dir = path.slice(0, path.lastIndexOf("/") + 1);
      for (const m of text.matchAll(/["'`](\.\/[A-Za-z0-9_.\-]+\.(?:js|css))["'`]/g)) queue.push(dir + m[1]!.slice(2));
      for (const m of text.matchAll(/url\(\s*["']?(\/[^)"'\s]+)["']?\s*\)/g)) queue.push(m[1]!);
    }
  }
  return [...seen].map(([path, data]) => ({ path: path.slice(1), data }));
}

function readme(blueprint: Blueprint): string {
  return `${blueprint.name}
${"=".repeat(blueprint.name.length)}

This folder is a finished website made with PilotStudio. It talks to the Gno realm(s) of the app on ${blueprint.network.chainId}.
Visitors need the Adena wallet to send transactions; reading works without it.

How to put it online
--------------------
Vercel:   drop this folder into a new project (or run "vercel" inside it). vercel.json is already set up.
Netlify:  drag this folder onto https://app.netlify.com/drop. The _redirects file is already set up.
Other:    any static host works if it can forward the path /rpc to ${blueprint.network.rpcUrl}
          (the site reads the chain through /rpc on its own address so that no browser CORS setting is needed).
          Without that forwarding the pages open but live data cannot load.

It must be served over http(s). Opening index.html straight from disk will not work.

What is inside
--------------
index.html     the site, with the app's design and structure stored in it
assets/        the site's code and styles
blueprint.json the same app as plain data. Open it in PilotStudio (Code tab) to change the design later.
`;
}

/** Builds the files of the exported site. `fetcher` is the browser's fetch; it is a parameter so tests can fake the studio. */
export async function buildSite(blueprint: Blueprint, fetcher: Fetcher = (u) => fetch(u)): Promise<SiteFile[]> {
  const get = async (path: string): Promise<Uint8Array> => {
    let res;
    try {
      res = await fetcher(path);
    } catch {
      throw new ExportUnavailable(`Could not read ${path} from the studio. Check your connection and try again.`);
    }
    if (!res.ok) throw new ExportUnavailable(`Could not read ${path} from the studio (it answered ${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  };
  const html = decode(await get("/player.html"));
  if (html.includes("/src/player/main")) {
    throw new ExportUnavailable("Downloading the site works on the published studio, not on the development server. Open the studio on its website and try again.");
  }
  const files = await collect(html, get);
  const rpcHost = blueprint.network.rpcUrl.replace(/\/+$/, "") + "/";
  return [
    { path: "index.html", data: utf8(pageFor(html, blueprint)) },
    ...files,
    { path: "blueprint.json", data: utf8(serializeBlueprint(blueprint)) },
    { path: "vercel.json", data: utf8(JSON.stringify({ rewrites: [{ source: "/rpc", destination: rpcHost }] }, null, 2) + "\n") },
    { path: "_redirects", data: utf8(`/rpc ${rpcHost} 200\n`) },
    { path: "README.txt", data: utf8(readme(blueprint)) },
  ];
}

// ---- a minimal zip writer (stored, not compressed) --------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: SiteFile[], now = new Date()): Uint8Array {
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = (Math.max(now.getFullYear() - 1980, 0) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = utf8(file.path);
    const crc = crc32(file.data);
    const local = new Uint8Array(30 + name.length + file.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // names are UTF-8
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, file.data.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(file.data, 30 + name.length);
    locals.push(local);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, file.data.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Builds the site and hands it to the browser as a .zip download. */
export async function downloadSite(blueprint: Blueprint): Promise<void> {
  const files = await buildSite(blueprint);
  const blob = new Blob([zip(files) as BlobPart], { type: "application/zip" });
  const slug = blueprint.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${slug}-site.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
