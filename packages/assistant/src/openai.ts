import { LlmError, type LlmAdapter, type LlmRequest, type LlmResponse, type Message, type Part } from "./types.js";

/*
 * Adapter for any provider that speaks the OpenAI "chat completions" format with tool calling:
 * Groq, OpenRouter, Mistral, Together, a local Ollama or LM Studio server, and Google's own
 * OpenAI-compatible endpoint. Only the base URL, model name and key differ.
 */

export type OpenAiFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface ProviderErrorInfo {
  status: number;
  /** The provider's own error text with the API key removed. For server logs only; never sent to a browser. */
  detail: string;
}

export interface OpenAiOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetch?: OpenAiFetch;
  timeoutMs?: number;
  onError?: (info: ProviderErrorInfo) => void;
}

export function createOpenAiAdapter(options: OpenAiOptions): LlmAdapter {
  const baseUrl = normaliseBaseUrl(options.baseUrl);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/.test(options.model)) throw new Error(`Invalid model name "${options.model}".`);
  const doFetch = options.fetch ?? (globalThis.fetch as unknown as OpenAiFetch);

  return {
    async generate(request: LlmRequest): Promise<LlmResponse> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
      let payload: unknown;
      try {
        const response = await doFetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
          body: JSON.stringify(toRequestBody(options.model, request)),
          signal: controller.signal,
        });
        payload = await response.json().catch(() => undefined);
        if (!response.ok) {
          const detail = redact(errorText(payload), options.apiKey);
          options.onError?.({ status: response.status, detail });
          throw httpError(response.status, detail);
        }
      } catch (error) {
        if (error instanceof LlmError) throw error;
        const aborted = error instanceof Error && error.name === "AbortError";
        options.onError?.({ status: 0, detail: aborted ? "timed out" : redact(describeFetchError(error), options.apiKey) });
        throw new LlmError("unavailable", aborted ? "The AI took too long to answer." : "Could not reach the AI service.");
      } finally {
        clearTimeout(timer);
      }
      return fromResponseBody(payload);
    },
  };
}

function normaliseBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("The AI base URL is not a valid URL.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("The AI base URL must use https.");
  return url.toString().replace(/\/+$/, "");
}

function redact(text: string, secret: string): string {
  const cleaned = secret.length >= 6 ? text.split(secret).join("[key]") : text;
  return cleaned.slice(0, 600);
}

function errorText(payload: unknown): string {
  const body = payload as { error?: { message?: unknown } | string; message?: unknown } | undefined;
  const e = body?.error;
  if (typeof e === "string") return e;
  if (typeof e?.message === "string") return e.message;
  if (typeof body?.message === "string") return body.message;
  return "";
}

function httpError(status: number, detail = ""): LlmError {
  if (status === 429) return new LlmError("rate_limited", "The AI is busy right now. Try again in a moment.");
  if (status === 401 || status === 403) return new LlmError("auth", "The AI service rejected the server's credentials.");
  if (status >= 500) return new LlmError("unavailable", "The AI service had a problem. Try again shortly.");
  const why = detail ? ` The service said: ${detail.slice(0, 240)}` : "";
  if (status === 413 || /too large|reduce your message|context length|maximum context|tokens per minute/i.test(detail)) {
    return new LlmError("bad_request", `The request is too big for this AI model's limits. Use a model with a larger limit, or try again in a minute.${why}`);
  }
  return new LlmError("bad_request", `The AI service could not process this request. The chosen model may not support tool calling.${why}`);
}

// ---- request ----------------------------------------------------------------

type WireMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

function toRequestBody(model: string, request: LlmRequest) {
  const messages: WireMessage[] = [{ role: "system", content: request.system }];
  for (const m of request.messages) messages.push(...toWire(m));
  return {
    model,
    messages,
    tools: request.tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } })),
    tool_choice: "auto",
    temperature: 0.2,
  };
}

function toWire(message: Message): WireMessage[] {
  if (message.role === "model") {
    const text = message.parts.filter((p): p is Extract<Part, { type: "text" }> => p.type === "text").map((p) => p.text).join("\n");
    const calls = message.parts.filter((p): p is Extract<Part, { type: "tool_call" }> => p.type === "tool_call");
    return [
      {
        role: "assistant",
        content: text === "" && calls.length > 0 ? null : text,
        ...(calls.length > 0 ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}),
      },
    ];
  }
  // Tool results must directly follow the assistant message that made the calls, so they come before any new text.
  const out: WireMessage[] = [];
  for (const p of message.parts) if (p.type === "tool_result") out.push({ role: "tool", tool_call_id: p.id, content: JSON.stringify(p.result) });
  const text = message.parts.filter((p): p is Extract<Part, { type: "text" }> => p.type === "text").map((p) => p.text).join("\n");
  if (text !== "") out.push({ role: "user", content: text });
  return out;
}

// ---- response ---------------------------------------------------------------

interface WireResponse {
  choices?: { finish_reason?: string; message?: { content?: unknown; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] } }[];
}

function fromResponseBody(payload: unknown): LlmResponse {
  const choice = (payload as WireResponse | undefined)?.choices?.[0];
  if (!choice?.message) throw new LlmError("empty", "The AI returned nothing.");
  if (choice.finish_reason === "content_filter") throw new LlmError("blocked", "The AI declined to answer that request.");

  const parts: Part[] = [];
  const content = choice.message.content;
  if (typeof content === "string" && content.trim() !== "") parts.push({ type: "text", text: content });
  (choice.message.tool_calls ?? []).forEach((call, index) => {
    if (typeof call.function?.name !== "string" || call.function.name === "") return;
    parts.push({
      type: "tool_call",
      // Some providers need ids of exactly nine letters and digits, so generated ones look like that too.
      id: typeof call.id === "string" && call.id !== "" ? call.id : `call${String(index + 1).padStart(5, "0")}`,
      name: call.function.name,
      args: parseArguments(call.function.arguments),
    });
  });
  if (parts.length === 0) throw new LlmError("empty", "The AI returned nothing.");
  return { parts, ...(choice.finish_reason ? { finishReason: choice.finish_reason } : {}) };
}

/** Arguments arrive as a JSON string. A malformed one becomes {}, which the turn loop reports back to the model to fix. */
function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Node's fetch says only "fetch failed"; the real reason (DNS, timeout, TLS) is in `cause`. */
function describeFetchError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: { code?: string; message?: string } }).cause;
  const extra = cause ? ` (${[cause.code, cause.message].filter(Boolean).join(": ")})` : "";
  return `${error.message}${extra}`;
}
