import { LlmError, type LlmAdapter, type LlmRequest, type LlmResponse, type Message, type Part } from "./types.js";

/** Example model from Google's docs. Model names change often, so deployments should set GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const LOCAL_ID = "local_";

export type GeminiFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  fetch?: GeminiFetch;
  baseUrl?: string;
  timeoutMs?: number;
  /** Called with the provider's own error text (key removed) so the server can log it. */
  onError?: (info: { status: number; detail: string }) => void;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  thought_signature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: unknown };
}

export function createGeminiAdapter(options: GeminiOptions): LlmAdapter {
  const model = options.model ?? DEFAULT_GEMINI_MODEL;
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(model)) throw new Error(`Invalid Gemini model name "${model}".`);
  const doFetch = options.fetch ?? (globalThis.fetch as unknown as GeminiFetch);
  const url = `${options.baseUrl ?? BASE_URL}/models/${model}:generateContent`;

  return {
    async generate(request: LlmRequest): Promise<LlmResponse> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
      let status = 0;
      let payload: unknown;
      try {
        // The key travels only in this header, never in the URL, and never appears in an error message.
        const response = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          body: JSON.stringify(toRequestBody(request)),
          signal: controller.signal,
        });
        status = response.status;
        payload = await response.json().catch(() => undefined);
        if (!response.ok) {
          const text = (payload as { error?: { message?: unknown } } | undefined)?.error?.message;
          const raw = typeof text === "string" ? text : "";
          options.onError?.({ status, detail: (options.apiKey.length >= 6 ? raw.split(options.apiKey).join("[key]") : raw).slice(0, 600) });
          throw httpError(status, payload);
        }
      } catch (error) {
        if (error instanceof LlmError) throw error;
        const aborted = error instanceof Error && error.name === "AbortError";
        throw new LlmError("unavailable", aborted ? "The AI took too long to answer." : "Could not reach the AI service.");
      } finally {
        clearTimeout(timer);
      }
      return fromResponseBody(payload);
    },
  };
}

function toRequestBody(request: LlmRequest): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: request.messages.map(toContent),
    ...(request.tools.length > 0
      ? {
          tools: [{ functionDeclarations: request.tools }],
          toolConfig: { functionCallingConfig: { mode: "AUTO" } },
        }
      : {}),
  };
}

function toContent(message: Message): { role: string; parts: GeminiPart[] } {
  return { role: message.role, parts: message.parts.map(toPart) };
}

function toPart(part: Part): GeminiPart {
  switch (part.type) {
    case "text":
      return { text: part.text, ...(part.signature ? { thoughtSignature: part.signature } : {}) };
    case "tool_call":
      return {
        functionCall: { ...(part.id.startsWith(LOCAL_ID) ? {} : { id: part.id }), name: part.name, args: part.args },
        // Gemini 3 requires the signature to come back attached to the very part it arrived on.
        ...(part.signature ? { thoughtSignature: part.signature } : {}),
      };
    case "tool_result":
      return {
        functionResponse: {
          ...(part.id.startsWith(LOCAL_ID) ? {} : { id: part.id }),
          name: part.name,
          response: { result: part.result },
        },
      };
  }
}

function httpError(status: number, payload: unknown): LlmError {
  const message = (payload as { error?: { message?: string } } | undefined)?.error?.message ?? "";
  if (status === 429) return new LlmError("rate_limited", "The AI is busy right now. Try again in a moment.");
  if (status === 401 || status === 403 || /api key/i.test(message)) {
    return new LlmError("auth", "The AI service rejected the server's credentials.");
  }
  if (status >= 500) return new LlmError("unavailable", "The AI service had a problem. Try again shortly.");
  return new LlmError("bad_request", "The AI service could not process this request.");
}

function fromResponseBody(payload: unknown): LlmResponse {
  const body = payload as
    | {
        promptFeedback?: { blockReason?: string };
        candidates?: { finishReason?: string; content?: { parts?: GeminiPart[] } }[];
      }
    | undefined;
  const candidate = body?.candidates?.[0];
  if (!candidate) {
    if (body?.promptFeedback?.blockReason) throw new LlmError("blocked", "The AI declined to answer that request.");
    throw new LlmError("empty", "The AI returned nothing.");
  }

  const parts: Part[] = [];
  for (const [index, raw] of (candidate.content?.parts ?? []).entries()) {
    if (raw.thought) continue;
    const signature = raw.thoughtSignature ?? raw.thought_signature;
    if (raw.functionCall?.name) {
      parts.push({
        type: "tool_call",
        id: raw.functionCall.id ?? `${LOCAL_ID}${index}`,
        name: raw.functionCall.name,
        args: raw.functionCall.args ?? {},
        ...(signature ? { signature } : {}),
      });
    } else if (typeof raw.text === "string") {
      parts.push({ type: "text", text: raw.text, ...(signature ? { signature } : {}) });
    }
  }
  if (parts.length === 0) {
    const reason = candidate.finishReason ?? "";
    if (/SAFETY|PROHIBITED|BLOCK/i.test(reason)) throw new LlmError("blocked", "The AI declined to answer that request.");
    throw new LlmError("empty", "The AI returned nothing.");
  }
  return { parts, ...(candidate.finishReason ? { finishReason: candidate.finishReason } : {}) };
}
