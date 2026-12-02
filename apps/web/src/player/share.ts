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
