import { compileBlueprint } from "@pilotstudio/runtime";
import { randomId, sortedNodes, validateBlueprint, type Blueprint, type BlueprintDiff } from "@pilotstudio/blueprint";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Canvas } from "./canvas/Canvas";
import { Chat, ChatDock } from "./chat/Chat";
import { useChat } from "./chat/useChat";
import { RealmTab } from "./realm/RealmTab";
import { LookPopover } from "./canvas/LookPopover";
import { ProblemsDrawer } from "./problems/ProblemsDrawer";
import { RETRY_EVENT, useProblems, type Problem } from "./problems/store";
import { useMediaQuery } from "./shell/useMediaQuery";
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
import { Welcome, hasSeenWelcome, markWelcomeSeen } from "./shell/Welcome";
import { blankBlueprint } from "./templates";
import { typeLabel } from "./canvas/describe";
import { IconApp, IconChat, IconCode, IconInfo, IconGraph, IconLink, IconMore, Logo } from "./shell/icons";
import { ProjectsDialog } from "./projects/ProjectsDialog";
import { RegistryDialog } from "./registry/RegistryDialog";
import { useGalleryStatus } from "./registry/useGalleryStatus";
import { rememberParent, type Parent } from "./registry/registry";
import { useProjects } from "./store";
import { useTheme } from "./theme";
import { useWallet } from "./wallet";
import { playerUrl } from "./player/share";

type View = "graph" | "app" | "json" | "explain" | "chat" | "realm";
const VIEWS: { id: View; label: string; icon: () => ReactNode; mobileOnly?: boolean }[] = [
  { id: "chat", label: "AI chat", icon: IconChat, mobileOnly: true },
  { id: "graph", label: "Graph", icon: IconGraph },
  { id: "app", label: "App", icon: IconApp, mobileOnly: true },
  { id: "json", label: "Code", icon: IconCode },
  { id: "explain", label: "Explain", icon: IconInfo },
  { id: "realm", label: "Realm", icon: IconCode },
];
/** The centre of the desktop layout. The graph is "Studio"; chat and app have their own panels. */
const CENTRE: { id: "graph" | "json" | "explain" | "realm"; label: string }[] = [
  { id: "graph", label: "Studio" },
  { id: "json", label: "Code" },
  { id: "explain", label: "Explain" },
  { id: "realm", label: "Realm" },
];

export function App() {
  const { state, blueprint, setBlueprint, create, open, rename, duplicate, remove, reset, storageError, undo, redo, canUndo, canRedo } = useProjects();
  const wallet = useWallet();
  const [theme, toggleTheme] = useTheme();
  const { layout, set: setSize, reset: resetLayout } = useLayout();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [view, setView] = useState<View>("graph");
  const [preview, setPreview] = useState<{ blueprint: Blueprint; diff: BlueprintDiff } | undefined>();
  const [importing, setImporting] = useState<{ path?: string } | undefined>();
  const [projectsOpen, setProjectsOpen] = useState<false | "mine" | "new">(false);
  const [welcome, setWelcome] = useState(() => !hasSeenWelcome());
  const [notice, setNotice] = useState<string>();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [share, setShare] = useState<{ url: string | undefined } | undefined>();
  const [copied, setCopied] = useState(false);
  const [focus, setFocus] = useState<{ id: string; seq: number }>();
  const [drawer, setDrawer] = useState(false);
  const [look, setLook] = useState(false);
  const galleryStatus = useGalleryStatus();
  const galleryDown = galleryStatus === "unavailable";
  const galleryNote = "The gallery realm cannot be found on this network right now.";
  // The app gallery. A link such as /?app=3 (from the realm's own page) opens it on that app.
  const [registry, setRegistry] = useState<{ tab: "browse" | "publish" | "mine"; focusId?: number } | undefined>(() => {
    try {
      const id = Number(new URLSearchParams(window.location.search).get("app"));
      return Number.isInteger(id) && id > 0 ? { tab: "browse", focusId: id } : undefined;
    } catch {
      return undefined;
    }
  });
  const [fixRequest, setFixRequest] = useState<{ problem: Problem; seq: number }>();
  const compiled = useMemo(() => compileBlueprint(blueprint), [blueprint]);
  const blueprintErrors = useMemo(() => validateBlueprint(blueprint).errors, [blueprint]);
  const stored = useProblems();
  const chat = useChat({ blueprint, onApply: setBlueprint, onPreview: setPreview, fixRequest });

  // Everything that went wrong: failures recorded while using the app, then the blueprint's own problems.
  const problems = useMemo<Problem[]>(
    () => [
      ...stored,
      ...blueprintErrors.map((e, i): Problem => ({
        id: -(i + 1),
        at: 0,
        source: "Blueprint",
        subject: (e.nodeId ? blueprint.nodes[e.nodeId]?.name : undefined) ?? "App",
        detail: e.message,
        title: "The app has a problem",
        meaning: e.message,
        fixable: true,
      })),
    ],
    [stored, blueprintErrors, blueprint],
  );

  useEffect(() => {
    // Keep the address tidy once the link has been used.
    if (new URLSearchParams(window.location.search).has("app")) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const openCopy = (bp: Blueprint, parent: Parent) => {
    const copy: Blueprint = { ...bp, id: randomId("bp") };
    create(copy);
    rememberParent(copy.id, parent);
    setRegistry(undefined);
    setNotice(`Opened "${bp.name}" as your own copy. It stays in this browser until you publish your changes.`);
  };

  const showChat = () => (desktop ? setSize("chatOpen", true) : setView("chat"));
  const showApp = () => (desktop ? setSize("appOpen", true) : setView("app"));
  const fix = (problem: Problem) => {
    setDrawer(false);
    showChat();
    setFixRequest((prev) => ({ problem, seq: (prev?.seq ?? 0) + 1 }));
  };
  const retry = () => {
    setDrawer(false);
    showApp();
    window.dispatchEvent(new Event(RETRY_EVENT));
  };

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
    setView("graph");
    setFocus({ id, seq: (focus?.seq ?? 0) + 1 });
  };
  // The desktop centre only knows Studio, Code and Explain; phone-only views map to Studio.
  const centreView: "graph" | "json" | "explain" | "realm" = view === "json" || view === "explain" || view === "realm" ? view : "graph";

  const commands: Command[] = [
    ...(desktop ? CENTRE.map((v): Command => ({ id: `view-${v.id}`, title: v.id === "graph" ? "Studio (graph)" : v.label, group: "Go to", run: () => setView(v.id) })) : VIEWS.map((v): Command => ({ id: `view-${v.id}`, title: v.label, group: "Go to", run: () => setView(v.id) }))),
    { id: "act-chat", title: layout.chatOpen ? "Hide the AI chat" : "Show the AI chat", group: "Action", keywords: "assistant collapse panel", run: () => setSize("chatOpen", !layout.chatOpen) },
    { id: "act-liveapp", title: layout.appOpen ? "Hide the live app" : "Show the live app", group: "Action", keywords: "preview collapse panel", run: () => setSize("appOpen", !layout.appOpen) },
    { id: "act-look", title: "Change the app's colour, logo and tagline", group: "Action", keywords: "look brand palette theme accent", run: () => setLook(true) },
    { id: "act-problems", title: "Show problems", group: "Action", keywords: "errors log fix", run: () => setDrawer(true) },
    { id: "act-undo", title: "Undo", group: "Action", hint: "Ctrl+Z", run: undo },
    { id: "act-redo", title: "Redo", group: "Action", hint: "Ctrl+Shift+Z", run: redo },
    { id: "act-open", title: "Open the finished app", group: "Action", keywords: "player launch", run: openApp },
    { id: "act-share", title: "Share and embed…", group: "Action", keywords: "iframe snippet link publish", run: openShare },
    { id: "act-copy", title: "Copy app link", group: "Action", keywords: "share url", run: copyLink },
    { id: "act-gallery", title: `Browse the app gallery…${galleryDown ? " (not responding)" : ""}`, group: "Action", keywords: "registry store fork published apps community", run: () => setRegistry({ tab: "browse" }) },
    { id: "act-publish", title: `Publish this app to the gallery…${galleryDown ? " (not responding)" : ""}`, group: "Action", keywords: "registry store share on chain fork", run: () => setRegistry({ tab: "publish" }) },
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
  const appBody = compiled.ok ? (
    <PreviewBoundary resetKey={blueprint}><Preview app={compiled.app} wallet={wallet} /></PreviewBoundary>
  ) : (
    <div className="card">
      <h3 className="font-semibold">This blueprint can't be previewed yet</h3>
      <ul className="mt-2 list-disc pl-6 text-sm">{compiled.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
    </div>
  );
  const appFrame = (
    <div className="frame mx-auto flex max-h-full w-full max-w-[34rem] flex-col" id="live-preview">
      <div className="frame-bar">
        <span className="dot dot-ok" />
        <span className="mono min-w-0 flex-1 truncate">{blueprint.name}</span>
        <span className="chip mono">{blueprint.network.chainId}</span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">{appBody}</div>
    </div>
  );
  const explanation = useMemo(() => (compiled.ok ? explainApp(compiled.app) : undefined), [compiled]);
  const explainPane = explanation ? <ExplainView explanation={explanation} /> : <div className="card">Fix the blueprint problems first, then this page can explain the app.</div>;
  const realmPane = <RealmTab onImport={(path) => setImporting({ path })} app={compiled.ok ? compiled.app : undefined} />;
  const codePane = <JsonEditor key={blueprint.id} blueprint={blueprint} onApply={setBlueprint} />;

  const walletLabel = wallet.address ? `${wallet.address.slice(0, 7)}…${wallet.address.slice(-4)}` : undefined;

  return (
    <div className="flex h-dvh flex-col">
      <header className="topbar flex h-12 shrink-0 items-center gap-3 px-3">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="hidden font-semibold tracking-tight sm:inline">PilotStudio</span>
        </div>
        <span className="muted hidden text-xs sm:inline">/</span>
        <button className="btn-quiet !border-transparent !py-1 min-w-0 max-w-[14rem] truncate" title="Projects" onClick={() => setProjectsOpen("mine")}>{blueprint.name} ▾</button>
        <span className="hidden md:contents"><span className="chip mono"><span className="dot dot-ok" />{blueprint.network.chainId}</span></span>
        {desktop && (
          <div className="seg ml-3" role="group" aria-label="Workspace">
            {CENTRE.map((v) => (
              <button key={v.id} aria-pressed={centreView === v.id} onClick={() => setView(v.id)}>{v.label}</button>
            ))}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button className="btn-quiet hidden sm:!inline-flex" aria-expanded={look} onClick={() => setLook((v) => !v)} title="Colour, logo and tagline of the finished app">🎨 Look</button>
          <button className="btn-quiet !flex !items-center !gap-1.5" aria-label={`Problems, ${problems.length}`} aria-expanded={drawer} onClick={() => setDrawer((d) => !d)}>
            Problems {problems.length > 0 && <span className="count-badge">{problems.length}</span>}
          </button>
          <div className="flex items-center" role="group" aria-label="History">
            <button className="btn-quiet !border-transparent !px-2" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>↶</button>
            <button className="btn-quiet !border-transparent !px-2" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>↷</button>
          </div>
          <button className="btn-quiet hidden md:inline-flex" onClick={() => setPalette(true)} aria-label="Open command palette" title="Command palette (Ctrl+K)">Search <span className="chip mono ml-1">Ctrl K</span></button>
          <button
            className="btn-quiet hidden lg:inline-flex"
            onClick={() => setRegistry({ tab: "browse" })}
            title={galleryDown ? galleryNote : "Apps published on the Gno chain"}
            style={galleryDown ? { opacity: 0.6 } : undefined}
          >
            Gallery{galleryDown && <span className="chip ml-1.5">not responding</span>}
          </button>
          <button className="btn-quiet hidden lg:inline-flex" onClick={openShare}>{copied ? "Link copied" : "Share"}</button>
          {walletLabel ? (
            <span className="chip mono hidden sm:inline-flex" title="Connected wallet"><span className="dot dot-ok" />{walletLabel}</span>
          ) : (
            <button className="btn hidden sm:inline-flex" disabled={wallet.connecting} onClick={() => void wallet.connect()}>{wallet.connecting ? "Connecting…" : "Connect Adena"}</button>
          )}
          <div className="relative">
            <button className="rail-btn" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><IconMore /></button>
            {menu && (
              <div role="menu" className="card absolute right-0 top-10 z-40 w-52 space-y-0.5 !p-1.5 shadow-xl" onClick={() => setMenu(false)}>
                <button role="menuitem" className="tree-row md:hidden" onClick={() => setPalette(true)}>Search…</button>
                <button role="menuitem" className="tree-row sm:hidden" onClick={() => setLook(true)}>🎨 Look of the app</button>
                <button role="menuitem" className="tree-row" onClick={() => setProjectsOpen("mine")}>Projects…</button>
                <button role="menuitem" className="tree-row" disabled={!compiled.ok} onClick={openApp}>Open app</button>
                <button role="menuitem" className="tree-row" onClick={() => setImporting({})}>Import realm</button>
                <button role="menuitem" className="tree-row" title={galleryDown ? galleryNote : undefined} onClick={() => setRegistry({ tab: "browse" })}>App gallery…{galleryDown ? " (not responding)" : ""}</button>
                <button role="menuitem" className="tree-row lg:hidden" onClick={openShare}>Share and embed…</button>
                <button role="menuitem" className="tree-row sm:hidden" onClick={() => void wallet.connect()}>{walletLabel ?? "Connect Adena"}</button>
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
      {look && <LookPopover blueprint={blueprint} onChange={setBlueprint} onClose={() => setLook(false)} />}
      {share && <ShareDialog name={blueprint.name} blueprint={blueprint} url={share.url} owner={wallet.address} onConnect={() => void wallet.connect()} connecting={wallet.connecting} onPublish={() => { setShare(undefined); setRegistry({ tab: "publish" }); }} onClose={() => setShare(undefined)} />}
      {registry && <RegistryDialog blueprint={blueprint} wallet={wallet} tab={registry.tab} {...(registry.focusId !== undefined ? { focusId: registry.focusId } : {})} onOpenCopy={openCopy} onClose={() => setRegistry(undefined)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {welcome && (
        <Welcome
          onClose={() => { markWelcomeSeen(); setWelcome(false); }}
          onDemo={() => setView("graph")}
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
          onCreate={(next) => { create(next); setView((v) => (v === "json" || v === "chat" || v === "explain" || v === "realm" ? "graph" : v)); }}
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
            setView((v) => (v === "json" || v === "chat" || v === "explain" || v === "realm" ? "graph" : v));
            if (desktop) setSize("appOpen", true);
            setTimeout(() => document.getElementById("live-preview")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
          }}
        />
      )}

      <div className="relative flex min-h-0 flex-1">
        {desktop ? (
          <>
            {layout.chatOpen ? (
              <>
                <section aria-label="AI assistant" className="side border-r" style={{ width: layout.chat, borderColor: "var(--line)" }}>
                  <div className="panel-head">
                    <IconChat />
                    <span className="min-w-0 flex-1 truncate">{chat.fix ? chat.fix.title : "AI assistant"}</span>
                    <button className="rail-btn !h-7 !w-7" aria-label="Collapse AI assistant" title="Collapse" onClick={() => setSize("chatOpen", false)}>‹</button>
                  </div>
                  <div className="min-h-0 flex-1"><Chat chat={chat} /></div>
                </section>
                <Splitter label="AI assistant" onDrag={(dx) => setSize("chat", layout.chat + dx)} onReset={() => resetLayout("chat")} />
              </>
            ) : (
              <button className="strip border-r" style={{ borderColor: "var(--line)" }} aria-label="Expand AI assistant" title="Expand AI assistant" onClick={() => setSize("chatOpen", true)}>
                <IconChat />
                <span className="strip-label">AI assistant{chat.waiting ? " · 1 proposal" : ""}</span>
              </button>
            )}

            <main className="relative min-h-0 min-w-0 flex-1 p-3">
              {centreView === "graph" ? graph : centreView === "json" ? codePane : centreView === "realm" ? realmPane : <div className="h-full overflow-y-auto">{explainPane}</div>}
              {!layout.chatOpen && centreView === "graph" && <ChatDock chat={chat} onOpenChat={() => setSize("chatOpen", true)} />}
            </main>

            {layout.appOpen ? (
              <>
                <Splitter label="live app" onDrag={(dx) => setSize("app", layout.app - dx)} onReset={() => resetLayout("app")} />
                <section aria-label="Live app" className="side border-l" style={{ width: layout.app, borderColor: "var(--line)" }} id="live-preview">
                  <div className="panel-head">
                    <IconApp />
                    <span className="min-w-0 flex-1 truncate">Live app</span>
                    <span className="chip mono">{blueprint.network.chainId}</span>
                    <button className="rail-btn !h-7 !w-7" aria-label="Collapse live app" title="Collapse" onClick={() => setSize("appOpen", false)}>›</button>
                  </div>
                  <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">{appBody}</div>
                </section>
              </>
            ) : (
              <button className="strip border-l" style={{ borderColor: "var(--line)" }} aria-label="Expand live app" title="Expand live app" onClick={() => setSize("appOpen", true)}>
                <IconApp />
                <span className="strip-label">Live app</span>
              </button>
            )}
          </>
        ) : (
          <main className="min-h-0 min-w-0 flex-1 p-3">
            {view === "chat" ? (
              <section aria-label="AI assistant" className="side card h-full !p-0"><Chat chat={chat} /></section>
            ) : view === "explain" ? (
              <div className="h-full overflow-y-auto">{explainPane}</div>
            ) : view === "realm" ? (
              realmPane
            ) : view === "json" ? (
              codePane
            ) : view === "app" ? (
              <div className="h-full overflow-y-auto">{appFrame}</div>
            ) : (
              graph
            )}
          </main>
        )}
        {drawer && <ProblemsDrawer problems={problems} onClose={() => setDrawer(false)} onFix={fix} onRetry={retry} />}
      </div>

      <footer className="statusbar hidden h-7 shrink-0 items-center gap-4 px-3 lg:flex">
        <span className="flex items-center gap-1.5"><span className={`dot ${blueprintErrors.length === 0 ? "dot-ok" : "dot-bad"}`} />{blueprintErrors.length === 0 ? "Blueprint valid" : `${blueprintErrors.length} problem${blueprintErrors.length === 1 ? "" : "s"}`}</span>
        <span className="mono hidden truncate sm:inline">{blueprint.network.chainId}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <IconLink />
          {wallet.address ? <span className="mono">{wallet.address.slice(0, 8)}…{wallet.address.slice(-4)}</span> : wallet.installed ? "Wallet not connected" : "No wallet detected"}
        </span>
      </footer>

      {!desktop && (
        <nav aria-label="Views" className="topbar bottom-nav flex shrink-0 justify-around border-b-0 border-t py-1" style={{ borderTop: "1px solid var(--line)", borderBottom: 0 }}>
          {VIEWS.map((v) => (
            <button key={v.id} className="rail-btn !w-auto flex-col gap-0.5 px-3 !py-1 text-[0.65rem]" aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.icon()}{v.label}</button>
          ))}
        </nav>
      )}
    </div>
  );
}
