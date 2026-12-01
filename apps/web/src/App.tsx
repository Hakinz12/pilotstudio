import { compileBlueprint } from "@pilotstudio/runtime";
import { useMemo } from "react";
import { Preview } from "./preview/Preview";
import { useBlueprint } from "./store";
import { useWallet } from "./wallet";

export function App() {
  const { blueprint, reset } = useBlueprint();
  const wallet = useWallet();
  const compiled = useMemo(() => compileBlueprint(blueprint), [blueprint]);

  return (
    <div className="min-h-screen">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)" }}>
        <div>
          <h1 className="font-bold">PilotStudio</h1>
          <p className="muted text-xs">{blueprint.name} · {blueprint.network.chainId}</p>
        </div>
        <button className="btn-quiet" onClick={reset}>Reset example</button>
      </div>
      <div className="p-4">
        {compiled.ok ? (
          <Preview app={compiled.app} wallet={wallet} />
        ) : (
          <div className="card mx-auto max-w-2xl">
            <h2 className="font-semibold">This blueprint can't be previewed yet</h2>
            <ul className="mt-2 list-disc pl-6 text-sm">{compiled.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
