import { useEffect, useState } from "react";
import type { Blueprint } from "@pilotstudio/blueprint";
import { downloadSite } from "../player/exportSite";
import { gno } from "../chain";
import { APPSTORE_REALM_PATH } from "../config";
import { embedSnippet, embedUrl, shortEmbedSnippet } from "../player/share";
import { ownerApps, publishedAs, shortAppUrl } from "../registry/registry";

interface Props {
  name: string;
  /** The app to export as a downloadable site. */
  blueprint?: Blueprint;
  /** Link to the finished app, or undefined while it is still being built. */
  url: string | undefined;
  /** The connected wallet's address, used to find this app among the person's published apps. */
  owner?: string | undefined;
  /** Opens the gallery's publish tab. */
  onPublish?(): void;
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
export function ShareDialog({ name, blueprint, url, owner, onPublish, onClose }: Props) {
  // A published app has a short link that reads it from the chain; look for it quietly, since it is only a convenience.
  const [short, setShort] = useState<string>();
  useEffect(() => {
    if (!owner) return;
    let live = true;
    ownerApps(gno(), APPSTORE_REALM_PATH, owner)
      .then((apps) => {
        const found = publishedAs(apps, name);
        if (live && found) setShort(shortAppUrl(location.origin, found.id));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [owner, name]);
  const [exporting, setExporting] = useState<"idle" | "busy" | "done">("idle");
  const [exportError, setExportError] = useState<string>();
  const download = async () => {
    if (!blueprint) return;
    setExporting("busy");
    setExportError(undefined);
    try {
      await downloadSite(blueprint);
      setExporting("done");
    } catch (e) {
      setExporting("idle");
      setExportError(e instanceof Error ? e.message : "The site could not be built.");
    }
  };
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
            {short ? (
              <>
                <CopyRow label="Short link (stored on the Gno chain)" value={short} />
                <CopyRow label="Embed with the short link" value={shortEmbedSnippet(short, name)} multiline />
                <p className="muted text-xs">It always shows the version you published. After changing the app, use Update in the gallery's "My published apps".</p>
              </>
            ) : (
              onPublish && (
                <p className="muted text-xs">
                  Want a short link instead of this long one? Publish the app to the on-chain gallery and it gets one.{" "}
                  <button className="underline" onClick={onPublish}>Publish to the gallery</button>
                </p>
              )
            )}
            <CopyRow label="App link (the whole app is inside it)" value={url} />
            <CopyRow label="Embed in a web page" value={embedSnippet(url, name)} multiline />
            <div className="flex flex-wrap gap-2">
              <a className="btn" href={url} target="_blank" rel="noopener noreferrer">Open app</a>
              <a className="btn-quiet" href={embedUrl(url)} target="_blank" rel="noopener noreferrer">Open embed view</a>
            </div>
            {blueprint && (
              <div className="space-y-1 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn" onClick={() => void download()} disabled={exporting === "busy"}>{exporting === "busy" ? "Building…" : "Download the site (.zip)"}</button>
                  <span className="muted text-xs">Your own copy of the website, with its design. Host it anywhere.</span>
                </div>
                {exporting === "done" && <p role="status" className="text-xs">Downloaded. The folder's README.txt says how to put it online.</p>}
                {exportError && <p role="alert" className="text-xs" style={{ color: "var(--danger)" }}>{exportError}</p>}
              </div>
            )}
            <p className="muted text-xs">Embedded apps need the visitor's Adena wallet to be available inside the frame. If a site's own settings block that, link to the app instead. Every transaction still asks for confirmation first.</p>
          </>
        )}
      </div>
    </div>
  );
}
