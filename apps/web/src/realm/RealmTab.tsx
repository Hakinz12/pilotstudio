import { useEffect, useState } from "react";
import { generateGnoUi, type RuntimeApp } from "@pilotstudio/runtime";
import { EXAMPLES, deployScript, isG1, realmPathFor, scriptName, type Draft } from "./bundle";

interface Finding {
  severity: "error" | "warning";
  message: string;
}
type Reply =
  | { ok: true; text: string; draft?: Draft; findings: Finding[]; history: unknown[] }
  | { ok: false; error: { message: string } };

interface Saved {
  draft?: Draft;
  findings: Finding[];
  history: unknown[];
  say?: string;
  address: string;
  key: string;
}
const KEY = "pilotstudio.realmdraft.v1";
const load = (): Saved => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (raw && typeof raw === "object") return { findings: [], history: [], address: "", key: "", ...raw };
  } catch {
    /* private mode or damaged value: start empty */
  }
  return { findings: [], history: [], address: "", key: "" };
};

const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/x-shellscript" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

interface Props {
  onImport(path: string): void;
  /** The app being built, when it compiles: the source of the front page that can be put on chain. */
  app?: RuntimeApp | undefined;
}

/** Describe a realm, get a drafted realm with tests and checks, and a script that tests and deploys it. */
export function RealmTab({ onImport, app }: Props) {
  const [saved, setSaved] = useState<Saved>(load);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [file, setFile] = useState<"code" | "test">("code");
  const [copied, setCopied] = useState<string>();
  const { draft, findings } = saved;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* the draft just won't survive a reload */
    }
  }, [saved]);

  const ask = async () => {
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/realm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, history: saved.history, ...(draft ? { previous: draft } : {}) }),
      });
      const data = (await response.json().catch(() => undefined)) as Reply | undefined;
      if (!data) throw new Error("The assistant sent an unreadable reply.");
      if (!data.ok) {
        setError(data.error.message);
        return;
      }
      setSaved((s) => ({ ...s, history: data.history, say: data.text, ...(data.draft ? { draft: data.draft, findings: data.findings } : {}) }));
      setMessage("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the assistant.");
    } finally {
      setBusy(false);
    }
  };

  /** The app's pages as a realm of their own: no AI involved, so it is the same every time. */
  const makeFrontPage = (live: boolean) => {
    if (!app) return;
    const ui = generateGnoUi(app, { live });
    const say = ui.notes.length > 0 ? `About this page:\n${ui.notes.map((n) => `• ${n}`).join("\n")}` : undefined;
    setSaved((s) => ({
      ...s,
      history: [],
      findings: [],
      draft: { name: ui.name, summary: `The front page of ${app.title}: its design, content and menu, served by the realm itself at its own address on gno.land. No hosting needed.${ui.imports.length > 0 ? " It reads live data from your app's realm each time the page is opened." : ""}`, code: ui.code, test: ui.test, ...(ui.imports.length > 0 ? { imports: ui.imports } : {}) },
      ...(say ? { say } : {}),
    }));
    setFile("code");
    setError(undefined);
  };

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(undefined), 1500);
    } catch {
      window.prompt("Copy this:", text);
    }
  };

  const addressOk = isG1(saved.address.trim());
  const keyOk = /^[A-Za-z0-9_.-]{1,40}$/.test(saved.key.trim());
  const command = draft ? `bash ~/Downloads/${scriptName(draft.name)} ${addressOk ? saved.address.trim() : "<your g1 address>"} ${keyOk ? saved.key.trim() : "<your key name>"}` : "";
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");

  return (
    <div className="grid h-full min-h-0 gap-3 overflow-y-auto lg:grid-cols-[minmax(18rem,26rem)_1fr]" aria-label="Realm writer">
      <section className="card space-y-3 self-start">
        <h2 className="font-semibold">Write a realm with AI</h2>
        <p className="muted text-sm">Describe what the realm should do. You get the code, tests and safety checks, and a script that tests it and deploys it. Nothing is deployed from the browser.</p>
        <textarea className="input" rows={5} maxLength={2000} value={message} aria-label="Describe the realm" placeholder={draft ? "Ask for a change, e.g. only the owner can close it" : "What should the realm do, and who can do what?"} onChange={(e) => setMessage(e.target.value)} disabled={busy} />
        {!draft && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((x) => (
              <button key={x} className="btn-quiet text-left" onClick={() => setMessage(x)} disabled={busy}>{x}</button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => void ask()} disabled={busy || message.trim() === ""}>{busy ? "Writing…" : draft ? "Update the realm" : "Write the realm"}</button>
          {draft && (
            <button className="muted text-xs underline" onClick={() => { setSaved({ findings: [], history: [], address: saved.address, key: saved.key }); setMessage(""); }}>Start over</button>
          )}
        </div>
        {busy && <p className="muted text-sm">This can take up to a minute.</p>}
        {error && <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
        {saved.say && <p className="whitespace-pre-wrap text-sm">{saved.say}</p>}
        <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-sm font-semibold">Put this app's front page on chain</h3>
          <p className="muted text-sm">Turns the pages, design and menu of the app you are building into a small realm that serves them itself, so the app has a home on gno.land with no website to host. Live data and transactions open the app's own realm.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => makeFrontPage(true)} disabled={!app}>{app ? "Generate with live data" : "Fix the app's problems first"}</button>
            {app && <button className="btn-quiet" onClick={() => makeFrontPage(false)}>Generate the front page of {app.title} without live data</button>}
          </div>
          <p className="muted text-xs"><strong>With live data</strong> the page imports your app's realm and shows its own page (lists, details) inside your design each time it is opened. The realm must already be deployed. <strong>Without</strong> it is self-contained, tested here by <code>gno test</code>, and links to the realm instead.</p>
        </div>
        <p className="muted text-xs">AI-written code is not audited. Use it on the testnet, read it before you deploy, and don't put real funds in it.</p>
      </section>

      {draft && (
        <section className="min-w-0 space-y-3">
          <div className="card space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{draft.name}</h3>
              <span className="chip mono">{draft.code.split("\n").length} lines</span>
              <span className="chip">{errors.length === 0 ? "Checks passed" : `${errors.length} to fix`}</span>
            </div>
            <p className="text-sm">{draft.summary}</p>
            {findings.length > 0 && (
              <ul className="space-y-1 text-sm" aria-label="Checks">
                {[...errors, ...warnings].map((f, i) => (
                  <li key={i} style={{ color: f.severity === "error" ? "var(--danger)" : "var(--warn)" }}>{f.severity === "error" ? "Fix: " : "Review: "}{f.message}</li>
                ))}
              </ul>
            )}
            <p className="muted text-xs">These checks catch common mistakes. They don't compile Gno: the deploy script runs <code>gno test</code> first and stops if anything fails.</p>
          </div>

          <div className="card space-y-2 !p-0">
            <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: "var(--line)" }}>
              <div className="seg" role="group" aria-label="File">
                <button aria-pressed={file === "code"} onClick={() => setFile("code")}>{draft.name}.gno</button>
                <button aria-pressed={file === "test"} onClick={() => setFile("test")}>{draft.name}_test.gno</button>
              </div>
              <button className="btn-quiet ml-auto !py-0.5 text-xs" onClick={() => void copy("file", file === "code" ? draft.code : draft.test)}>{copied === "file" ? "Copied" : "Copy"}</button>
            </div>
            <pre className="scroll-thin mono max-h-[26rem] overflow-auto px-3 pb-3 text-xs" tabIndex={0} aria-label={file === "code" ? "Realm code" : "Test code"}>{file === "code" ? draft.code : draft.test}</pre>
          </div>

          <div className="card space-y-3">
            <h3 className="font-semibold">Deploy it</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="muted text-xs">Your Onyx address</span>
                <input className="input mono" placeholder="g1…" value={saved.address} onChange={(e) => setSaved((s) => ({ ...s, address: e.target.value }))} spellCheck={false} />
              </label>
              <label className="space-y-1">
                <span className="muted text-xs">Your gnokey key name</span>
                <input className="input" placeholder="mykey" value={saved.key} onChange={(e) => setSaved((s) => ({ ...s, key: e.target.value }))} spellCheck={false} />
              </label>
            </div>
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>
                <button className="btn" disabled={errors.length > 0} onClick={() => download(scriptName(draft.name), deployScript(draft))}>Download {scriptName(draft.name)}</button>
                {errors.length > 0 && <span className="muted ml-2 text-xs">Fix the checks above first.</span>}
              </li>
              <li>
                In the Ubuntu terminal, run (add <code>DRY=1</code> in front to test without deploying):
                <div className="mt-1 flex items-start gap-2">
                  <code className="mono block min-w-0 flex-1 break-all rounded-md px-2 py-1.5 text-xs" style={{ background: "var(--panel-2)" }}>{command}</code>
                  <button className="btn-quiet !py-0.5 text-xs" onClick={() => void copy("cmd", command)}>{copied === "cmd" ? "Copied" : "Copy"}</button>
                </div>
              </li>
              <li>
                When it says Deployed, build an app for it:{" "}
                <button className="btn-quiet" disabled={!addressOk} onClick={() => onImport(realmPathFor(saved.address.trim(), draft.name))}>Import {addressOk ? realmPathFor(saved.address.trim(), draft.name) : "the realm"}</button>
              </li>
            </ol>
          </div>
        </section>
      )}
    </div>
  );
}
