import { compileBlueprint } from "@pilotstudio/runtime";
import { useMemo, useState } from "react";
import { Canvas } from "./canvas/Canvas";
import { Chat } from "./chat/Chat";
import { ImportDialog } from "./import/ImportDialog";
import { JsonEditor } from "./editor/JsonEditor";
import { Preview } from "./preview/Preview";
import { PreviewBoundary } from "./preview/Boundary";
import { useBlueprint } from "./store";
import { useWallet } from "./wallet";
import { playerUrl } from "./player/share";

export function App() {
  const { blueprint, setBlueprint, reset } = useBlueprint();
  const wallet = useWallet();
  const [tab, setTab] = useState<"chat" | "canvas" | "json">("chat");
  const [wide, setWide] = useState(false);
  const [importing, setImporting] = useState(false);
  const [undo, setUndo] = useState<{ previous: typeof blueprint; text: string }>();
  const [copied, setCopied] = useState(false);
  const showWide = wide && tab === "canvas";
  const compiled = useMemo(() => compileBlueprint(blueprint), [blueprint]);

  return (
    <div className="flex h-screen flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)" }}>
        <div>
          <h1 className="font-bold">PilotStudio</h1>
          <p className="muted text-xs">{blueprint.name} · {blueprint.network.chainId}</p>
        </div>
        <div className="flex gap-2">
          <button
            className="btn"
            disabled={!compiled.ok}
            title={compiled.ok ? "Open the finished app in its own tab" : "Fix the blueprint problems first"}
            onClick={() => void playerUrl(blueprint).then((url) => window.open(url, "_blank", "noopener"))}
          >
            Open app
          </button>
          <button
            className="btn-quiet"
            disabled={!compiled.ok}
            onClick={() =>
              void playerUrl(blueprint).then(async (url) => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  window.prompt("Copy this link:", url);
                }
              })
            }
          >
            {copied ? "Link copied" : "Copy app link"}
          </button>
          <button className="btn-quiet" onClick={() => setImporting(true)}>Import realm</button>
          <button className="btn-quiet" onClick={reset}>Reset example</button>
        </div>
      </div>

      {undo && (
        <div role="status" className="flex items-center justify-between gap-3 border-b px-4 py-2 text-sm" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--accent) 10%, transparent)" }}>
          <span>{undo.text}. Your previous blueprint was replaced.</span>
          <span className="flex gap-3">
            <button className="underline" onClick={() => { setBlueprint(undo.previous); setUndo(undefined); }}>Undo</button>
            <button className="muted underline" onClick={() => setUndo(undefined)}>Dismiss</button>
          </span>
        </div>
      )}
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onImport={(next, text) => {
            setUndo({ previous: blueprint, text });
            setBlueprint(next);
            // On narrow windows the preview sits below the editor; bring it into view.
            setTimeout(() => document.getElementById("live-preview")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
          }}
        />
      )}

      <div className={`grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:overflow-hidden ${showWide ? "lg:grid-cols-1" : "lg:grid-cols-2"}`}>
        <section aria-label="Blueprint editor" className="flex min-h-[32rem] min-w-0 flex-col lg:min-h-0">
          <div role="tablist" aria-label="Blueprint views" className="mb-2 flex gap-1">
            {(["chat", "canvas", "json"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "btn !py-1" : "btn-quiet !py-1"} onClick={() => setTab(t)}>
                {t === "chat" ? "AI chat" : t === "canvas" ? "Canvas" : "JSON"}
              </button>
            ))}
            {tab === "canvas" && (
              <button className="btn-quiet !py-1 ml-auto" aria-pressed={wide} onClick={() => setWide(!wide)}>
                {wide ? "Show preview" : "Wide canvas"}
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1">
            {tab === "chat" ? <Chat blueprint={blueprint} onApply={setBlueprint} /> : tab === "canvas" ? <Canvas blueprint={blueprint} onChange={setBlueprint} /> : <JsonEditor blueprint={blueprint} onApply={setBlueprint} />}
          </div>
        </section>

        <section id="live-preview" aria-label="Live preview" hidden={showWide} className="min-w-0 lg:overflow-y-auto">
          <h2 className="mb-2 text-sm font-semibold">Live preview</h2>
          {compiled.ok ? (
            <PreviewBoundary resetKey={blueprint}><Preview app={compiled.app} wallet={wallet} /></PreviewBoundary>
          ) : (
            <div className="card">
              <h3 className="font-semibold">This blueprint can't be previewed yet</h3>
              <ul className="mt-2 list-disc pl-6 text-sm">{compiled.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
