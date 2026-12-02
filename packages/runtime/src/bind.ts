import { ArgError, coerceArg, parseGnot, type GnoArg } from "@pilotstudio/gno-client";
import type { RuntimeAction, RuntimeField, RuntimeParam } from "./types.js";

export interface BindScope {
  /** Values typed into a form. */
  fields?: Readonly<Record<string, string | boolean | undefined>>;
  /** Route parameters of the current page. */
  route?: Readonly<Record<string, string>>;
  /** Application state. */
  state?: Readonly<Record<string, unknown>>;
}

export interface BindProblem {
  param: string;
  message: string;
}

export type BindResult = { ok: true; args: GnoArg[] } | { ok: false; problems: BindProblem[] };

function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * Finds a value for each parameter: a form field of the same name first, then a route parameter,
 * then a state key. Every value is validated for its parameter type before it can leave this function.
 */
export function bindParams(params: readonly RuntimeParam[], scope: BindScope): BindResult {
  const args: GnoArg[] = [];
  const problems: BindProblem[] = [];
  for (const param of params) {
    const raw =
      nonEmpty(own(scope.fields, param.name)) ?? nonEmpty(own(scope.route, param.name)) ?? nonEmpty(own(scope.state, param.name));
    if (raw === undefined) {
      problems.push({ param: param.name, message: `"${param.name}" has no value. Provide a form field, route parameter or state with that name.` });
      continue;
    }
    try {
      args.push(coerceArg(param.type, param.type === "string" ? String(raw) : raw, param.name));
    } catch (error) {
      if (error instanceof ArgError) problems.push({ param: param.name, message: error.message });
      else throw error;
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, args };
}

function nonEmpty(value: unknown): string | boolean | number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
  return undefined;
}

export type SubmissionResult =
  | { ok: true; args: GnoArg[]; sendUgnot?: bigint }
  | { ok: false; fieldErrors: Record<string, string> };

/**
 * Validates a form submission for an action: required fields, GNOT amounts and parameter types.
 * Hidden fields take their value from the route or state, so `/campaign/:id` can feed an `id` field.
 */
export function prepareSubmission(
  action: Pick<RuntimeAction, "params" | "sendFromField">,
  fields: readonly RuntimeField[],
  values: Readonly<Record<string, string | boolean | undefined>>,
  context: Pick<BindScope, "route" | "state"> = {},
): SubmissionResult {
  const fieldErrors: Record<string, string> = Object.create(null) as Record<string, string>;
  const effective: Record<string, string | boolean | undefined> = Object.create(null) as Record<string, string | boolean | undefined>;

  for (const field of fields) {
    const typed = own(values, field.name);
    const fallback = field.kind === "hidden" ? (nonEmpty(own(context.route, field.name)) ?? nonEmpty(own(context.state, field.name))) : undefined;
    const value = nonEmpty(typed) ?? fallback;
    effective[field.name] = typeof value === "number" ? String(value) : value;
    if (field.required && field.kind !== "checkbox" && (value === undefined || value === false)) {
      fieldErrors[field.name] = `${field.label || field.name} is required.`;
    }
  }

  let sendUgnot: bigint | undefined;
  if (action.sendFromField !== undefined && fieldErrors[action.sendFromField] === undefined) {
    const raw = effective[action.sendFromField];
    const sendField = fields.find((f) => f.name === action.sendFromField);
    if (sendField && !sendField.required && (raw === undefined || raw === "")) {
      // An optional amount left blank means no funds are sent.
    } else if (typeof raw !== "string") {
      fieldErrors[action.sendFromField] = "Enter an amount.";
    } else {
      try {
        sendUgnot = parseGnot(raw);
      } catch (error) {
        fieldErrors[action.sendFromField] = error instanceof Error ? error.message : "Invalid amount.";
      }
    }
  }

  const bound = bindParams(action.params, {
    fields: Object.fromEntries(Object.entries(effective).filter(([k]) => k !== action.sendFromField)),
    ...(context.route ? { route: context.route } : {}),
    ...(context.state ? { state: context.state } : {}),
  });
  if (!bound.ok) {
    for (const problem of bound.problems) {
      if (fieldErrors[problem.param] === undefined) fieldErrors[problem.param] = problem.message;
    }
  }

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors: { ...fieldErrors } };
  if (!bound.ok) return { ok: false, fieldErrors: {} };
  return sendUgnot === undefined ? { ok: true, args: bound.args } : { ok: true, args: bound.args, sendUgnot };
}
