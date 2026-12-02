import type { CallTx } from "@pilotstudio/gno-client";
import { useCallback, useEffect, useState } from "react";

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
}

const adena = (): Adena | undefined => (globalThis as unknown as { adena?: Adena }).adena;
const SITE_NAME = "PilotStudio";

export class WalletError extends Error {}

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
    const result = await wallet.DoContract(tx);
    if (result.status === "failure") throw new WalletError(result.message ?? "The transaction was rejected.");
    return result.data?.hash ?? "";
  }, []);

  return { installed, ...(address ? { address } : {}), connecting, ...(error ? { error } : {}), connect, disconnect: () => setAddress(undefined), send };
}
