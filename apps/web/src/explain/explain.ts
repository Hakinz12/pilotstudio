import type { Condition, RuntimeApp, RuntimeElement } from "@pilotstudio/runtime";

/** A plain-English reading of an app, built only from the app itself, so it is always accurate and free. */
export interface Explanation {
  summary: string;
  pages: { title: string; route: string; isHome: boolean; points: string[] }[];
  chain: { kind: "read" | "write"; fn: string; realm: string; realmPath: string; where: string[]; sendsFunds: boolean }[];
  notes: string[];
}

const OPS: Record<Condition["op"], string> = { eq: "equals", neq: "does not equal", gt: "is greater than", lt: "is less than", truthy: "has a value" };
const shortRealm = (path: string): string => path.split("/").slice(-2).join("/");
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function explainApp(app: RuntimeApp): Explanation {
  const where = new Map<string, Set<string>>();
  const note = (kind: "q" | "a", id: string, page: string) => {
    const key = `${kind}:${id}`;
    (where.get(key) ?? where.set(key, new Set()).get(key)!).add(page);
  };

  const describe = (els: RuntimeElement[], page: string, prefix: string[]): string[] => {
    const out: string[] = [];
    const say = (text: string) => out.push([...prefix, text].join(" "));
    for (const el of els) {
      switch (el.kind) {
        case "text":
        case "custom":
          if (el.label.trim()) say(`Shows the text "${el.label}".`);
          break;
        case "hero":
          say(`A large banner with the headline "${el.label}"${el.cta && el.navigateTo ? ` and a "${el.cta}" button to ${el.navigateTo.label}` : ""}.`);
          break;
        case "image":
          say(`A picture${el.label ? ` (${el.label})` : ""}.`);
          break;
        case "callout":
          say(`A highlighted note: "${el.label}".`);
          break;
        case "nav":
          say(`A menu linking to ${el.links.map((l) => l.label).join(", ") || "other pages"}.`);
          break;
        case "button": {
          const action = el.invokeActionId ? app.actions[el.invokeActionId] : undefined;
          if (action) {
            note("a", action.id, page);
            say(`Button "${el.label}" sends a transaction that calls ${action.functionName}.`);
          } else if (el.navigateTo) say(`Button "${el.label}" opens ${el.navigateTo.label}.`);
          else if (el.refreshQueryId) say(`Button "${el.label}" reloads the data.`);
          else say(`Button "${el.label}".`);
          out.push(...describe(el.children, page, prefix));
          break;
        }
        case "list":
        case "card": {
          const q = el.source?.type === "query" ? app.queries[el.source.queryId] : undefined;
          if (q) note("q", q.id, page);
          say(q ? `${el.kind === "list" ? "A list" : "A card"} built from ${q.functionName}.` : `${el.kind === "list" ? "A list" : "A card"} with no data connected yet.`);
          if (el.itemLink) say(`Each item opens ${el.itemLink.label}.`);
          out.push(...describe(el.children, page, prefix));
          break;
        }
        case "display": {
          const q = el.source?.type === "query" ? app.queries[el.source.queryId] : undefined;
          if (q) note("q", q.id, page);
          const what = el.title ?? "a value";
          say(q ? `Shows ${what}, read from ${q.functionName} on the realm.` : `Shows ${what} (no data connected yet).`);
          break;
        }
        case "form": {
          const action = el.actionId ? app.actions[el.actionId] : undefined;
          const fields = el.fields.filter((f) => f.kind !== "hidden").map((f) => f.label);
          if (action) note("a", action.id, page);
          say(
            action
              ? `Form "${el.title}" (${fields.join(", ") || "no inputs"}). Submitting sends a transaction calling ${action.functionName}${action.sendFromField ? ", attaching the GNOT amount entered" : ""}.`
              : `Form "${el.title}" (${fields.join(", ") || "no inputs"}), not connected to a realm function yet.`,
          );
          break;
        }
        case "wallet":
          say("A button to connect the Adena wallet.");
          break;
        case "guard":
          out.push(...describe(el.children, page, [...prefix, "Needs a connected wallet:"]));
          break;
        case "condition":
          out.push(...describe(el.whenTrue, page, [...prefix, `When ${el.test.left} ${OPS[el.test.op]}${el.test.right === undefined ? "" : ` ${String(el.test.right)}`}:`]));
          out.push(...describe(el.whenFalse, page, [...prefix, "Otherwise:"]));
          break;
      }
    }
    return out;
  };

  const pages = app.pages.map((p) => ({
    title: p.title,
    route: p.route,
    isHome: p.id === app.homePageId,
    points: describe(p.body, p.title, []),
  }));

  const chain: Explanation["chain"] = [
    ...Object.values(app.queries).map((q) => ({ kind: "read" as const, fn: q.functionName, realm: shortRealm(q.realmPath), realmPath: q.realmPath, where: [...(where.get(`q:${q.id}`) ?? [])], sendsFunds: false })),
    ...Object.values(app.actions).map((a) => ({ kind: "write" as const, fn: a.functionName, realm: shortRealm(a.realmPath), realmPath: a.realmPath, where: [...(where.get(`a:${a.id}`) ?? [])], sendsFunds: Boolean(a.sendFromField) })),
  ];

  const reads = chain.filter((c) => c.kind === "read").length;
  const writes = chain.filter((c) => c.kind === "write").length;
  const realms = new Set([...Object.values(app.queries).map((q) => q.realmPath), ...Object.values(app.actions).map((a) => a.realmPath)]);
  const summary =
    `"${app.title}" has ${plural(pages.length, "page")}. It reads ${plural(reads, "value")} and sends ${plural(writes, "type of transaction")}` +
    (realms.size > 0 ? ` on ${[...realms].map(shortRealm).join(" and ")}` : "") +
    ` (${app.network.chainId}).`;

  const notes: string[] = [];
  if (writes > 0) notes.push("Every transaction is signed in the person's own Adena wallet. PilotStudio never holds keys or funds.");
  if (chain.some((c) => c.sendsFunds)) notes.push("Some actions send GNOT along with the call. The realm decides what happens to it.");
  if (app.diagnostics.length > 0) notes.push(...app.diagnostics.map((d) => `${d.severity === "error" ? "Problem" : "Heads up"}: ${d.message}`));
  return { summary, pages, chain, notes };
}
