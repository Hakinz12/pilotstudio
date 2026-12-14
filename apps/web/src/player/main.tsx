import { parseBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { compileBlueprint } from "@pilotstudio/runtime";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Preview } from "../preview/Preview";
import { surfaceStyle, themed } from "../preview/look";
import { PreviewBoundary } from "../preview/Boundary";
import { useWallet } from "../wallet";
import { decodeBlueprint } from "./share";
import { SITE_GLOBAL } from "./exportSite";
import { gno } from "../chain";
import { APPSTORE_REALM_PATH } from "../config";
import { appIdFromLocation, explainRegistryError, fetchApp } from "../registry/registry";
import "../index.css";

type Loaded = { blueprint: Blueprint } | { error: string } | undefined;

/** A downloaded site carries its app inside index.html; that wins over anything in the address or storage. */
const embedded = (): unknown => (window as unknown as Record<string, unknown>)[SITE_GLOBAL];
const EXPORTED = embedded() !== undefined;

async function load(): Promise<Loaded> {
  if (EXPORTED) {
    try {
      return { blueprint: parseBlueprint(embedded()) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "This site's app data could not be read." };
    }
  }
  const hash = location.hash.match(/^#bp=(.+)$/)?.[1];
  // A short link such as /a/7 names an app stored in the on-chain gallery.
  const appId = hash ? undefined : appIdFromLocation(location.pathname, location.search);
  if (appId !== undefined) {
    try {
      const got = await fetchApp(gno(), APPSTORE_REALM_PATH, appId);
      return got.ok ? { blueprint: got.blueprint } : { error: got.message };
    } catch (e) {
      return { error: explainRegistryError(e instanceof Error ? e.message : "The app could not be read from the chain.") };
    }
  }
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

  // A themed app paints the whole page, not only its own box.
  const look = compiled?.ok ? compiled.app.look : undefined;
  useEffect(() => {
    if (!look || !themed(look)) return;
    const style = surfaceStyle(look) as Record<string, string>;
    const root = document.documentElement;
    const names: string[] = [];
    for (const [k, v] of Object.entries(style)) {
      if (k.startsWith("--")) { root.style.setProperty(k, v); names.push(k); }
    }
    root.style.colorScheme = style["colorScheme"] ?? "";
    document.body.style.background = "var(--bg)";
    return () => {
      for (const k of names) root.style.removeProperty(k);
      root.style.colorScheme = "";
      document.body.style.background = "";
    };
  }, [look]);
  const wide = look?.width === "wide";

  return (
    <main className={`mx-auto ${wide ? "max-w-6xl" : "max-w-2xl"} ${EMBED ? "p-2" : "p-4"}`}>
      {!loaded && <p className="muted">Loading…</p>}
      {loaded && "error" in loaded && (
        <div role="alert" className="card">
          <h1 className="font-semibold">This app can't be opened</h1>
          <p className="mt-1 text-sm">{loaded.error}</p>
        </div>
      )}
      {loaded && "blueprint" in loaded && compiled && (
        <>
          {!EMBED && !EXPORTED && <header className="mb-3">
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
