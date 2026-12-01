import { createGnoClient, type GnoArg, type GnoClient } from "@pilotstudio/gno-client";
import { bindParams, type RuntimeApp, type RuntimeQuery } from "@pilotstudio/runtime";
import { RPC_URL } from "./config";

let client: GnoClient | undefined;
export function gno(): GnoClient {
  client ??= createGnoClient({ rpcUrl: RPC_URL });
  return client;
}

export type QueryOutcome = { ok: true; value: unknown } | { ok: false; message: string };

/** Runs one realm query. Never throws: failures come back as a readable message. */
export async function runQuery(
  query: RuntimeQuery,
  scope: { route: Record<string, string>; state: Record<string, unknown> },
): Promise<QueryOutcome> {
  const bound = bindParams(query.params, scope);
  if (!bound.ok) return { ok: false, message: bound.problems.map((p) => p.message).join(" ") };
  try {
    return { ok: true, value: await read(query, bound.args) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "The query failed." };
  }
}

async function read(query: RuntimeQuery, args: GnoArg[]): Promise<unknown> {
  const g = gno();
  if (query.resultKind === "render") return g.render(query.realmPath, args[0]?.text ?? "");
  if (query.resultKind === "json") return g.readJson(query.realmPath, query.functionName, args);
  const [first] = await g.read(query.realmPath, query.functionName, args);
  return first;
}

export function describeApp(app: RuntimeApp): string {
  return `${app.pages.length} pages, ${Object.keys(app.queries).length} queries, ${Object.keys(app.actions).length} actions`;
}
