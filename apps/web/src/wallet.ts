import type { CallTx } from "@pilotstudio/gno-client";
import { useCallback, useEffect, useState } from "react";
import { ONYX_CHAIN_ID, ONYX_CHAIN_NAME, ONYX_RPC_PUBLIC } from "./config";
import { isOnyx } from "./safety";

/*
 * Adena wallet bridge. Adena injects `window.adena`. The calls below follow Adena's documented
 * dApp API (AddEstablish, GetAccount, DoContract); response shapes are read defensively.
 * Adena must have the Onyx network added (chain id onyx-1, RPC https://rpc.onyx.testnets.gno.land:443).
 */

interface AdenaResponse {
  status?: string;
  type?: string;
  message?: string;
  data?: { address?: string; hash?: string; [key: string]: unknown };
}
interface Adena {
  AddEstablish(name: string): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse>;
  DoContract(payload: unknown): Promise<AdenaResponse>;
  GetNetwork?(): Promise<AdenaResponse>;
  AddNetwork?(payload: unknown): Promise<AdenaResponse>;
  SwitchNetwork?(chainId: string): Promise<AdenaResponse>;
}

const adena = (): Adena | undefined => (globalThis as unknown as { adena?: Adena }).adena;
const SITE_NAME = "PilotStudio";

export class WalletError extends Error {}

/**
 * Makes sure Adena is on the Onyx testnet. A wallet on another network has no account (or no funds) on
 * Onyx, which shows up as "insufficient funds" or InvalidPubKeyError, so fail early with a clear message.
 */
async function ensureOnyx(wallet: Adena): Promise<void> {
  if (!wallet.GetNetwork) return;
  const current = (await wallet.GetNetwork().catch(() => undefined))?.data?.["chainId"];
  if (current === ONYX_CHAIN_ID) return;
  await wallet.AddNetwork?.({ chainId: ONYX_CHAIN_ID, chainName: ONYX_CHAIN_NAME, rpcUrl: ONYX_RPC_PUBLIC }).catch(() => undefined);
  const switched = await wallet.SwitchNetwork?.(ONYX_CHAIN_ID).catch(() => undefined);
  const now = (await wallet.GetNetwork().catch(() => undefined))?.data?.["chainId"];
  if (switched?.status === "failure" || now !== ONYX_CHAIN_ID) {
    throw new WalletError(
      `Adena is on ${typeof current === "string" ? current : "another network"}. Open Adena, add the Onyx testnet (chain id ${ONYX_CHAIN_ID}, RPC ${ONYX_RPC_PUBLIC}) and switch to it, then try again.`,
    );
  }
}

export interface WalletState {
  installed: boolean;
  address?: string;
  connecting: boolean;
  error?: string;
  connect(): Promise<void>;
  disconnect(): void;
  send(tx: CallTx): Promise<string>;
}

export function useWallet(): WalletState {
  const [address, setAddress] = useState<string>();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string>();
  const [installed, setInstalled] = useState(() => adena() !== undefined);

  // The extension can inject itself after the page loads.
  useEffect(() => {
    if (installed) return;
    const timer = setInterval(() => adena() && (setInstalled(true), clearInterval(timer)), 500);
    return () => clearInterval(timer);
  }, [installed]);

  const connect = useCallback(async () => {
    const wallet = adena();
    if (!wallet) {
      setError("Adena wallet was not found. Install the Adena extension, then reload.");
      return;
    }
    setConnecting(true);
    setError(undefined);
    try {
      const established = await wallet.AddEstablish(SITE_NAME);
      // Adena reports "already connected" as a failure, but then GetAccount works, so carry on.
      const already = established.type === "ALREADY_CONNECTED" || /already connected/i.test(established.message ?? "");
      if (established.status === "failure" && !already) throw new WalletError(established.message ?? "The connection was declined.");
      await ensureOnyx(wallet);
      const account = await wallet.GetAccount();
      const found = account.data?.address;
      if (account.status === "failure" || !found) throw new WalletError(account.message ?? "Could not read the account.");
      setAddress(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not connect to Adena.");
    } finally {
      setConnecting(false);
    }
  }, []);

  const send = useCallback(async (tx: CallTx) => {
    const wallet = adena();
    if (!wallet) throw new WalletError("Adena wallet was not found.");
    await ensureOnyx(wallet);
    // Network lock: only the Onyx testnet is supported, so refuse anything else even if switching appeared to work.
    if (wallet.GetNetwork) {
      const chain = (await wallet.GetNetwork().catch(() => undefined))?.data?.["chainId"];
      if (!isOnyx(chain)) throw new WalletError(`Refusing to send: Adena is on ${typeof chain === "string" ? chain : "an unknown network"}. PilotStudio only sends transactions on the Onyx testnet (${ONYX_CHAIN_ID}).`);
    }
    const result = await wallet.DoContract(tx);
    if (result.status === "failure") throw new WalletError(result.message ?? "The transaction was rejected.");
    return result.data?.hash ?? "";
  }, []);

  return { installed, ...(address ? { address } : {}), connecting, ...(error ? { error } : {}), connect, disconnect: () => setAddress(undefined), send };
}
