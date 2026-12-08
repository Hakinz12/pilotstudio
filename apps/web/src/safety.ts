import type { CallTx } from "@pilotstudio/gno-client";
import { ONYX_CHAIN_ID, TEMPLATE_REALM_OWNER } from "./config";

/*
 * Safety checks around sending transactions. PilotStudio never holds keys: Adena signs. These checks
 * make sure the person sees what is about to be signed, and that a shared or imported app can't quietly
 * point at an unfamiliar realm or the wrong chain.
 */

const KNOWN_KEY = "pilotstudio.trustedRealms.v1";

/** Realms published by the project itself (the studio's templates and demo realm). */
export const isBuiltInRealm = (realmPath: string): boolean => realmPath.startsWith(`gno.land/r/${TEMPLATE_REALM_OWNER}/`);

const readKnown = (): string[] => {
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage?.getItem(KNOWN_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Realms the person has chosen to stop being warned about. Stored in this browser only. */
export const isKnownRealm = (realmPath: string): boolean => isBuiltInRealm(realmPath) || readKnown().includes(realmPath);

export function rememberRealm(realmPath: string): void {
  try {
    const next = [...new Set([...readKnown(), realmPath])].slice(-100);
    globalThis.localStorage?.setItem(KNOWN_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable; the warning just shows again next time.
  }
}

/** Only the Onyx testnet is supported. A transaction on any other chain is refused. */
export const isOnyx = (chainId: unknown): boolean => chainId === ONYX_CHAIN_ID;

export interface CallSummary {
  realmPath: string;
  functionName: string;
  /** Funds attached, in ugnot, or 0n. */
  sendUgnot: bigint;
  args: string[];
  caller: string;
  /** True when the realm is not one of the project's own and not one the person already approved. */
  unfamiliarRealm: boolean;
}

/** What a transaction would do, read from the message that is about to be sent. */
export function summarizeCall(tx: CallTx): CallSummary {
  const { value } = tx.messages[0];
  const match = /^(\d+)ugnot$/.exec(value.send);
  return {
    realmPath: value.pkg_path,
    functionName: value.func,
    sendUgnot: match ? BigInt(match[1] ?? "0") : 0n,
    args: [...value.args],
    caller: value.caller,
    unfamiliarRealm: !isKnownRealm(value.pkg_path),
  };
}
