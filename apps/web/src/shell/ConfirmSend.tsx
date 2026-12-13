import { formatGnot } from "@pilotstudio/gno-client";
import { useEffect, useState } from "react";
import { SourceViewer } from "./SourceViewer";
import { rememberRealm, type CallSummary } from "../safety";

interface Props {
  summary: CallSummary;
  /** Something the chain does besides what the call sends, such as locking a storage deposit. */
  extra?: string;
  onConfirm(): void;
  onCancel(): void;
}

/** Shown before every transaction, so the person sees exactly what Adena is about to be asked to sign. */
export function ConfirmSend({ summary, extra, onConfirm, onCancel }: Props) {
  const [trust, setTrust] = useState(false);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !reading && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, reading]);

  const confirm = () => {
    if (summary.unfamiliarRealm && trust) rememberRealm(summary.realmPath);
    onConfirm();
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div role="dialog" aria-modal="true" aria-label="Confirm transaction" className="card w-full max-w-md space-y-3 shadow-2xl">
        <h2 className="text-lg font-semibold">Confirm this transaction</h2>
        <p className="muted text-sm">Your wallet will ask you to sign it next. Nothing is sent until you do.</p>

        {summary.unfamiliarRealm && (
          <p role="alert" className="rounded-lg border p-2 text-sm" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>
            This app calls a realm that PilotStudio did not publish and you have not approved before. Anyone can deploy a realm, so read its code before you send funds.
          </p>
        )}

        <dl className="space-y-1 text-sm">
          <div><dt className="muted inline">Action: </dt><dd className="inline mono">{summary.functionName}</dd></div>
          <div><dt className="muted inline">Realm: </dt><dd className="inline mono break-all">{summary.realmPath}</dd></div>
          <div><button className="underline" style={{ color: "var(--accent)" }} onClick={() => setReading(true)}>Read this realm's code</button> <span className="muted text-xs">(stored on the chain, so you can check what it does)</span></div>
          <div><dt className="muted inline">Network: </dt><dd className="inline">Onyx testnet (onyx-1)</dd></div>
          <div>
            <dt className="muted inline">Sends: </dt>
            <dd className="inline font-semibold">{summary.sendUgnot > 0n ? `${formatGnot(summary.sendUgnot)} GNOT` : "no funds"}</dd>
          </div>
          {extra && <div className="muted">{extra}</div>}
          {summary.args.length > 0 && (
            <div>
              <dt className="muted">Arguments</dt>
              <dd><ol className="mono list-decimal pl-6 text-xs">{summary.args.map((a, i) => <li key={i} className="break-all">{a === "" ? "(empty)" : a.length > 200 ? `${a.slice(0, 200)}… (${a.length.toLocaleString("en")} characters in all)` : a}</li>)}</ol></dd>
            </div>
          )}
        </dl>

        {summary.unfamiliarRealm && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
            Don't warn me again about this realm
          </label>
        )}

        <div className="flex gap-2">
          <button className="btn" onClick={confirm} autoFocus>Continue to wallet</button>
          <button className="btn-quiet" onClick={onCancel}>Cancel</button>
        </div>
      </div>
      {reading && <SourceViewer realmPath={summary.realmPath} functionName={summary.functionName} onClose={() => setReading(false)} />}
    </div>
  );
}
