import { compileBlueprint } from "@pilotstudio/runtime";
import { useMemo } from "react";
import { JsonEditor } from "./editor/JsonEditor";
import { Preview } from "./preview/Preview";
import { useBlueprint } from "./store";
import { useWallet } from "./wallet";

export function App() {
  const { blueprint, setBlueprint, reset } = useBlueprint();
  const wallet = useWallet();
  const compiled = useMemo(() => compileBlueprint(blueprint), [blueprint]);

  return (
    <div className="flex h-screen flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)" }}>
        <div>
          <h1 className="font-bold">PilotStudio</h1>
          <p className="muted text-xs">{blueprint.name} · {blueprint.network.chainId}</p>
        </div>
        <button className="btn-quiet" onClick={reset}>Reset example</button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2 lg:overflow-hidden">
        <section aria-label="Blueprint editor" className="flex min-h-[32rem] min-w-0 flex-col lg:min-h-0">
          <h2 className="mb-2 text-sm font-semibold">Blueprint (JSON)</h2>
          <div className="min-h-0 flex-1">
            <JsonEditor blueprint={blueprint} onApply={setBlueprint} />
          </div>
        </section>

        <section aria-label="Live preview" className="min-w-0 lg:overflow-y-auto">
          <h2 className="mb-2 text-sm font-semibold">Live preview</h2>
          {compiled.ok ? (
            <Preview app={compiled.app} wallet={wallet} />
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
