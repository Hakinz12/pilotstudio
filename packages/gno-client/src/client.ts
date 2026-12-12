import { abciQuery, GnoRpcError, type AbciOptions } from "./abci.js";
import { ADDRESS, ArgError, REALM_PATH, buildCallExpr, type GnoArg } from "./args.js";
import { parseQfuncs, type RealmFunction } from "./funcs.js";
import { ugnotFromCoins } from "./gnot.js";
import { GnoDecodeError, decodeTypedValues, parseQevalText, type GnoValue } from "./values.js";

/** A plain Gno source file name: no folders, no dots other than the extension. */
const SOURCE_FILE = /^[A-Za-z0-9_-]+\.gno$/;

export interface GnoClient {
  /** `Render(path)` of a realm, as text (markdown). */
  render(realmPath: string, renderPath?: string): Promise<string>;
  /** Calls a read-only exported function and returns its return values. No gas, no signature. */
  read(realmPath: string, functionName: string, args?: readonly GnoArg[]): Promise<GnoValue[]>;
  /** Like `read`, for a function that returns a JSON string: returns the parsed value. */
  readJson(realmPath: string, functionName: string, args?: readonly GnoArg[]): Promise<unknown>;
  /** The names of a deployed realm's source files (tests excluded). Gno keeps source on chain, so anyone can read it. */
  files(realmPath: string): Promise<string[]>;
  /** One source file of a deployed realm, exactly as stored on chain. */
  source(realmPath: string, file: string): Promise<string>;
  /** Native balance in ugnot. */
  balance(address: string): Promise<bigint>;
  /** Every exported function of a deployed realm, with parameter and result types. */
  functions(realmPath: string): Promise<RealmFunction[]>;
}

export function createGnoClient(options: AbciOptions): GnoClient {
  return {
    async render(realmPath, renderPath = "") {
      if (!REALM_PATH.test(realmPath)) throw new ArgError("realmPath", `"${realmPath}" is not a valid realm path.`);
      return abciQuery(options, "vm/qrender", `${realmPath}:${renderPath}`);
    },

    async read(realmPath, functionName, args = []) {
      const expr = buildCallExpr(realmPath, functionName, args);
      try {
        return decodeTypedValues(JSON.parse(await abciQuery(options, "vm/qeval_json", expr)));
      } catch (error) {
        // Fall back to the text endpoint when the JSON one is missing or fails at the RPC level.
        // Failures caused by the realm itself (a panic) fail the same way and are reported from here.
        if (error instanceof GnoRpcError && (error.kind === "rpc" || error.kind === "query")) {
          return parseQevalText(await abciQuery(options, "vm/qeval", expr));
        }
        if (error instanceof SyntaxError) throw new GnoDecodeError("The node returned something that is not JSON.");
        throw error;
      }
    },

    async readJson(realmPath, functionName, args = []) {
      const [first] = await this.read(realmPath, functionName, args);
      if (typeof first !== "string") {
        throw new GnoDecodeError(`${functionName} must return a JSON string, but returned ${first === undefined ? "nothing" : typeof first}.`);
      }
      try {
        return JSON.parse(first);
      } catch {
        throw new GnoDecodeError(`${functionName} returned text that is not valid JSON.`);
      }
    },

    async functions(realmPath) {
      if (!REALM_PATH.test(realmPath)) throw new ArgError("realmPath", `"${realmPath}" is not a valid realm path.`);
      return parseQfuncs(await abciQuery(options, "vm/qfuncs", realmPath));
    },

    async files(realmPath) {
      if (!REALM_PATH.test(realmPath)) throw new ArgError("realmPath", `"${realmPath}" is not a valid realm path.`);
      const text = await abciQuery(options, "vm/qfile", realmPath);
      return text
        .split("\n")
        .map((line) => line.trim())
        .filter((name) => SOURCE_FILE.test(name) && !/_test\.gno$|_filetest\.gno$/.test(name));
    },

    async source(realmPath, file) {
      if (!REALM_PATH.test(realmPath)) throw new ArgError("realmPath", `"${realmPath}" is not a valid realm path.`);
      if (!SOURCE_FILE.test(file)) throw new ArgError("file", `"${file}" is not a source file name.`);
      return abciQuery(options, "vm/qfile", `${realmPath}/${file}`);
    },

    async balance(address) {
      if (!ADDRESS.test(address)) throw new ArgError("address", "Not a valid Gno address.");
      const text = await abciQuery(options, `bank/balances/${address}`, "");
      return ugnotFromCoins(text.replace(/^"|"$/g, ""));
    },
  };
}
