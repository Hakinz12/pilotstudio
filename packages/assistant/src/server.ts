import { BlueprintError, parseBlueprint } from "@pilotstudio/blueprint";
import { REALM_PATH } from "@pilotstudio/gno-client";
import { z } from "zod";
import { catalogForTemplate } from "./catalog.js";
import { createGeminiAdapter, type GeminiFetch } from "./gemini.js";
import { runAssistantTurn, type Proposal } from "./turn.js";
import { LlmError, messageSchema, type LlmAdapter, type Message } from "./types.js";

export interface RateLimiter {
  allow(key: string, now?: number): boolean;
}

/** A simple in-memory sliding window. Per server instance only, which is enough to blunt casual abuse. */
export function createRateLimiter(options: { max: number; windowMs: number }): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    allow(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < options.windowMs);
      if (recent.length >= options.max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > 5000) {
        for (const [k, times] of hits) if (times.every((t) => now - t >= options.windowMs)) hits.delete(k);
      }
      return true;
    },
  };
}

export interface AssistantConfig {
  /** The Gemini API key. Read from the server's environment, never sent to a browser. */
  apiKey?: string;
  model?: string;
  fetch?: GeminiFetch;
  /** Replaces the Gemini adapter, for tests. */
  llm?: LlmAdapter;
  limiter?: RateLimiter;
}

const requestSchema = z.strictObject({
  blueprint: z.unknown(),
  history: z.array(messageSchema).max(60).default([]),
  message: z.string().trim().min(1, "Write a message first.").max(2000, "That message is too long (2000 characters at most)."),
  catalogs: z
    .array(
      z.strictObject({
        template: z.enum(["crowdfund", "counter"]),
        realmPath: z.string().regex(REALM_PATH, "That is not a valid realm path."),
      }),
    )
    .max(3)
    .default([]),
});

export type AssistantResponse =
  | { ok: true; text: string; proposal?: Proposal; history: Message[] }
  | { ok: false; error: { code: string; message: string } };

export interface HandlerResult {
  status: number;
  body: AssistantResponse;
}

const fail = (status: number, code: string, message: string): HandlerResult => ({ status, body: { ok: false, error: { code, message } } });

export const MAX_NODES = 300;
export const MAX_EDGES = 600;

/**
 * Handles one assistant request, independent of the web framework. `clientKey` identifies the caller for rate
 * limiting (an IP address, say). The response never contains the API key or internal error details.
 */
export async function handleAssistantRequest(rawBody: unknown, config: AssistantConfig, clientKey: string): Promise<HandlerResult> {
  if (config.limiter && !config.limiter.allow(clientKey)) {
    return fail(429, "rate_limited", "You're sending messages too quickly. Wait a moment and try again.");
  }
  const llm =
    config.llm ??
    (config.apiKey
      ? createGeminiAdapter({ apiKey: config.apiKey, ...(config.model ? { model: config.model } : {}), ...(config.fetch ? { fetch: config.fetch } : {}) })
      : undefined);
  if (!llm) return fail(503, "not_configured", "The assistant isn't set up on this server yet.");

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return fail(400, "bad_request", parsed.error.issues[0]?.message ?? "The request was not understood.");
  }
  const { history, message, catalogs } = parsed.data;

  let blueprint;
  try {
    blueprint = parseBlueprint(parsed.data.blueprint);
  } catch (error) {
    const detail = error instanceof BlueprintError ? ` ${error.message}` : "";
    return fail(400, "bad_blueprint", `The blueprint could not be read.${detail}`.slice(0, 400));
  }
  if (Object.keys(blueprint.nodes).length > MAX_NODES || Object.keys(blueprint.edges).length > MAX_EDGES) {
    return fail(400, "too_large", "This blueprint is too large for the assistant.");
  }

  try {
    const turn = await runAssistantTurn({
      blueprint,
      history,
      userMessage: message,
      catalogs: catalogs.map((c) => catalogForTemplate(c.template, c.realmPath)),
      llm,
    });
    return {
      status: 200,
      body: { ok: true, text: turn.text, ...(turn.proposal ? { proposal: turn.proposal } : {}), history: turn.history },
    };
  } catch (error) {
    if (error instanceof LlmError) {
      switch (error.kind) {
        case "rate_limited":
          return fail(429, "assistant_busy", error.message);
        case "auth":
          return fail(503, "not_configured", "The assistant isn't set up correctly on this server.");
        case "blocked":
          return fail(422, "declined", error.message);
        default:
          return fail(502, "assistant_unavailable", error.message);
      }
    }
    return fail(500, "internal", "Something went wrong on the server.");
  }
}
