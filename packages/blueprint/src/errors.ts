import type { ZodError } from "zod";

export type BlueprintErrorCode =
  | "SCHEMA_INVALID"
  | "UNSUPPORTED_VERSION"
  | "INVALID_NODE"
  | "INVALID_EDGE"
  | "NODE_NOT_FOUND"
  | "EDGE_NOT_FOUND"
  | "DUPLICATE_ID"
  | "DUPLICATE_EDGE"
  | "SELF_LOOP"
  | "INVALID_CONNECTION"
  | "RENDER_CYCLE"
  | "SINGLETON_EXISTS"
  | "CANNOT_DELETE_APPLICATION"
  | "PATCH_INVALID"
  | "PATCH_FAILED"
  | "PATCH_RESULT_INVALID"
  | "UNKNOWN_REF";

/** Every failure the engine reports is one of these, with a message meant to be shown to a developer. */
export class BlueprintError extends Error {
  readonly code: BlueprintErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: BlueprintErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "BlueprintError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function formatZodIssues(error: ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
}
