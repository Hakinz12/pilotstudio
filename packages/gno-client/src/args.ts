/*
 * Everything that turns user input into something sent to a realm lives here, and every value is
 * validated before it is encoded. Nothing is ever concatenated into an expression unchecked.
 */

export type ParamType = "string" | "int" | "int64" | "bool" | "address";

/** A validated argument. `text` is canonical: decimal digits, "true"/"false", an address, or the raw string. */
export interface GnoArg {
  type: ParamType;
  text: string;
}

export class ArgError extends Error {
  readonly param: string;
  constructor(param: string, message: string) {
    super(message);
    this.name = "ArgError";
    this.param = param;
  }
}

export const REALM_PATH = /^gno\.land\/r\/[a-z0-9_]+(\/[a-z0-9_]+)+$/;
export const FUNCTION_NAME = /^[A-Z][A-Za-z0-9_]*$/;
/** bech32 character set, 40 characters in total. The checksum is verified by the chain, not here. */
export const ADDRESS = /^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;

export const MAX_STRING_ARG = 10_000;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

export function coerceArg(type: ParamType, raw: unknown, name = "value"): GnoArg {
  switch (type) {
    case "string": {
      if (typeof raw !== "string") throw new ArgError(name, `"${name}" must be text.`);
      if (raw.length > MAX_STRING_ARG) throw new ArgError(name, `"${name}" is too long (limit ${MAX_STRING_ARG} characters).`);
      if (raw.includes("\u0000")) throw new ArgError(name, `"${name}" contains a null character.`);
      if (LONE_SURROGATE.test(raw)) throw new ArgError(name, `"${name}" contains invalid Unicode.`);
      return { type, text: raw };
    }
    case "int":
    case "int64": {
      const text = typeof raw === "number" ? numberToIntText(raw) : typeof raw === "bigint" ? raw.toString() : typeof raw === "string" ? raw.trim() : "";
      if (!/^-?\d{1,19}$/.test(text)) throw new ArgError(name, `"${name}" must be a whole number.`);
      const value = BigInt(text);
      if (value < INT64_MIN || value > INT64_MAX) throw new ArgError(name, `"${name}" is outside the supported range.`);
      return { type, text: value.toString() };
    }
    case "bool": {
      if (raw === true || raw === "true") return { type, text: "true" };
      if (raw === false || raw === "false") return { type, text: "false" };
      throw new ArgError(name, `"${name}" must be true or false.`);
    }
    case "address": {
      const text = typeof raw === "string" ? raw.trim() : "";
      if (!ADDRESS.test(text)) throw new ArgError(name, `"${name}" must be a Gno address starting with g1 (40 characters).`);
      return { type, text };
    }
  }
}

function numberToIntText(n: number): string {
  return Number.isSafeInteger(n) ? String(n) : "";
}

/** A Go interpreted string literal: safe to embed in a `vm/qeval` expression. */
export function goQuote(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else if (code >= 0xd800 && code <= 0xdfff) throw new ArgError("value", "Invalid Unicode in string.");
    else out += ch;
  }
  return `${out}"`;
}

function toLiteral(arg: GnoArg): string {
  // Re-validate: an object built by hand must not be able to smuggle text into an expression.
  const checked = coerceArg(arg.type, arg.text);
  switch (checked.type) {
    case "string":
      return goQuote(checked.text);
    case "address":
      return `address(${goQuote(checked.text)})`;
    default:
      return checked.text;
  }
}

/** `gno.land/r/x/y.Func("a", 1)`, for `vm/qeval` and `vm/qeval_json`. */
export function buildCallExpr(realmPath: string, functionName: string, args: readonly GnoArg[]): string {
  if (!REALM_PATH.test(realmPath)) throw new ArgError("realmPath", `"${realmPath}" is not a valid realm path.`);
  if (!FUNCTION_NAME.test(functionName)) throw new ArgError("functionName", `"${functionName}" is not an exported function name.`);
  return `${realmPath}.${functionName}(${args.map(toLiteral).join(", ")})`;
}
