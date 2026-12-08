import { blueprintFromRealm, type Blueprint, type RealmImportReport } from "@pilotstudio/blueprint";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { gno } from "../chain";
import { DEFAULT_REALM_PATH, payableFor } from "../config";
import { normalizeRealmPath } from "./path";

interface Props {
  onClose(): void;
  /** Fills the box and reads the realm straight away (used by templates). */
  initialPath?: string;
  onImport(blueprint: Blueprint, summary: string): void;
}

type Found = { realmPath: string; blueprint: Blueprint; report: RealmImportReport; total: number };

export function ImportDialog({ onClose, onImport, initialPath }: Props) {
  const [text, setText] = useState(initialPath ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [found, setFound] = useState<Found>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const read = async (e?: FormEvent) => {
    e?.preventDefault();
    const realmPath = normalizeRealmPath(text);
    setFound(undefined);
    if (!realmPath) {
      setError("That doesn't look like a realm. Use a path like gno.land/r/<address>/<name>, or paste a link from the explorer.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const functions = await gno().functions(realmPath);
      if (functions.length === 0) throw new Error("That realm has no exported functions.");
      const { blueprint, report } = blueprintFromRealm({ realmPath, functions, ...(payableFor(realmPath) ? { payable: payableFor(realmPath)! } : {}) });
      setFound({ realmPath, blueprint, report, total: functions.length });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that realm.");
    } finally {
      setBusy(false);
    }
  };

  const { report } = found ?? {};
  useEffect(() => {
    if (initialPath) void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" style={{ background: "rgb(0 0 0 / 0.45)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Import a realm" className="card max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Import a realm</h2>
            <p className="muted text-sm">Paste any deployed realm. PilotStudio reads its functions from the chain and builds an app for it.</p>
          </div>
          <button className="muted text-sm underline" onClick={onClose}>Close</button>
        </div>

        <form onSubmit={read} className="space-y-2">
          <label className="block space-y-1 text-sm">
            <span>Realm path or explorer link</span>
            <input ref={input} className="input font-mono text-xs" value={text} placeholder="gno.land/r/<address>/<name>" onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn" type="submit" disabled={busy || text.trim() === ""}>{busy ? "Reading…" : "Read realm"}</button>
            <button className="btn-quiet" type="button" onClick={() => setText(DEFAULT_REALM_PATH)}>Use the demo crowdfund realm</button>
          </div>
        </form>

        {error && <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{error}</p>}

        {found && report && (
          <div className="space-y-3 border-t pt-3 text-sm" style={{ borderColor: "var(--line)" }}>
            <p>
              Found <strong>{found.total}</strong> functions. The new app has <strong>{report.actions.length}</strong> action page{report.actions.length === 1 ? "" : "s"}
              {report.render ? ", the realm's own page" : ""}
              {report.reads.length > 0 ? ` and ${report.reads.length} value${report.reads.length === 1 ? "" : "s"} on the home page` : ""}.
            </p>
            {report.actions.length > 0 && <p className="muted">Actions: {report.actions.join(", ")}</p>}
            {report.reads.length > 0 && <p className="muted">Shown on home: {report.reads.join(", ")}</p>}
            {report.skipped.length > 0 && (
              <details>
                <summary className="muted cursor-pointer">{report.skipped.length} function{report.skipped.length === 1 ? "" : "s"} left out</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {report.skipped.map((s) => <li key={s.name}><code>{s.name}</code>: {s.reason}</li>)}
                </ul>
              </details>
            )}
            <p className="muted text-xs">This adds a new project. Your other projects are not changed.</p>
            <button className="btn" onClick={() => { onImport(found.blueprint, `Imported ${found.realmPath.split("/").pop()}`); onClose(); }}>Create the app</button>
          </div>
        )}
      </div>
    </div>
  );
}
