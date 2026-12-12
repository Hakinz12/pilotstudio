import { useEffect, useMemo, useRef, useState } from "react";
import { gno } from "../chain";
import { RPC_URL } from "../config";
import { findFunction, withDocComment } from "./source";

interface Props {
  realmPath: string;
  /** The function the app is about to call; its lines are highlighted. */
  functionName?: string;
  onClose(): void;
}

/** Shows a realm's source as stored on chain. Gno keeps the code itself on chain, so this is the real thing. */
export function SourceViewer({ realmPath, functionName, onClose }: Props) {
  const [files, setFiles] = useState<string[]>();
  const [file, setFile] = useState<string>();
  const [text, setText] = useState<string>();
  const [error, setError] = useState<string>();
  const mark = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    let live = true;
    gno()
      .files(realmPath)
      .then((names) => {
        if (!live) return;
        if (names.length === 0) throw new Error("This realm has no readable source files.");
        setFiles(names);
        setFile(names[0]);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not read the realm's files."));
    return () => {
      live = false;
    };
  }, [realmPath]);

  // When the realm has several files, open the one that contains the function.
  useEffect(() => {
    if (!files || !functionName || files.length < 2) return;
    let live = true;
    void (async () => {
      for (const name of files) {
        try {
          const src = await gno().source(realmPath, name);
          if (!live) return;
          if (findFunction(src, functionName)) return setFile(name);
        } catch {
          /* try the next file */
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [files, functionName, realmPath]);

  useEffect(() => {
    if (!file) return;
    let live = true;
    setText(undefined);
    gno()
      .source(realmPath, file)
      .then((src) => live && setText(src))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not read the file."));
    return () => {
      live = false;
    };
  }, [realmPath, file]);

  const range = useMemo(() => {
    const r = text && functionName ? findFunction(text, functionName) : undefined;
    return text && r ? withDocComment(text, r) : undefined;
  }, [text, functionName]);
  useEffect(() => {
    mark.current?.scrollIntoView({ block: "center" });
  }, [range, text]);

  const lines = text?.split("\n") ?? [];
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Realm source" className="card flex max-h-[85vh] w-full max-w-3xl flex-col gap-2 shadow-2xl">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Read the code before you sign</h2>
            <p className="muted mono break-all text-xs">{realmPath}</p>
          </div>
          <button className="rail-btn !h-7 !w-7" aria-label="Close source" onClick={onClose}>✕</button>
        </div>
        <p className="muted text-xs">This is the code stored on the Gno chain, read live from {RPC_URL.replace(/^https?:\/\//, "")}. It is what actually runs when you send the transaction.</p>
        {files && files.length > 1 && (
          <div className="seg self-start" role="group" aria-label="Source file">
            {files.map((f) => <button key={f} aria-pressed={f === file} onClick={() => setFile(f)}>{f}</button>)}
          </div>
        )}
        {error && <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
        {!error && text === undefined && <p className="muted text-sm">Reading from the chain…</p>}
        {text !== undefined && (
          <div className="scroll-thin mono min-h-0 flex-1 overflow-auto rounded-md text-xs" style={{ background: "var(--panel-2)" }} tabIndex={0} aria-label="Source code">
            {range && functionName && <p className="sticky top-0 px-3 py-1 text-[0.7rem]" style={{ background: "var(--accent-soft)" }}>Highlighted: {functionName}</p>}
            {lines.map((line, i) => {
              const n = i + 1;
              const on = range !== undefined && n >= range.start && n <= range.end;
              return (
                <div key={i} ref={on && n === range.start ? mark : undefined} className="flex" style={on ? { background: "var(--accent-soft)" } : undefined} data-highlight={on ? "true" : undefined}>
                  <span className="muted w-10 shrink-0 select-none pr-2 text-right">{n}</span>
                  <span className="whitespace-pre pr-3">{line || " "}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
