import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Blueprint } from "./schema.js";

/** JSON with object keys sorted recursively and `undefined` dropped, so equal data always serialises identically. */
export function stableStringify(value: unknown, space?: number): string {
  return JSON.stringify(sortKeys(value), null, space);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}

/**
 * Hash of everything that affects generated code. Canvas positions (`layout`) and the
 * blueprint's own id are excluded, so dragging a node never makes the app look changed.
 */
export function semanticHash(bp: Blueprint): string {
  return sha256Hex(
    stableStringify({
      schemaVersion: bp.schemaVersion,
      name: bp.name,
      network: bp.network,
      nodes: bp.nodes,
      edges: bp.edges,
    }),
  );
}
