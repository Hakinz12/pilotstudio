import { z } from "zod";

/*
 * Provider-neutral conversation types. The Gemini adapter is the only code that knows about
 * Google's wire format, so another provider can be added without touching the rest.
 */

export type Part =
  | { type: "text"; text: string; signature?: string }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown>; signature?: string }
  | { type: "tool_result"; id: string; name: string; result: unknown };

export interface Message {
  role: "user" | "model";
  parts: Part[];
}

export interface ToolDeclaration {
  name: string;
  description: string;
  /** OpenAPI-style schema. */
  parameters: Record<string, unknown>;
}

export interface LlmRequest {
  system: string;
  messages: Message[];
  tools: ToolDeclaration[];
}

export interface LlmResponse {
  parts: Part[];
  finishReason?: string;
}

export interface LlmAdapter {
  generate(request: LlmRequest): Promise<LlmResponse>;
}

export type LlmErrorKind = "rate_limited" | "auth" | "bad_request" | "blocked" | "unavailable" | "empty";

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  constructor(kind: LlmErrorKind, message: string) {
    super(message);
    this.name = "LlmError";
    this.kind = kind;
  }
}

/** Shape check for conversation history that comes back from a browser. */
export const partSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text: z.string().max(20_000), signature: z.string().max(20_000).optional() }),
  z.strictObject({
    type: z.literal("tool_call"),
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(60),
    args: z.record(z.string(), z.unknown()),
    signature: z.string().max(20_000).optional(),
  }),
  z.strictObject({
    type: z.literal("tool_result"),
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(60),
    result: z.unknown(),
  }),
]);

export const messageSchema = z.strictObject({
  role: z.enum(["user", "model"]),
  parts: z.array(partSchema).min(1).max(20),
});
