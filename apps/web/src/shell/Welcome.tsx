import { Logo } from "./icons";

interface Props {
  onDemo(): void;
  onBlank(): void;
  onImportRealm(): void;
  onImportFile(): void;
  onClose(): void;
}

const STEPS = [
  { n: "1", title: "Describe it", text: "Tell the assistant what the app should do. It proposes changes; nothing happens until you approve." },
  { n: "2", title: "See and shape it", text: "The graph, the code and the live app are three views of one blueprint. Edit any of them and the others follow." },
  { n: "3", title: "Use it on chain", text: "Open the finished app, connect your wallet and call a real realm on the Onyx testnet." },
];

/** Shown once, to anyone who opens the studio for the first time. */
export function Welcome({ onDemo, onBlank, onImportRealm, onImportFile, onClose }: Props) {
  const start = (go: () => void) => () => {
    go();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4" style={{ background: "rgb(0 0 0 / 0.6)" }}>
      <div role="dialog" aria-modal="true" aria-label="Welcome to PilotStudio" className="card w-full max-w-3xl space-y-6 shadow-2xl !p-6 sm:!p-8">
        <div className="space-y-3">
          <div className="flex items-center gap-2"><Logo size={28} /><span className="text-lg font-semibold tracking-tight">PilotStudio</span></div>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">Build Gno apps by talking to them.</h1>
          <p className="muted max-w-xl">An AI-assisted workspace where chat, a visual graph and a code editor all change the same app, with a live preview wired to a real realm on the Gno.land Onyx testnet.</p>
        </div>

        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-lg border p-3" style={{ borderColor: "var(--line)", background: "var(--panel-2)" }}>
              <span className="mono text-xs" style={{ color: "var(--accent)" }}>{s.n}</span>
              <p className="mt-1 font-medium">{s.title}</p>
              <p className="muted mt-1 text-xs leading-relaxed">{s.text}</p>
            </li>
          ))}
        </ol>

        <div className="space-y-2">
          <p className="tree-title">Start here</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="btn-accent rounded-lg p-3 text-left" onClick={start(onDemo)}>
              <span className="block font-semibold">Explore the crowdfunding demo</span>
              <span className="block text-xs opacity-80">A working app on a live realm. The fastest way to see it.</span>
            </button>
            <button className="btn-quiet rounded-lg !p-3 text-left" onClick={start(onBlank)}>
              <span className="block font-semibold">Start from a blank app</span>
              <span className="muted block text-xs">One page. Ask the assistant to build the rest.</span>
            </button>
            <button className="btn-quiet rounded-lg !p-3 text-left" onClick={start(onImportRealm)}>
              <span className="block font-semibold">Import a deployed realm</span>
              <span className="muted block text-xs">Paste a realm path and get an app for its functions.</span>
            </button>
            <button className="btn-quiet rounded-lg !p-3 text-left" onClick={start(onImportFile)}>
              <span className="block font-semibold">Open a project file</span>
              <span className="muted block text-xs">Import a .pilotstudio.json someone shared with you.</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="muted">Testnet only. Never send real funds. Not affiliated with Gno.land.</span>
          <button className="underline" onClick={onClose}>Skip</button>
        </div>
      </div>
    </div>
  );
}

const KEY = "pilotstudio.welcomed";
export const hasSeenWelcome = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
export const markWelcomeSeen = (): void => {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* private mode: it will show again next visit, which is fine */
  }
};
