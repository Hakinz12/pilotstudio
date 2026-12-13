export type RpcErrorKind = "network" | "http" | "rpc" | "query";

export class GnoRpcError extends Error {
  readonly kind: RpcErrorKind;
  readonly status?: number;
  constructor(kind: RpcErrorKind, message: string, status?: number) {
    super(message);
    this.name = "GnoRpcError";
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

/** The subset of `fetch` the client needs, so tests and server proxies can supply their own. */
export type FetchLike = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface AbciOptions {
  rpcUrl: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

let nextId = 1;

/** Runs one `abci_query` over JSON-RPC and returns the decoded `ResponseBase.Data` as text. */
export async function abciQuery(options: AbciOptions, path: string, data: string): Promise<string> {
  const doFetch = options.fetch ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!doFetch) throw new GnoRpcError("network", "No fetch implementation is available.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  let body: unknown;
  try {
    const response = await doFetch(options.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: nextId++,
        method: "abci_query",
        params: { path, data: bytesToBase64(new TextEncoder().encode(data)) },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const hint =
        response.status === 403
          ? " This node does not allow code execution queries; try a different RPC endpoint."
          : "";
      throw new GnoRpcError("http", `The RPC node answered HTTP ${response.status}.${hint}`, response.status);
    }
    body = await response.json();
  } catch (error) {
    if (error instanceof GnoRpcError) throw error;
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new GnoRpcError(
      "network",
      aborted
        ? "The RPC node did not answer in time."
        : "Could not reach the RPC node. Check your connection, or that the node allows requests from this page (CORS).",
    );
  } finally {
    clearTimeout(timer);
  }

  const reply = body as {
    error?: { message?: string; data?: string };
    result?: { response?: { ResponseBase?: { Error?: unknown; Data?: string | null; Log?: string } } };
  };
  if (reply.error) {
    throw new GnoRpcError("rpc", [reply.error.message, reply.error.data].filter(Boolean).join(": ") || "RPC error.");
  }
  const base = reply.result?.response?.ResponseBase;
  if (!base) throw new GnoRpcError("rpc", "Unexpected response from the RPC node.");
  if (base.Error) {
    throw new GnoRpcError("query", cleanLog(base.Log) || "The query failed.");
  }
  return base.Data ? new TextDecoder().decode(base64ToBytes(base.Data)) : "";
}

/**
 * Chain error logs are multi-line: a "--= Error =--" banner, then lines such as "Data: ..." and "Msg: ...",
 * then a stack trace. Keep the lines that say what went wrong.
 */
export function cleanLog(log: string | undefined): string {
  if (!log) return "";
  const lines = log.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !/^--=.*=--$/.test(l));
  const stackAt = lines.findIndex((l) => /^(stacktrace|stack|goroutine)\b/i.test(l));
  const meaningful = (stackAt === -1 ? lines : lines.slice(0, stackAt)).slice(0, 3).join(" ");
  const text = meaningful || lines[0] || "";
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}
