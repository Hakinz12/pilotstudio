import { compileBlueprint } from "@pilotstudio/runtime";
import { sortedNodes, validateBlueprint, type Blueprint, type BlueprintDiff } from "@pilotstudio/blueprint";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Canvas } from "./canvas/Canvas";
import { Chat } from "./chat/Chat";
import { ImportDialog } from "./import/ImportDialog";
import { JsonEditor } from "./editor/JsonEditor";
import { Preview } from "./preview/Preview";
import { PreviewBoundary } from "./preview/Boundary";
import { ExplainView } from "./explain/ExplainView";
import { explainApp } from "./explain/explain";
import { CommandPalette } from "./palette/CommandPalette";
import type { Command } from "./palette/search";
import { ShareDialog } from "./shell/ShareDialog";
import { Splitter } from "./shell/Splitter";
import { useLayout } from "./shell/layout";
import { Tree } from "./shell/Tree";
import { Welcome, hasSeenWelcome, markWelcomeSeen } from "./shell/Welcome";
import { blankBlueprint } from "./templates";
import { typeLabel } from "./canvas/describe";
import { IconApp, IconChat, IconCode, IconFolder, IconInfo, IconGraph, IconLink, IconMoon, IconMore, IconReset, IconSplit, IconSun, Logo } from "./shell/icons";
import { ProjectsDialog } from "./projects/ProjectsDialog";
import { useProjects } from "./store";
import { useTheme } from "./theme";
import { useWallet } from "./wallet";
import { playerUrl } from "./player/share";

type View = "split" | "graph" | "app" | "json" | "explain" | "chat";
const VIEWS: { id: View; label: string; icon: () => ReactNode; mobileOnly?: boolean }[] = [
  { id: "chat", label: "AI chat", icon: IconChat, mobileOnly: true },
  { id: "split", label: "Graph and app", icon: IconSplit },
  { id: "graph", label: "Graph", icon: IconGraph },
  { id: "app", label: "App", icon: IconApp },
  { id: "json", label: "Code", icon: IconCode },
  { id: "explain", label: "Explain", icon: IconInfo },
];

export function App() {
  const { state, blueprint, setBlueprint, create, open, rename, duplicate, remove, reset, storageError, undo, redo, canUndo, canRedo } = useProjects();
  const wallet = useWallet();
  const [theme, toggleTheme] = useTheme();
  const { layout, set: setSize, reset: resetLayout } = useLayout();
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>("split");
  const [preview, setPreview] = useState<{ blueprint: Blueprint; diff: BlueprintDiff } | undefined>();
  const [importing, setImporting] = useState<{ path?: string } | undefined>();
  const [projectsOpen, setProjectsOpen] = useState<false | "mine" | "new">(false);
  const [welcome, setWelcome] = useState(() => !hasSeenWelcome());
  const [notice, setNotice] = useState<string>();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [demoSignal, setDemoSignal] = useState(0);
  const [share, setShare] = useState<{ url: string | undefined } | undefined>();
  const [copied, setCopied] = useState(false);
  const [focus, setFocus] = useState<{ id: string; seq: number }>();
  const compiled = useMemo(() => compileBlueprint(blueprint), [blueprint]);
  const problems = useMemo(() => validateBlueprint(blueprint).errors.length, [blueprint]);

  // Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z (or Ctrl+Y) redoes, except while typing in a field that has its own undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((open) => !open); return; }
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable=true], .cm-editor") !== null)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((key === "z" && e.shiftKey) || key === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const openApp = () => void playerUrl(blueprint).then((url) => window.open(url, "_blank", "noopener"));
  const openShare = () => {
    if (!compiled.ok) return setShare({ url: undefined });
    void playerUrl(blueprint).then((url) => setShare({ url }));
  };
  const copyLink = () =>
    void playerUrl(blueprint).then(async (url) => {
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        window.prompt("Copy this link:", url);
      }
    });
  const select = (id: string) => {
    if (view === "app" || view === "json" || view === "chat" || view === "explain") setView("split");
    setFocus({ id, seq: (focus?.seq ?? 0) + 1 });
  };

  const commands: Command[] = [
    ...VIEWS.filter((v) => !v.mobileOnly).map((v): Command => ({ id: `view-${v.id}`, title: v.label, group: "Go to", run: () => setView(v.id) })),
    { id: "act-demo", title: "Play the guided demo", group: "Action", keywords: "tour walkthrough sample prompts try", run: () => { setView(window.matchMedia("(min-width: 1024px)").matches ? "split" : "chat"); setDemoSignal((n) => n + 1); } },
    { id: "act-undo", title: "Undo", group: "Action", hint: "Ctrl+Z", run: undo },
    { id: "act-redo", title: "Redo", group: "Action", hint: "Ctrl+Shift+Z", run: redo },
    { id: "act-open", title: "Open the finished app", group: "Action", keywords: "player launch", run: openApp },
    { id: "act-share", title: "Share and embed…", group: "Action", keywords: "iframe snippet link publish", run: openShare },
    { id: "act-copy", title: "Copy app link", group: "Action", keywords: "share url", run: copyLink },
    { id: "act-new", title: "New project…", group: "Action", keywords: "create template", run: () => setProjectsOpen("new") },
    { id: "act-projects", title: "Switch project…", group: "Action", keywords: "open my projects", run: () => setProjectsOpen("mine") },
    { id: "act-import", title: "Import a realm…", group: "Action", keywords: "gno.land path", run: () => setImporting({}) },
    { id: "act-theme", title: theme === "dark" ? "Switch to light mode" : "Switch to dark mode", group: "Action", keywords: "theme appearance", run: toggleTheme },
    { id: "act-layout", title: "Reset panel sizes", group: "Action", keywords: "layout", run: () => resetLayout() },
    { id: "act-welcome", title: "Show the welcome tour", group: "Action", keywords: "help intro", run: () => setWelcome(true) },
    ...state.projects.filter((p) => p.blueprint.id !== state.activeId).map((p): Command => ({ id: `proj-${p.blueprint.id}`, title: p.blueprint.name, group: "Project", keywords: "switch open", run: () => open(p.blueprint.id) })),
    ...sortedNodes(blueprint).map((n): Command => ({ id: `node-${n.id}`, title: n.name, group: "Node", hint: typeLabel(n.type), keywords: typeLabel(n.type), run: () => select(n.id) })),
  ];

  const graph = <Canvas key={blueprint.id} blueprint={blueprint} onChange={setBlueprint} {...(focus ? { focus } : {})} {...(preview ? { ghost: preview } : {})} />;
  const app = (
    <div className="frame mx-auto flex max-h-full w-full max-w-[34rem] flex-col" id="live-preview">
      <div className="frame-bar">
        <span className="dot dot-ok" />
        <span className="mono min-w-0 flex-1 truncate">{blueprint.name}</span>
        <span className="chip mono">{blueprint.network.chainId}</span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
        {compiled.ok ? (
          <PreviewBoundary resetKey={blueprint}><Preview app={compiled.app} wallet={wallet} /></PreviewBoundary>
        ) : (
          <div className="card">
            <h3 className="font-semibold">This blueprint can't be previewed yet</h3>
            <ul className="mt-2 list-disc pl-6 text-sm">{compiled.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );

  // Desktop shows the chosen view plus the assistant on the right. On a phone each view fills the screen.
  const explanation = useMemo(() => (compiled.ok ? explainApp(compiled.app) : undefined), [compiled]);
  const centre = view === "chat" ? null : view === "explain" ? (explanation ? <ExplainView explanation={explanation} /> : <div className="card">Fix the blueprint problems first, then this page can explain the app.</div>) : view === "graph" ? graph : view === "app" ? <div className="h-full overflow-y-auto">{app}</div> : view === "json" ? <JsonEditor key={blueprint.id} blueprint={blueprint} onApply={setBlueprint} /> : (
    <div ref={splitRef} className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto lg:flex-row lg:gap-0 lg:overflow-visible" style={{ "--graph-pct": `${layout.split * 100}%` } as CSSProperties}>
      <div className="h-[26rem] min-w-0 shrink-0 lg:h-auto lg:min-h-0 lg:w-[var(--graph-pct)]">{graph}</div>
      <Splitter label="graph and app" onDrag={(dx) => setSize("split", layout.split + dx / Math.max(1, splitRef.current?.clientWidth ?? 1))} onReset={() => resetLayout("split")} />
      <div className="min-w-0 shrink-0 pb-3 lg:min-h-0 lg:flex-1 lg:shrink lg:overflow-y-auto lg:pb-0 lg:pl-4">{app}</div>
    </div>
  );

  return (
    <div className="flex h-screen flex-col">
      <header className="topbar flex h-12 shrink-0 items-center gap-3 px-3">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="hidden font-semibold tracking-tight sm:inline">PilotStudio</span>
        </div>
        <span className="muted hidden text-xs sm:inline">/</span>
        <button className="btn-quiet !py-1 min-w-0 max-w-[14rem] truncate" title="Projects" onClick={() => setProjectsOpen("mine")}>{blueprint.name} ▾</button>
        <span className="hidden md:contents"><span className="chip mono"><span className="dot dot-ok" />{blueprint.network.chainId}</span></span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="flex items-center" role="group" aria-label="History">
            <button className="btn-quiet !px-2" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>↶</button>
            <button className="btn-quiet !px-2" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>↷</button>
          </div>
          <button className="btn-quiet hidden md:inline-flex" onClick={() => setPalette(true)} aria-label="Open command palette" title="Command palette (Ctrl+K)">Search <span className="chip mono ml-1">Ctrl K</span></button>
          <button className="btn-quiet hidden lg:inline-flex" onClick={() => setImporting({})}>Import realm</button>
          <button className="btn-quiet hidden lg:inline-flex" onClick={openShare}>{copied ? "Link copied" : "Share"}</button>
          <button className="btn" disabled={!compiled.ok} title={compiled.ok ? "Open the finished app in its own tab" : "Fix the blueprint problems first"} onClick={openApp}>Open app</button>
          <div className="relative">
            <button className="rail-btn" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><IconMore /></button>
            {menu && (
              <div role="menu" className="card absolute right-0 top-10 z-30 w-52 space-y-0.5 !p-1.5 shadow-xl" onClick={() => setMenu(false)}>
                <button role="menuitem" className="tree-row md:hidden" onClick={() => setPalette(true)}>Search…</button>
                <button role="menuitem" className="tree-row" onClick={() => setProjectsOpen("mine")}>Projects…</button>
                <button role="menuitem" className="tree-row lg:hidden" onClick={() => setImporting({})}>Import realm</button>
                <button role="menuitem" className="tree-row lg:hidden" onClick={openShare}>Share and embed…</button>
                <button role="menuitem" className="tree-row" onClick={() => setWelcome(true)}>Welcome tour</button>
                <button role="menuitem" className="tree-row" onClick={toggleTheme}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
                <button role="menuitem" className="tree-row hidden lg:block" onClick={() => resetLayout()}>Reset layout</button>
                <button role="menuitem" className="tree-row" onClick={reset}>Reset example</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {(notice || storageError) && (
        <div role="status" className="flex items-center justify-between gap-3 px-4 py-2 text-sm" style={{ background: storageError ? "color-mix(in srgb, var(--warn) 14%, transparent)" : "var(--accent-soft)", borderBottom: "1px solid var(--line)" }}>
          <span>{notice ?? "This browser isn't saving your projects (private mode or storage is full). Export your project to keep it."}</span>
          {notice && <button className="muted underline" onClick={() => setNotice(undefined)}>Dismiss</button>}
        </div>
      )}
      {share && <ShareDialog name={blueprint.name} url={share.url} onClose={() => setShare(undefined)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {welcome && (
        <Welcome
          onClose={() => { markWelcomeSeen(); setWelcome(false); }}
          onDemo={() => setView("split")}
          onBlank={() => create(blankBlueprint())}
          onImportRealm={() => setImporting({})}
          onImportFile={() => setProjectsOpen("new")}
        />
      )}
      {projectsOpen && (
        <ProjectsDialog
          initialTab={projectsOpen}
          state={state}
          onClose={() => setProjectsOpen(false)}
          onOpen={open}
          onRename={rename}
          onDuplicate={duplicate}
          onDelete={remove}
          onCreate={(next) => { create(next); setView((v) => (v === "json" || v === "chat" || v === "explain" ? "split" : v)); }}
          onImportRealm={(path) => setImporting(path ? { path } : {})}
        />
      )}
      {importing && (
        <ImportDialog
          onClose={() => setImporting(undefined)}
          {...(importing.path ? { initialPath: importing.path } : {})}
          onImport={(next, text) => {
            create(next);
            setNotice(`${text}. It was added as a new project; your others are untouched.`);
            setView((v) => (v === "json" || v === "chat" || v === "explain" ? "split" : v));
            setTimeout(() => document.getElementById("live-preview")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
          }}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <nav aria-label="Views" className="rail hidden w-12 shrink-0 flex-col items-center gap-1 py-2 lg:flex">
          {VIEWS.filter((v) => !v.mobileOnly).map((v) => (
            <button key={v.id} className="rail-btn" aria-pressed={view === v.id} aria-label={v.label} title={v.label} onClick={() => setView(v.id)}>{v.icon()}</button>
          ))}
          <div className="mt-auto flex flex-col gap-1">
            <button className="rail-btn" aria-label="Projects" title="Projects" onClick={() => setProjectsOpen("mine")}><IconFolder /></button>
            <button className="rail-btn" aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title="Theme" onClick={toggleTheme}>{theme === "dark" ? <IconSun /> : <IconMoon />}</button>
            <button className="rail-btn" aria-label="Reset example" title="Reset example" onClick={reset}><IconReset /></button>
          </div>
        </nav>

        <aside className="tree hidden shrink-0 xl:block" style={{ width: layout.tree }} aria-label="Project">
          <Tree blueprint={blueprint} selectedId={focus?.id} onSelect={select} />
        </aside>
        <div className="hidden xl:contents"><Splitter label="structure panel" onDrag={(dx) => setSize("tree", layout.tree + dx)} onReset={() => resetLayout("tree")} /></div>

        <main className={`min-h-0 min-w-0 flex-1 p-3 ${view === "chat" ? "hidden lg:block" : ""}`}>{centre ?? <div className="hidden h-full lg:block">{graph}</div>}</main>

        <Splitter label="AI assistant" onDrag={(dx) => setSize("chat", layout.chat - dx)} onReset={() => resetLayout("chat")} />
        <section aria-label="AI assistant" className={`min-h-0 min-w-0 border-l p-3 lg:w-[var(--chat-w)] lg:shrink-0 ${view === "chat" ? "flex-1" : "hidden lg:block"}`} style={{ borderColor: "var(--line)", background: "var(--panel)", "--chat-w": `${layout.chat}px` } as CSSProperties}>
          <Chat key={blueprint.id} blueprint={blueprint} onApply={setBlueprint} onPreview={setPreview} demoSignal={demoSignal} />
        </section>
      </div>

      <footer className="statusbar flex h-7 shrink-0 items-center gap-4 px-3">
        <span className="flex items-center gap-1.5"><span className={`dot ${problems === 0 ? "dot-ok" : "dot-bad"}`} />{problems === 0 ? "Blueprint valid" : `${problems} problem${problems === 1 ? "" : "s"}`}</span>
        <span className="mono hidden truncate sm:inline">{blueprint.network.chainId}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <IconLink />
          {wallet.address ? <span className="mono">{wallet.address.slice(0, 8)}…{wallet.address.slice(-4)}</span> : wallet.installed ? "Wallet not connected" : "No wallet detected"}
        </span>
      </footer>

      <nav aria-label="Views" className="topbar flex shrink-0 justify-around border-b-0 border-t py-1 lg:hidden" style={{ borderTop: "1px solid var(--line)", borderBottom: 0 }}>
        {VIEWS.map((v) => (
          <button key={v.id} className="rail-btn !w-auto flex-col gap-0.5 px-3 !py-1 text-[0.65rem]" aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.icon()}{v.id === "split" ? "Both" : v.label}</button>
        ))}
      </nav>
    </div>
  );
}
