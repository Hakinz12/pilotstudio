/*
 * Hosted AI endpoint (Vercel). The provider key lives in the project's environment variables and never
 * reaches the browser. `pnpm build:api` bundles this file, with the workspace packages, into api/assistant.mjs,
 * which is the file Vercel runs.
 */
import { createAdapterFromEnv, createRateLimiter, handleAssistantRequest, type LlmAdapter } from "@pilotstudio/assistant";
import type { IncomingMessage, ServerResponse } from "node:http";

type Req = IncomingMessage & { body?: unknown };

// Kept between calls while the instance stays warm.
const perVisitor = createRateLimiter({ max: 30, windowMs: 60_000 });
// A cap across all visitors, so a burst of traffic cannot run up the AI bill.
const everyone = createRateLimiter({ max: 600, windowMs: 60 * 60_000 });
let llm: LlmAdapter | undefined;

export default async function handler(req: Req, res: ServerResponse): Promise<void> {
  const send = (status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST") return send(405, { ok: false, error: { code: "method", message: "Use POST." } });

  if (!everyone.allow("all")) return send(429, { ok: false, error: { code: "rate_limited", message: "The assistant is busy right now. Try again in a few minutes." } });

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return send(400, { ok: false, error: { code: "bad_request", message: "The request was not valid JSON." } });
    }
  }

  llm ??= createAdapterFromEnv(process.env as Record<string, string | undefined>, {
    onError: (info) => console.error(`[assistant] ${info.provider} returned ${info.status || "a network error"}: ${info.detail}`),
  });
  const forwarded = req.headers["x-forwarded-for"];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
  const result = await handleAssistantRequest(body, { ...(llm ? { llm } : {}), limiter: perVisitor }, ip);
  send(result.status, result.body);
}
