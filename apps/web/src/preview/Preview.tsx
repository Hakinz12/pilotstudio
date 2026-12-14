import { surfaceStyle, themed } from "./look";
import { Markdown } from "./Markdown";
import { buildCallTx, formatGnot } from "@pilotstudio/gno-client";
import {
  buildPath,
  buildScope,
  evaluateCondition,
  matchRoute,
  prepareSubmission,
  type Effect,
  type RuntimeAction,
  type RuntimeApp,
  type RuntimeElement,
  type RuntimeField,
  type RuntimeLink,
  type Source,
} from "@pilotstudio/runtime";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { runQuery, type QueryOutcome } from "../chain";
import { CALL_GAS_FEE_UGNOT, CALL_GAS_WANTED } from "../config";
import { reportProblem, RETRY_EVENT } from "../problems/store";
import { summarizeCall, type CallSummary } from "../safety";
import { ConfirmSend } from "../shell/ConfirmSend";
import type { WalletState } from "../wallet";

type Results = Record<string, QueryOutcome>;
/** `ok` is true only when the transaction went through; field errors say which inputs need fixing. */
type SubmitOutcome = { ok: boolean; fieldErrors?: Record<string, string> };
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

export function Preview({ app, wallet }: { app: RuntimeApp; wallet: WalletState }) {
  const [path, setPath] = useState(app.homeRoute);
  const [results, setResults] = useState<Results>({});
  const [state] = useState<Record<string, unknown>>({});
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string; hash?: string }>();
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  // A transaction waits here until the person confirms it; the promise resolves true (send) or false (cancel).
  const [confirming, setConfirming] = useState<{ summary: CallSummary; resolve(ok: boolean): void }>();

  // When the blueprint is edited, stay on the current page; go home only if that page no longer exists.
  useEffect(() => {
    setPath((current) => (matchRoute(app, current) ? current : app.homeRoute));
  }, [app]);

  const match = useMemo(() => matchRoute(app, path), [app, path]);
  const routeKey = JSON.stringify(match?.params ?? {});
  const pageId = match?.page.id;

  // Load the page's queries whenever the page, its route parameters or a refresh changes.
  const latest = useRef(0);
  useEffect(() => {
    if (!match) return;
    const run = ++latest.current;
    const route = match.params;
    setResults({});
    for (const queryId of match.page.queryIds) {
      const query = app.queries[queryId];
      if (!query) continue;
      void runQuery(query, { route, state }).then((outcome) => {
        if (run === latest.current) setResults((prev) => ({ ...prev, [queryId]: outcome }));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, pageId, routeKey, tick]);

  // "Try again" in the Problems drawer asks the page to reload its live data.
  useEffect(() => {
    const retry = () => setTick((t) => t + 1);
    window.addEventListener(RETRY_EVENT, retry);
    return () => window.removeEventListener(RETRY_EVENT, retry);
  }, []);

  const go = useCallback((route: string) => {
    try {
      setPath(buildPath(route, match?.params ?? {}));
      setNotice(undefined);
    } catch {
      setNotice({ kind: "error", text: "That link needs a value this page does not have." });
    }
  }, [match]);

  const applyEffects = useCallback((effects: Effect[]) => {
    for (const effect of effects) {
      if (effect.type === "navigate") go(effect.route);
      else setTick((t) => t + 1);
    }
  }, [go]);

  const execute = useCallback(
    async (action: RuntimeAction, values: Record<string, string | boolean | undefined>, fields: RuntimeField[], onSuccess: Effect[], onError: Effect[]): Promise<SubmitOutcome> => {
      const prepared = prepareSubmission(action, fields, values, { route: match?.params ?? {}, state });
      if (!prepared.ok) {
        if (Object.keys(prepared.fieldErrors).length === 0) setNotice({ kind: "error", text: "Some values are missing." });
        return { ok: false, fieldErrors: prepared.fieldErrors };
      }
      if (!wallet.address) {
        setNotice({ kind: "error", text: "Connect your wallet first." });
        return { ok: false };
      }
      setBusy(true);
      setNotice(undefined);
      try {
        const tx = buildCallTx({
          caller: wallet.address,
          realmPath: action.realmPath,
          functionName: action.functionName,
          args: prepared.args,
          ...(prepared.sendUgnot !== undefined ? { sendUgnot: prepared.sendUgnot } : {}),
          gasFee: CALL_GAS_FEE_UGNOT,
          gasWanted: CALL_GAS_WANTED,
        });
        const approved = await new Promise<boolean>((resolve) => setConfirming({ summary: summarizeCall(tx), resolve }));
        setConfirming(undefined);
        if (!approved) {
          setNotice({ kind: "error", text: "Cancelled. Nothing was sent." });
          return { ok: false };
        }
        const hash = await wallet.send(tx);
        setNotice({ kind: "ok", text: `${action.name} succeeded.`, ...(hash ? { hash } : {}) });
        applyEffects(onSuccess);
        setTick((t) => t + 1);
        return { ok: true };
      } catch (error) {
        const raw = error instanceof Error && error.message ? error.message : `${action.name} failed.`;
        // An account that has never been funded on this chain reports these two errors.
        const unfunded = /InvalidPubKey|insufficient (funds|coins)/i.test(raw);
        // Coins were attached to a call that does not accept payment.
        const unobserved = /UnobservedSend/i.test(raw);
        setNotice({
          kind: "error",
          text: unfunded
            ? `${raw} This usually means the connected Adena account has no GNOT on the Onyx testnet. Fund it from the testnet faucet, make sure Adena is switched to Onyx (onyx-1), then try again.`
            : unobserved
              ? `${raw} GNOT was attached to a function that does not take payment. Leave the "Send GNOT" amount empty for this action and try again. Only functions that collect payment (for example Buy, Bid, Fund or Post) need an amount.`
              : raw,
        });
        reportProblem({ source: "Transaction", subject: action.name, detail: raw });
        applyEffects(onError);
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [match, state, wallet, applyEffects],
  );

  const scope = useMemo(() => {
    const plain: Record<string, unknown> = {};
    for (const [id, outcome] of Object.entries(results)) if (outcome.ok) plain[id] = outcome.value;
    return buildScope(app, plain, state);
  }, [app, results, state]);

  const ctx: Ctx = { app, results, scope, wallet, go, execute, busy, path, refresh: () => setTick((t) => t + 1) };

  return (
    <div
      className={`mx-auto space-y-4 ${app.look.width === "wide" ? "max-w-5xl" : "max-w-2xl"} ${themed(app.look) ? "rounded-xl p-3" : ""}`}
      style={surfaceStyle(app.look)}
    >
      {confirming && <ConfirmSend summary={confirming.summary} onConfirm={() => confirming.resolve(true)} onCancel={() => confirming.resolve(false)} />}
      <header className="card flex flex-wrap items-center justify-between gap-3">
        <button className="flex items-center gap-2 text-left" onClick={() => go(app.homeRoute)}>
          {app.look.logo && <span aria-hidden="true" className="grid h-9 min-w-9 place-items-center rounded-lg px-1.5 text-lg" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>{app.look.logo}</span>}
          <span>
            <span className="block text-lg font-bold leading-tight">{app.title}</span>
            {app.look.tagline && <span className="muted block text-xs">{app.look.tagline}</span>}
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-2">{app.chrome.map((el) => <Element key={el.id} el={el} ctx={ctx} />)}</div>
      </header>

      {notice && (
        <div role="status" className="card text-sm" style={{ borderColor: notice.kind === "ok" ? "var(--accent)" : "var(--danger)" }}>
          {notice.text}
          {notice.hash && (
            <span className="muted"> Transaction <code>{notice.hash.slice(0, 12)}…</code></span>
          )}
        </div>
      )}

      {!match ? (
        <div className="card">There is no page for <code>{path}</code>.</div>
      ) : (
        <main className="space-y-4">
          <h2 className="text-xl font-semibold">{match.page.title}</h2>
          {match.page.body.map((el) => <Element key={el.id} el={el} ctx={ctx} />)}
        </main>
      )}

      {app.diagnostics.length > 0 && (
        <ul className="card text-sm muted list-disc pl-6">
          {app.diagnostics.map((d, i) => <li key={i}>{d.message}</li>)}
        </ul>
      )}
    </div>
  );
}

interface Ctx {
  app: RuntimeApp;
  results: Results;
  scope: Record<string, unknown>;
  wallet: WalletState;
  go(route: string): void;
  execute(action: RuntimeAction, values: Record<string, string | boolean | undefined>, fields: RuntimeField[], onSuccess: Effect[], onError: Effect[]): Promise<SubmitOutcome>;
  busy: boolean;
  path: string;
  refresh(): void;
}

function Element({ el, ctx }: { el: RuntimeElement; ctx: Ctx }) {
  switch (el.kind) {
    case "text":
    case "custom":
      return <p>{el.label}</p>;

    case "hero":
      return (
        <section
          className="relative overflow-hidden rounded-[calc(var(--radius)*2)] border px-6 py-10 text-center sm:py-14"
          style={{ borderColor: "var(--line)", background: "var(--panel)" }}
        >
          {el.image && <img src={el.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-30" />}
          <div className="relative mx-auto max-w-xl space-y-3">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl">{el.label}</h2>
            {el.body && <p className="muted text-base">{el.body}</p>}
            {el.cta && el.navigateTo && (
              <button className="btn !px-5 !py-2.5 !text-base" onClick={() => ctx.go(el.navigateTo!.route)}>{el.cta}</button>
            )}
          </div>
        </section>
      );

    case "image":
      return el.image ? (
        <img src={el.image} alt={el.label} referrerPolicy="no-referrer" loading="lazy" className="w-full rounded-[calc(var(--radius)*1.5)] border object-cover" style={{ borderColor: "var(--line)", maxHeight: "24rem" }} />
      ) : (
        <p className="card muted text-sm">Add a picture address to show {el.label || "an image"}.</p>
      );

    case "callout":
      return (
        <aside
          role="note"
          className="rounded-[var(--radius)] border-l-4 px-4 py-3 text-sm"
          style={{ borderColor: el.tone === "warning" ? "var(--warn)" : el.tone === "success" ? "var(--ok)" : "var(--accent)", background: "var(--panel)" }}
        >
          <p className="font-semibold">{el.label}</p>
          {el.body && <p className="muted mt-0.5">{el.body}</p>}
        </aside>
      );

    case "nav":
      return (
        <nav className="flex flex-wrap gap-2" aria-label={el.label}>
          {el.links.map((l) => <button key={l.pageId} className="pill" aria-current={ctx.path === l.route ? "page" : undefined} onClick={() => ctx.go(l.route)}>{l.label}</button>)}
        </nav>
      );

    case "button":
      return (
        <div>
          <button
            className="btn"
            disabled={ctx.busy}
            onClick={() => {
              if (el.navigateTo) ctx.go(el.navigateTo.route);
              else if (el.invokeActionId) {
                const action = ctx.app.actions[el.invokeActionId];
                if (action) void ctx.execute(action, {}, [], action.onSuccess, action.onError);
              } else if (el.refreshQueryId) ctx.refresh();
            }}
          >
            {el.label}
          </button>
        </div>
      );

    case "list":
    case "card":
      return <ListView el={el} ctx={ctx} />;

    case "display":
      return <Display el={el} ctx={ctx} />;

    case "wallet":
      return <WalletButton wallet={ctx.wallet} />;

    case "guard":
      return ctx.wallet.address ? (
        <div className="space-y-4">{el.children.map((c) => <Element key={c.id} el={c} ctx={ctx} />)}</div>
      ) : (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <span>{el.message}</span>
          <WalletButton wallet={ctx.wallet} />
        </div>
      );

    case "condition": {
      const branch = evaluateCondition(el.test, ctx.scope) ? el.whenTrue : el.whenFalse;
      return <>{branch.map((c) => <Element key={c.id} el={c} ctx={ctx} />)}</>;
    }

    case "form":
      return <FormView el={el} ctx={ctx} />;
  }
}

function WalletButton({ wallet }: { wallet: WalletState }) {
  if (wallet.address) {
    return (
      <button className="btn-quiet" title="Disconnect" onClick={wallet.disconnect}>
        {wallet.address.slice(0, 7)}…{wallet.address.slice(-4)}
      </button>
    );
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <button className="btn" disabled={wallet.connecting} onClick={() => void wallet.connect()}>
        {wallet.connecting ? "Connecting…" : "Connect Adena"}
      </button>
      {wallet.error && <span className="text-xs" style={{ color: "var(--danger)" }}>{wallet.error}</span>}
    </span>
  );
}

function sourceOutcome(source: Source | undefined, ctx: Ctx): QueryOutcome | undefined {
  if (!source) return undefined;
  if (source.type === "query") return ctx.results[source.queryId];
  return { ok: true, value: ctx.scope[source.key] };
}

function Loading() {
  return (
    <div role="status" aria-label="Loading from the chain" className="space-y-2">
      <div className="skeleton h-4 w-2/3" />
      <div className="skeleton h-4 w-1/2" />
    </div>
  );
}
function Failed({ message, report = true }: { message: string; report?: boolean }) {
  useEffect(() => {
    if (report) reportProblem({ source: "Read", subject: "Live data", detail: message });
  }, [message, report]);
  return <p className="card text-sm" style={{ borderColor: "var(--danger)" }}>{message}</p>;
}

function ugnot(value: unknown): string {
  return typeof value === "number" || typeof value === "string" ? `${formatGnot(value)} GNOT` : "";
}

function ListView({ el, ctx }: { el: Extract<RuntimeElement, { kind: "list" | "card" }>; ctx: Ctx }) {
  const out = sourceOutcome(el.source, ctx);
  if (!out) return <p className="muted">{el.label}</p>;
  if (!out.ok) return <Failed message={out.message} />;
  const items = Array.isArray(out.value) ? out.value : out.value === undefined ? [] : [out.value];
  if (items.length === 0) return <p className="card muted py-8 text-center text-sm">Nothing here yet.</p>;
  return (
    <ul className="space-y-3" aria-label={el.label}>
      {items.map((item, i) => {
        const o: Obj = isObj(item) ? item : { value: item };
        const link = el.itemLink;
        return (
          <li key={String(o["id"] ?? i)} className="card card-hover">
            <ItemCard item={o} link={link} ctx={ctx} />
          </li>
        );
      })}
    </ul>
  );
}

function ItemCard({ item, link, ctx }: { item: Obj; link: RuntimeLink | undefined; ctx: Ctx }) {
  const title = String(item["title"] ?? item["name"] ?? item["value"] ?? "Untitled");
  const open = () => {
    if (!link) return;
    try {
      ctx.go(buildPath(link.route, item as Record<string, string | number>));
    } catch {
      /* the item lacks a field the link needs */
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        {typeof item["status"] === "string" && <span className="badge" data-tone={tone(item["status"])}>{item["status"]}</span>}
      </div>
      {typeof item["description"] === "string" && <p className="muted text-sm">{item["description"]}</p>}
      {item["goal"] !== undefined && item["raised"] !== undefined && <Progress raised={item["raised"]} goal={item["goal"]} />}
      {link && <button className="btn-quiet" onClick={open}>Open</button>}
    </div>
  );
}

/** Colour for a status word, by what it usually means. Unknown words stay neutral. */
function tone(status: string): "good" | "bad" | "live" | "neutral" {
  const s = status.toLowerCase();
  if (/(success|funded|complete|paid|withdrawn)/.test(s)) return "good";
  if (/(fail|expired|refund|cancel|closed)/.test(s)) return "bad";
  if (/(active|open|live|pending)/.test(s)) return "live";
  return "neutral";
}

function Progress({ raised, goal }: { raised: unknown; goal: unknown }) {
  const r = Number(raised);
  const g = Number(goal);
  const pct = g > 0 ? Math.min(100, Math.round((r / g) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm"><span>{ugnot(raised)} raised</span><span className="muted">goal {ugnot(goal)}</span></div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full" style={{ background: "var(--line)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: "linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 60%, #7c6cf0))" }} />
      </div>
    </div>
  );
}

function Display({ el, ctx }: { el: Extract<RuntimeElement, { kind: "display" }>; ctx: Ctx }) {
  const out = sourceOutcome(el.source, ctx);
  const title = el.title ? <h3 className="font-semibold">{el.title}</h3> : null;
  if (!out) return <div className="card">{title}<p className="muted text-sm">No data source is connected.</p></div>;
  if (!out.ok) return <Failed message={out.message} />;
  if (out.value === undefined) return <div className="card">{title}<Loading /></div>;
  const value = out.value;

  let body: React.ReactNode;
  if (el.format === "progress" && isObj(value)) {
    body = (
      <div className="space-y-3">
        {typeof value["title"] === "string" && <p className="text-lg font-semibold">{value["title"]}</p>}
        {typeof value["description"] === "string" && <p className="muted text-sm">{value["description"]}</p>}
        <Progress raised={value["raised"]} goal={value["goal"]} />
        <p className="muted flex flex-wrap items-center gap-2 text-sm">
          <span>{String(value["contributors"] ?? 0)} contributors</span>
          <span className="badge" data-tone={tone(String(value["status"] ?? ""))}>{String(value["status"] ?? "unknown")}</span>
          {typeof value["secondsRemaining"] === "number" && value["secondsRemaining"] > 0 ? ` · ${Math.ceil(value["secondsRemaining"] / 60)} min left` : ""}
        </p>
      </div>
    );
  } else if ((el.format === "table" || el.format === "list") && Array.isArray(value)) {
    const rows = value.filter(isObj);
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 6);
    body = (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr>{cols.map((c) => <th key={c} className="p-1 text-left muted">{c}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className="p-1">{String(r[c] ?? "")}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  } else if (typeof value === "string") {
    body = <Markdown text={value} />;
  } else {
    body = <pre className="overflow-x-auto text-xs">{JSON.stringify(value, null, 2)}</pre>;
  }
  return <div className="card space-y-2">{title}{body}</div>;
}

function FormView({ el, ctx }: { el: Extract<RuntimeElement, { kind: "form" }>; ctx: Ctx }) {
  const action = el.actionId ? ctx.app.actions[el.actionId] : undefined;
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (!action) return <Failed report={false} message={`The form "${el.title}" is not connected to a realm action.`} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const outcome = await ctx.execute(action, values, el.fields, el.onSuccess, el.onError);
    setErrors(outcome.fieldErrors ?? {});
    // Keep what the person typed unless the transaction went through.
    if (outcome.ok) setValues({});
  };

  return (
    <form className="card space-y-3" onSubmit={submit} noValidate>
      <h3 className="font-semibold">{el.title}</h3>
      {el.fields.filter((f) => f.kind !== "hidden").map((f) => (
        <label key={f.name} className="block space-y-1 text-sm">
          <span>{f.label}{f.required && f.kind !== "checkbox" ? " *" : ""}</span>
          {f.kind === "textarea" ? (
            <textarea className="input" rows={3} value={String(values[f.name] ?? "")} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          ) : f.kind === "checkbox" ? (
            <input type="checkbox" checked={values[f.name] === true} onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })} />
          ) : (
            <input
              className="input"
              type={f.kind === "number" ? "number" : "text"}
              inputMode={f.kind === "gnot" ? "decimal" : undefined}
              placeholder={f.kind === "gnot" ? "e.g. 1.5" : undefined}
              value={String(values[f.name] ?? "")}
              onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
            />
          )}
          {errors[f.name] && <span className="text-xs" style={{ color: "var(--danger)" }}>{errors[f.name]}</span>}
        </label>
      ))}
      <button className="btn" type="submit" disabled={ctx.busy}>{ctx.busy ? "Waiting for wallet…" : el.submitLabel}</button>
    </form>
  );
}
