import { parseBlueprint, serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";

/** A finished app travels inside its own link: the blueprint, gzipped and base64url encoded, after `#bp=`. */

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64Url = (text: string): Uint8Array => {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeBlueprint(blueprint: Blueprint): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(serializeBlueprint(blueprint)), new CompressionStream("gzip"));
  return toBase64Url(packed);
}

export async function decodeBlueprint(encoded: string): Promise<Blueprint> {
  let json: unknown;
  try {
    const bytes = await pipe(fromBase64Url(encoded), new DecompressionStream("gzip"));
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("This app link is damaged or incomplete. Ask for a fresh link.");
  }
  return parseBlueprint(json);
}

/** Link to the finished app page, relative to wherever the studio is hosted. */
export async function playerUrl(blueprint: Blueprint): Promise<string> {
  return `${location.origin}/player.html#bp=${await encodeBlueprint(blueprint)}`;
}

/** The player link in embed mode: no page header, tighter padding, a small credit line. */
export const embedUrl = (url: string): string => url.replace("/player.html#", "/player.html?embed=1#");

const escapeAttr = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** HTML that puts the finished app inside any web page. */
export const embedSnippet = (url: string, title: string, height = 640): string => iframeHtml(embedUrl(url), title, height);

/** The same for a short link such as https://host/a/7 */
export const shortEmbedSnippet = (shortUrl: string, title: string, height = 640): string => iframeHtml(`${shortUrl}?embed=1`, title, height);

function iframeHtml(src: string, title: string, height: number): string {
  return `<iframe src="${escapeAttr(src)}" title="${escapeAttr(title)}" width="100%" height="${height}" style="border:0;border-radius:12px;max-width:640px" loading="lazy" allow="clipboard-write"></iframe>`;
}
