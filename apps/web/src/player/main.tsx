import { parseBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { compileBlueprint } from "@pilotstudio/runtime";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Preview } from "../preview/Preview";
import { PreviewBoundary } from "../preview/Boundary";
import { useWallet } from "../wallet";
import { decodeBlueprint } from "./share";
import "../index.css";

type Loaded = { blueprint: Blueprint } | { error: string } | undefined;

async function load(): Promise<Loaded> {
  const hash = location.hash.match(/^#bp=(.+)$/)?.[1];
  try {
    if (hash) return { blueprint: await decodeBlueprint(hash) };
    // Same browser as the studio: fall back to the blueprint being edited there.
    const saved = localStorage.getItem("pilotstudio.blueprint.v1");
    if (saved) return { blueprint: parseBlueprint(JSON.parse(saved)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "This app link could not be read." };
  }
  return { error: "No app was found. Open this page from PilotStudio with \"Open app\"." };
}

const EMBED = new URLSearchParams(location.search).get("embed") === "1";

function Player() {
  const [loaded, setLoaded] = useState<Loaded>();
  const wallet = useWallet();
  useEffect(() => {
    void load().then(setLoaded);
  }, []);
  const compiled = useMemo(() => (loaded && "blueprint" in loaded ? compileBlueprint(loaded.blueprint) : undefined), [loaded]);
  useEffect(() => {
    if (loaded && "blueprint" in loaded) document.title = loaded.blueprint.name;
  }, [loaded]);

  return (
    <main className={EMBED ? "mx-auto max-w-2xl p-2" : "mx-auto max-w-2xl p-4"}>
      {!loaded && <p className="muted">Loading…</p>}
      {loaded && "error" in loaded && (
        <div role="alert" className="card">
          <h1 className="font-semibold">This app can't be opened</h1>
          <p className="mt-1 text-sm">{loaded.error}</p>
        </div>
      )}
      {loaded && "blueprint" in loaded && compiled && (
        <>
          {!EMBED && <header className="mb-3">
            <h1 className="text-xl font-bold">{loaded.blueprint.name}</h1>
            <p className="muted text-xs">Live on {loaded.blueprint.network.chainId} · built with PilotStudio</p>
          </header>}
          {compiled.ok ? (
            <PreviewBoundary resetKey={loaded.blueprint}>
              <Preview app={compiled.app} wallet={wallet} />
            </PreviewBoundary>
          ) : (
            <div role="alert" className="card">
              <h2 className="font-semibold">This app has problems</h2>
              <ul className="mt-2 list-disc pl-6 text-sm">{compiled.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
            </div>
          )}
          {EMBED && (
            <p className="muted mt-3 text-center text-xs">
              Built with <a className="underline" href={location.origin} target="_blank" rel="noopener noreferrer">PilotStudio</a> · {loaded.blueprint.network.chainId}
            </p>
          )}
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Player />
  </StrictMode>,
);
