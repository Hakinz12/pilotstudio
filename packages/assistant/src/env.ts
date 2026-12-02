import { createGeminiAdapter, type GeminiFetch } from "./gemini.js";
import { createOpenAiAdapter, type OpenAiFetch, type ProviderErrorInfo } from "./openai.js";
import type { LlmAdapter } from "./types.js";

export interface AdapterEnv {
  /** Any OpenAI-compatible provider: all three must be set. */
  LLM_API_KEY?: string | undefined;
  LLM_BASE_URL?: string | undefined;
  LLM_MODEL?: string | undefined;
  /** Google Gemini's native API. */
  GEMINI_API_KEY?: string | undefined;
  GEMINI_MODEL?: string | undefined;
}

export interface AdapterEnvOptions {
  onError?: (info: ProviderErrorInfo & { provider: string }) => void;
  fetch?: GeminiFetch & OpenAiFetch;
}

/**
 * Chooses the AI provider from the server's environment variables. LLM_* (OpenAI-compatible) wins over GEMINI_*.
 * Returns undefined when nothing is configured.
 */
export function createAdapterFromEnv(env: AdapterEnv, options: AdapterEnvOptions = {}): LlmAdapter | undefined {
  if (env.LLM_API_KEY && env.LLM_BASE_URL && env.LLM_MODEL) {
    return createOpenAiAdapter({
      apiKey: env.LLM_API_KEY,
      baseUrl: env.LLM_BASE_URL,
      model: env.LLM_MODEL,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.onError ? { onError: (info) => options.onError?.({ ...info, provider: "openai-compatible" }) } : {}),
    });
  }
  if (env.GEMINI_API_KEY) {
    return createGeminiAdapter({
      apiKey: env.GEMINI_API_KEY,
      ...(env.GEMINI_MODEL ? { model: env.GEMINI_MODEL } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.onError ? { onError: (info) => options.onError?.({ ...info, provider: "gemini" }) } : {}),
    });
  }
  return undefined;
}
