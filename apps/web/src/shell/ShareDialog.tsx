import { useEffect, useState } from "react";
import { embedSnippet, embedUrl } from "../player/share";

interface Props {
  name: string;
  /** Link to the finished app, or undefined while it is still being built. */
  url: string | undefined;
  onClose(): void;
}

function CopyRow({ label, value, multiline }: { label: string; value: string; multiline?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      })
      .catch(() => undefined);
  };
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="muted text-xs">{label}</span>
        <button className="btn-quiet !py-0.5 text-xs" onClick={copy}>{done ? "Copied" : "Copy"}</button>
      </div>
      {multiline ? (
        <textarea readOnly rows={4} className="input mono text-xs" value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
      ) : (
        <input readOnly className="input mono text-xs" value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
      )}
    </div>
  );
}

/** Share the finished app as a link, or embed it in any page with an iframe. */
export function ShareDialog({ name, url, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Share and embed" className="card w-full max-w-xl space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Share {name}</h2>
            <p className="muted text-sm">The whole app is stored inside its link, so anyone can open it without an account.</p>
          </div>
          <button className="btn-quiet" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {!url ? (
          <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>Fix the blueprint problems first, then you can share the app.</p>
        ) : (
          <>
            <CopyRow label="App link" value={url} />
            <CopyRow label="Embed in a web page" value={embedSnippet(url, name)} multiline />
            <div className="flex flex-wrap gap-2">
              <a className="btn" href={url} target="_blank" rel="noopener noreferrer">Open app</a>
              <a className="btn-quiet" href={embedUrl(url)} target="_blank" rel="noopener noreferrer">Open embed view</a>
            </div>
            <p className="muted text-xs">Embedded apps need the visitor's Adena wallet to be available inside the frame. If a site's own settings block that, link to the app instead. Every transaction still asks for confirmation first.</p>
          </>
        )}
      </div>
    </div>
  );
}
