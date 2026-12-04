import { analyzeBlueprintText, type Blueprint, type TextProblem } from "@pilotstudio/blueprint";
import { useEffect, useState } from "react";
import { TEMPLATES } from "../templates";
import { projectId, type ProjectsState } from "../projects";
import { MAX_FILE_BYTES, downloadBlueprint } from "./files";

interface Props {
  initialTab?: "mine" | "new";
  state: ProjectsState;
  onClose(): void;
  onOpen(id: string): void;
  onRename(id: string, name: string): void;
  onDuplicate(id: string): void;
  onDelete(id: string): void;
  onCreate(blueprint: Blueprint): void;
  onImportRealm(initialPath?: string): void;
}

const ago = (t: number): string => {
  const m = Math.round((Date.now() - t) / 60000);
  if (!t || m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

export function ProjectsDialog({ initialTab = "mine", state, onClose, onOpen, onRename, onDuplicate, onDelete, onCreate, onImportRealm }: Props) {
  const [tab, setTab] = useState<"mine" | "new">(initialTab);
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState<string>();
  const [pasted, setPasted] = useState("");
  const [problems, setProblems] = useState<TextProblem[]>([]);
  const [fileNote, setFileNote] = useState<string>();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const importText = (text: string) => {
    const result = analyzeBlueprintText(text);
    const errors = result.problems.filter((p) => p.severity === "error");
    if (!result.blueprint || errors.length > 0) {
      setProblems(errors.length > 0 ? errors : [{ severity: "error", code: "SCHEMA_INVALID", message: "That is not a PilotStudio project." }]);
      return;
    }
    setProblems([]);
    onCreate(result.blueprint);
    onClose();
  };

  const pickFile = async (file: File | undefined) => {
    setFileNote(undefined);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setProblems([]);
      setFileNote("That file is too large to be a project (2 MB limit).");
      return;
    }
    importText(await file.text());
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Projects" className="card flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-hidden shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div role="tablist" className="flex gap-1">
            <button role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "btn" : "btn-quiet"} onClick={() => setTab("mine")}>My projects ({state.projects.length})</button>
            <button role="tab" aria-selected={tab === "new"} className={tab === "new" ? "btn" : "btn-quiet"} onClick={() => setTab("new")}>New project</button>
          </div>
          <button className="muted text-sm underline" onClick={onClose}>Close</button>
        </div>

        {tab === "mine" ? (
          <ul className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto">
            {state.projects.map((p) => {
              const id = projectId(p);
              const active = id === state.activeId;
              return (
                <li key={id} className="rounded-lg border p-3" style={{ borderColor: active ? "var(--accent)" : "var(--line)", background: active ? "var(--accent-soft)" : "transparent" }}>
                  <div className="flex flex-wrap items-center gap-2">
                    {editing === id ? (
                      <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); onRename(id, draft); setEditing(undefined); }}>
                        <input autoFocus className="input" value={draft} maxLength={80} aria-label="Project name" onChange={(e) => setDraft(e.target.value)} />
                        <button className="btn" type="submit">Save</button>
                      </form>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{p.blueprint.name} {active && <span className="chip ml-1">Open</span>}</p>
                        <p className="muted text-xs">{Object.keys(p.blueprint.nodes).length} nodes · edited {ago(p.updatedAt)}</p>
                      </div>
                    )}
                  </div>
                  {editing !== id && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {!active && <button className="btn" onClick={() => { onOpen(id); onClose(); }}>Open</button>}
                      <button className="btn-quiet" onClick={() => { setEditing(id); setDraft(p.blueprint.name); }}>Rename</button>
                      <button className="btn-quiet" onClick={() => { onDuplicate(id); onClose(); }}>Duplicate</button>
                      <button className="btn-quiet" onClick={() => downloadBlueprint(p.blueprint)}>Export file</button>
                      {confirming === id ? (
                        <>
                          <button className="btn-quiet" style={{ color: "var(--danger)", borderColor: "var(--danger)" }} onClick={() => { onDelete(id); setConfirming(undefined); }}>Yes, delete</button>
                          <button className="btn-quiet" onClick={() => setConfirming(undefined)}>Keep</button>
                        </>
                      ) : (
                        <button className="btn-quiet" onClick={() => setConfirming(id)}>Delete</button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto">
            <section>
              <h3 className="mb-2 text-sm font-semibold">Start from a template</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    className="rounded-lg border p-3 text-left transition-colors hover:bg-[var(--panel-2)]"
                    style={{ borderColor: "var(--line-strong)" }}
                    onClick={() => {
                      if ("importRealm" in t.make) {
                        onImportRealm(t.make.importRealm);
                      } else {
                        onCreate(t.make.blueprint());
                      }
                      onClose();
                    }}
                  >
                    <p className="font-medium">{t.title}</p>
                    <p className="muted mt-1 text-xs">{t.blurb}</p>
                    {t.note && <p className="mt-2 text-[0.7rem]" style={{ color: "var(--warn)" }}>{t.note}</p>}
                  </button>
                ))}
              </div>
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">From a deployed realm</h3>
              <p className="muted mb-2 text-xs">Paste any realm path. PilotStudio reads its functions from the chain and builds an app for it.</p>
              <button className="btn-quiet" onClick={() => { onImportRealm(); onClose(); }}>Import a realm…</button>
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">From a project file</h3>
              <p className="muted mb-2 text-xs">A <code>.pilotstudio.json</code> file exported from PilotStudio, or pasted below. It is checked before anything is added, and it never replaces your other projects.</p>
              <input type="file" accept=".json,application/json" aria-label="Choose a project file" className="text-xs" onChange={(e) => void pickFile(e.target.files?.[0])} />
              <textarea className="input mono mt-2 h-24 text-xs" placeholder="…or paste project JSON here" aria-label="Project JSON" value={pasted} onChange={(e) => setPasted(e.target.value)} />
              <button className="btn mt-2" disabled={pasted.trim() === ""} onClick={() => importText(pasted)}>Add project</button>
              {fileNote && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{fileNote}</p>}
              {problems.length > 0 && (
                <div role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  <p>This file can't be added:</p>
                  <ul className="list-disc pl-5">{problems.slice(0, 5).map((p, i) => <li key={i}>{p.span ? `Line ${p.span.line}: ` : ""}{p.message}</li>)}</ul>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
