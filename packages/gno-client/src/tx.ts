import { ADDRESS, ArgError, FUNCTION_NAME, REALM_PATH, coerceArg, type GnoArg } from "./args.js";

export const DEFAULT_GAS_FEE_UGNOT = 2000;
export const DEFAULT_GAS_WANTED = 3_000_000;

/** The payload for Adena's `DoContract`. */
export interface CallTx {
  messages: [
    {
      type: "/vm.m_call";
      value: { caller: string; send: string; pkg_path: string; func: string; args: string[] };
    },
  ];
  gasFee: number;
  gasWanted: number;
}

export interface CallTxInput {
  caller: string;
  realmPath: string;
  functionName: string;
  args: readonly GnoArg[];
  /** Native funds to attach, in ugnot. */
  sendUgnot?: bigint;
  gasFee?: number;
  gasWanted?: number;
}

export function buildCallTx(input: CallTxInput): CallTx {
  if (!ADDRESS.test(input.caller)) throw new ArgError("caller", "The connected account is not a valid Gno address.");
  if (!REALM_PATH.test(input.realmPath)) throw new ArgError("realmPath", `"${input.realmPath}" is not a valid realm path.`);
  if (!FUNCTION_NAME.test(input.functionName)) throw new ArgError("functionName", `"${input.functionName}" is not an exported function name.`);
  if (input.sendUgnot !== undefined && input.sendUgnot <= 0n) throw new ArgError("send", "The amount to send must be greater than zero.");
  return {
    messages: [
      {
        type: "/vm.m_call",
        value: {
          caller: input.caller,
          send: input.sendUgnot === undefined ? "" : `${input.sendUgnot}ugnot`,
          pkg_path: input.realmPath,
          func: input.functionName,
          // Re-validate: arguments must be canonical for their declared type.
          args: input.args.map((a) => coerceArg(a.type, a.text).text),
        },
      },
    ],
    gasFee: input.gasFee ?? DEFAULT_GAS_FEE_UGNOT,
    gasWanted: input.gasWanted ?? DEFAULT_GAS_WANTED,
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * The equivalent `gnokey` command for bash/zsh (including WSL). The fallback shown in the UI and a
 * way to double-check what the wallet is about to sign.
 */
export function toGnokeyCommand(tx: CallTx, chainId: string, rpcUrl: string, keyName = "<key-name>"): string {
  const { value } = tx.messages[0];
  const parts = [
    "gnokey maketx call",
    `-pkgpath ${shellQuote(value.pkg_path)}`,
    `-func ${value.func}`,
    ...value.args.map((a) => `-args ${shellQuote(a)}`),
    ...(value.send ? [`-send ${shellQuote(value.send)}`] : []),
    `-gas-fee ${tx.gasFee}ugnot`,
    `-gas-wanted ${tx.gasWanted}`,
    `-chainid ${shellQuote(chainId)}`,
    `-remote ${shellQuote(rpcUrl)}`,
    shellQuote(keyName),
  ];
  return parts.join(" ");
}
