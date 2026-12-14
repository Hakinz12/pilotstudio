import type { Blueprint } from "@pilotstudio/blueprint";
import type { CallTx } from "@pilotstudio/gno-client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { gno } from "../chain";
import { APPSTORE_REALM_PATH, EXPLORER_BASE } from "../config";
import { reportProblem } from "../problems/store";
import { summarizeCall, type CallSummary } from "../safety";
import { ConfirmSend } from "../shell/ConfirmSend";
import type { WalletState } from "../wallet";
import {
  PAGE_SIZE,
  MAX_APP_BYTES,
  appPageUrl,
  compactJson,
  explainRegistryError,
  estimateDepositUgnot,
  fetchApp,
  forkTx,
  formatDeposit,
  likeTx,
  listApps,
  ownerApps,
  parentOf,
  publishedAs,
  rememberPublished,
  publishProblems,
  shortAppUrl,
  publishTx,
  unpublishTx,
  updateTx,
  type Parent,
  type RegistryApp,
} from "./registry";

type Tab = "browse" | "publish" | "mine";
type Note = { kind: "ok" | "error"; text: string; hash?: string };

interface Props {
  blueprint: Blueprint;
  wallet: WalletState;
  tab: Tab;
  /** An app to show first, from a link such as ?app=3. */
  focusId?: number;
  /** Adds the app to the person's projects as their own copy. */
  onOpenCopy(blueprint: Blueprint, parent: Parent): void;
  onClose(): void;
}

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 7)}…${a.slice(-4)}` : a);
const kb = (n: number) => `${(n / 1000).toFixed(1)} KB`;

/** Confirm, sign and report one transaction, the same way the live app does. */
function useSender(wallet: WalletState) {
  const [confirming, setConfirming] = useState<{ summary: CallSummary; extra?: string; resolve(ok: boolean): void }>();
  const [busy, setBusy] = useState(false);
  const send = useCallback(
    async (label: string, tx: CallTx, extra?: string): Promise<{ ok: true; hash: string } | { ok: false; message: string }> => {
      setBusy(true);
      try {
        const approved = await new Promise<boolean>((resolve) => setConfirming({ summary: summarizeCall(tx), ...(extra ? { extra } : {}), resolve }));
        setConfirming(undefined);
        if (!approved) return { ok: false, message: "Cancelled. Nothing was sent." };
        return { ok: true, hash: await wallet.send(tx) };
      } catch (error) {
        const raw = error instanceof Error && error.message ? error.message : `${label} failed.`;
        reportProblem({ source: "Transaction", subject: label, detail: raw });
        return { ok: false, message: explainRegistryError(raw) };
      } finally {
        setConfirming(undefined);
        setBusy(false);
      }
    },
    [wallet],
  );
  const dialog = confirming ? (
    <ConfirmSend summary={confirming.summary} {...(confirming.extra ? { extra: confirming.extra } : {})} onConfirm={() => confirming.resolve(true)} onCancel={() => confirming.resolve(false)} />
  ) : null;
  return { send, busy, dialog };
}

export function RegistryDialog({ blueprint, wallet, tab: initialTab, focusId, onOpenCopy, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [note, setNote] = useState<Note>();
  const sender = useSender(wallet);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !sender.dialog && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sender.dialog]);

  const report = (r: { ok: true; hash: string } | { ok: false; message: string }, done: string): boolean => {
    setNote(r.ok ? { kind: "ok", text: done, ...(r.hash ? { hash: r.hash } : {}) } : { kind: "error", text: r.message });
    if (r.ok) setRefresh((n) => n + 1);
    return r.ok;
  };

  const needWallet = (): boolean => {
    if (wallet.address) return true;
    void wallet.connect();
    setNote({ kind: "error", text: "Connect your Adena wallet, then try again." });
    return false;
  };

  const base = wallet.address ? { caller: wallet.address, realmPath: APPSTORE_REALM_PATH } : undefined;

  const open = async (app: RegistryApp) => {
    setNote(undefined);
    try {
      const got = await fetchApp(gno(), APPSTORE_REALM_PATH, app.id);
      if (!got.ok) return setNote({ kind: "error", text: got.message });
      onOpenCopy(got.blueprint, { id: app.id, name: app.name });
    } catch (error) {
      setNote({ kind: "error", text: explainRegistryError(error instanceof Error ? error.message : "Could not read the app from the chain.") });
    }
  };

  const like = async (app: RegistryApp) => {
    if (!needWallet() || !base) return;
    report(await sender.send("Like app", likeTx(base, app.id)), `Liked "${app.name}".`);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="App gallery" className="card flex max-h-[88dvh] w-full max-w-2xl flex-col gap-3 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">App gallery</h2>
            <p className="muted text-sm">Apps published on the Gno chain. Open one as your own copy, or publish yours.</p>
          </div>
          <button className="btn-quiet" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="seg" role="group" aria-label="Gallery sections">
          {(["browse", "publish", "mine"] as const).map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => { setTab(t); setNote(undefined); }}>{t === "browse" ? "Browse" : t === "publish" ? "Publish this app" : "My published apps"}</button>
          ))}
        </div>

        {note && (
          <p role="status" className="rounded-lg border p-2 text-sm" style={{ borderColor: note.kind === "ok" ? "var(--ok)" : "var(--danger)", color: note.kind === "ok" ? "var(--ok)" : "var(--danger)" }}>
            {note.text}
            {note.hash && <span className="muted"> Transaction <code>{note.hash.slice(0, 12)}…</code></span>}
          </p>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {tab === "browse" && <Browse key={refresh} focusId={focusId} busy={sender.busy} onOpen={open} onLike={like} />}
          {tab === "publish" && (
            <Publish
              blueprint={blueprint}
              wallet={wallet}
              busy={sender.busy}
              onPublish={async (fields, parent) => {
                if (!needWallet() || !base) return;
                const tx = parent ? forkTx(base, parent.id, blueprint, fields) : publishTx(base, blueprint, fields);
                const deposit = formatDeposit(estimateDepositUgnot(blueprint, fields));
                const ok = report(await sender.send("Publish app", tx, `The chain also locks a storage deposit of about ${deposit} GNOT for the stored app.`), `Published "${fields.name.trim()}".`);
                if (ok) {
                  setTab("mine");
                  // Remember which gallery app this project became, so Share can offer its short link.
                  ownerApps(gno(), APPSTORE_REALM_PATH, base.caller)
                    .then((apps) => {
                      const mine = publishedAs(apps, fields.name);
                      if (mine) rememberPublished(blueprint.id, { id: mine.id, name: mine.name });
                    })
                    .catch(() => undefined);
                }
              }}
            />
          )}
          {tab === "mine" && (
            <Mine
              key={refresh}
              blueprint={blueprint}
              wallet={wallet}
              busy={sender.busy}
              onUpdate={async (app) => {
                if (!base) return;
                const fields = { name: app.name, tagline: app.description };
                const problems = publishProblems(blueprint, fields);
                if (problems.length > 0) return setNote({ kind: "error", text: problems[0]! });
                if (report(await sender.send("Update app", updateTx(base, app.id, blueprint, fields)), `Updated "${app.name}" to the app that is open now.`)) rememberPublished(blueprint.id, { id: app.id, name: app.name });
              }}
              onUnpublish={async (app) => {
                if (!base) return;
                report(await sender.send("Unpublish app", unpublishTx(base, app.id)), `Removed "${app.name}" from the gallery.`);
              }}
            />
          )}
        </div>
        <p className="muted text-xs">
          Read on the chain at{" "}
          <a className="underline" href={`${EXPLORER_BASE}${APPSTORE_REALM_PATH.replace(/^gno\.land/, "")}`} target="_blank" rel="noreferrer">{APPSTORE_REALM_PATH}</a>.
        </p>
      </div>
      {sender.dialog}
    </div>
  );
}

function Chips({ app }: { app: RegistryApp }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="chip">♥ {app.likes}</span>
      <span className="chip">{app.forks} fork{app.forks === 1 ? "" : "s"}</span>
      <span className="chip">v{app.version}</span>
      <span className="chip">{kb(app.size)}</span>
      {app.forkOf > 0 && <span className="chip">fork of #{app.forkOf}</span>}
      <span className="muted mono" title={app.owner}>by {short(app.owner)}</span>
    </div>
  );
}

function AppCard({ app, actions, highlight }: { app: RegistryApp; actions: ReactNode; highlight?: boolean }) {
  return (
    <article className="rounded-lg border p-3" style={{ borderColor: highlight ? "var(--accent)" : "var(--line)" }} aria-label={`Gallery app ${app.name}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="truncate font-semibold">{app.name} <span className="muted font-normal">#{app.id}</span></h3>
          {app.description && <p className="text-sm">{app.description}</p>}
          <Chips app={app} />
          {app.realmPath && <p className="muted mono truncate text-xs" title={app.realmPath}>{app.realmPath}</p>}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">{actions}</div>
      </div>
    </article>
  );
}

function Browse({ focusId, busy, onOpen, onLike }: { focusId: number | undefined; busy: boolean; onOpen(a: RegistryApp): void; onLike(a: RegistryApp): void }) {
  const [apps, setApps] = useState<RegistryApp[]>([]);
  const [linked, setLinked] = useState<RegistryApp>();
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  const load = useCallback(async (offset: number) => {
    setState("loading");
    try {
      const page = await listApps(gno(), APPSTORE_REALM_PATH, offset, PAGE_SIZE);
      setApps((prev) => (offset === 0 ? page : [...prev, ...page]));
      setMore(page.length === PAGE_SIZE);
      setState("ready");
    } catch (e) {
      setError(explainRegistryError(e instanceof Error ? e.message : "The gallery could not be read."));
      setState("error");
    }
  }, []);

  useEffect(() => { void load(0); }, [load]);
  useEffect(() => {
    if (focusId === undefined) return;
    void fetchApp(gno(), APPSTORE_REALM_PATH, focusId).then((r) => r.ok && setLinked(r.app)).catch(() => undefined);
  }, [focusId]);

  const actions = (a: RegistryApp) => (
    <>
      <button className="btn" disabled={busy} onClick={() => onOpen(a)}>Open as my copy</button>
      <button className="btn-quiet" disabled={busy} onClick={() => onLike(a)}>♥ Like</button>
      <a className="btn-quiet text-center" href={appPageUrl(EXPLORER_BASE, APPSTORE_REALM_PATH, a.id)} target="_blank" rel="noreferrer">On gno.land</a>
    </>
  );

  return (
    <>
      {linked && <AppCard app={linked} actions={actions(linked)} highlight />}
      {state === "error" && (
        <div role="alert" className="space-y-2 text-sm" style={{ color: "var(--danger)" }}>
          <p>{error}</p>
          <button className="btn-quiet" onClick={() => void load(0)}>Try again</button>
        </div>
      )}
      {state === "ready" && apps.length === 0 && !linked && <p className="muted text-sm">Nothing is published yet. Be the first: open "Publish this app".</p>}
      {apps.filter((a) => a.id !== linked?.id).map((a) => <AppCard key={a.id} app={a} actions={actions(a)} />)}
      {state === "loading" && <p className="muted text-sm">Reading the gallery from the chain…</p>}
      {state === "ready" && more && <button className="btn-quiet" onClick={() => void load(apps.length)}>Show more</button>}
    </>
  );
}

function Publish({ blueprint, wallet, busy, onPublish }: { blueprint: Blueprint; wallet: WalletState; busy: boolean; onPublish(fields: { name: string; tagline: string }, parent: Parent | undefined): void }) {
  const [name, setName] = useState(blueprint.name.slice(0, 60));
  const [tagline, setTagline] = useState("");
  const parent = useMemo(() => parentOf(blueprint.id), [blueprint.id]);
  const [asFork, setAsFork] = useState(true);
  const fields = { name, tagline };
  const problems = useMemo(() => publishProblems(blueprint, fields), [blueprint, name, tagline]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = useMemo(() => new TextEncoder().encode(compactJson(blueprint)).length, [blueprint]);
  const deposit = useMemo(() => formatDeposit(estimateDepositUgnot(blueprint, fields)), [blueprint, name, tagline]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (problems.length === 0) onPublish(fields, parent && asFork ? parent : undefined); }}>
      <p className="text-sm">The app is stored on the chain as readable JSON. Anyone can open it and make it their own, and you can update or remove yours at any time.</p>
      <label className="block space-y-1 text-sm">
        <span className="muted">Name</span>
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="App name" />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="muted">Tagline (optional)</span>
        <input className="input" value={tagline} maxLength={140} onChange={(e) => setTagline(e.target.value)} aria-label="Tagline" placeholder="One line about what it does" />
      </label>
      {parent && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={asFork} onChange={(e) => setAsFork(e.target.checked)} />
          <span>Publish as a fork of <strong>{parent.name}</strong> (#{parent.id}), so the two are linked in the gallery.</span>
        </label>
      )}
      <ul className="muted space-y-0.5 text-sm">
        <li>Size: {kb(size)} of {kb(MAX_APP_BYTES)}.</li>
        <li>The chain locks a storage deposit of about <strong>{deposit} GNOT</strong> (100 ugnot per byte) and, as far as the network's rules allow, gives it back when you remove the app. You also pay the usual transaction fee.</li>
      </ul>
      {problems.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm" style={{ color: "var(--danger)" }}>
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {wallet.address ? (
          <button key="publish" className="btn" type="submit" disabled={busy || problems.length > 0}>{busy ? "Waiting for wallet…" : "Publish"}</button>
        ) : (
          <button key="connect" className="btn" type="button" disabled={wallet.connecting} onClick={() => void wallet.connect()}>{wallet.connecting ? "Connecting…" : "Connect Adena to publish"}</button>
        )}
        {wallet.error && <span className="text-xs" style={{ color: "var(--danger)" }}>{wallet.error}</span>}
      </div>
    </form>
  );
}

function CopyShortLink({ id, name }: { id: number; name: string }) {
  const [done, setDone] = useState(false);
  const url = shortAppUrl(location.origin, id, name);
  return (
    <button
      className="btn-quiet"
      title={url}
      onClick={() => {
        void navigator.clipboard.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => window.prompt("Copy this link:", url));
      }}
    >
      {done ? "Copied" : "Copy short link"}
    </button>
  );
}

function Mine({ blueprint, wallet, busy, onUpdate, onUnpublish }: { blueprint: Blueprint; wallet: WalletState; busy: boolean; onUpdate(a: RegistryApp): void; onUnpublish(a: RegistryApp): void }) {
  const [apps, setApps] = useState<RegistryApp[]>();
  const [error, setError] = useState("");
  const owner = wallet.address;

  useEffect(() => {
    if (!owner) return;
    let live = true;
    ownerApps(gno(), APPSTORE_REALM_PATH, owner)
      .then((list) => live && setApps(list))
      .catch((e: unknown) => live && setError(explainRegistryError(e instanceof Error ? e.message : "Could not read your apps.")));
    return () => { live = false; };
  }, [owner]);

  if (!owner) {
    return (
      <div className="space-y-2 text-sm">
        <p>Connect your wallet to see the apps you have published.</p>
        <button className="btn" disabled={wallet.connecting} onClick={() => void wallet.connect()}>{wallet.connecting ? "Connecting…" : "Connect Adena"}</button>
      </div>
    );
  }
  if (error) return <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{error}</p>;
  if (!apps) return <p className="muted text-sm">Reading your apps from the chain…</p>;
  if (apps.length === 0) return <p className="muted text-sm">You have not published anything yet.</p>;
  return (
    <>
      <p className="muted text-sm">"Update" replaces the stored app with <strong>{blueprint.name}</strong>, the app that is open now.</p>
      {apps.map((a) => (
        <AppCard
          key={a.id}
          app={a}
          actions={
            <>
              <CopyShortLink id={a.id} name={a.name} />
              <button className="btn" disabled={busy} onClick={() => onUpdate(a)}>Update</button>
              <button className="btn-quiet" disabled={busy} onClick={() => onUnpublish(a)}>Unpublish</button>
            </>
          }
        />
      ))}
    </>
  );
}
