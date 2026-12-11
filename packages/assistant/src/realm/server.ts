import { z } from "zod";
import { createGeminiAdapter } from "../gemini.js";
import type { AssistantConfig, HandlerResult } from "../server.js";
import { LlmError, messageSchema, type Message } from "../types.js";
import type { Finding } from "./check.js";
import { runRealmTurn, type RealmDraft } from "./generate.js";

const draftSchema = z.strictObject({
  name: z.string().max(40),
  summary: z.string().max(800),
  code: z.string().max(30_000),
  test: z.string().max(30_000),
});

const requestSchema = z.strictObject({
  message: z.string().trim().min(1, "Describe the realm first.").max(2000, "That description is too long (2000 characters at most)."),
  previous: draftSchema.optional(),
  history: z.array(messageSchema).max(40).default([]),
});

export type RealmResponse =
  | { ok: true; text: string; draft?: RealmDraft; findings: Finding[]; history: Message[] }
  | { ok: false; error: { code: string; message: string } };

export interface RealmHandlerResult extends Omit<HandlerResult, "body"> {
  body: RealmResponse;
}

const fail = (status: number, code: string, message: string): RealmHandlerResult => ({ status, body: { ok: false, error: { code, message } } });

/** Handles one "write a realm" request, independent of the web framework. Nothing is deployed or stored. */
export async function handleRealmRequest(rawBody: unknown, config: AssistantConfig, clientKey: string): Promise<RealmHandlerResult> {
  if (config.limiter && !config.limiter.allow(clientKey)) return fail(429, "rate_limited", "You're sending requests too quickly. Wait a moment and try again.");
  const llm =
    config.llm ??
    (config.apiKey ? createGeminiAdapter({ apiKey: config.apiKey, ...(config.model ? { model: config.model } : {}), ...(config.fetch ? { fetch: config.fetch } : {}) }) : undefined);
  if (!llm) return fail(503, "not_configured", "The assistant isn't set up on this server yet.");

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "bad_request", parsed.error.issues[0]?.message ?? "The request was not understood.");

  try {
    const turn = await runRealmTurn({ message: parsed.data.message, ...(parsed.data.previous ? { previous: parsed.data.previous } : {}), history: parsed.data.history, llm });
    return { status: 200, body: { ok: true, text: turn.text, ...(turn.draft ? { draft: turn.draft } : {}), findings: turn.findings, history: turn.history } };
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
