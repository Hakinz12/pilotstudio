import { createCrowdfundBlueprint, parseBlueprint, serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_REALM_PATH } from "./config";
import { ACTIVE_KEY, STORE_KEY, activeProject, addProject, deleteProject, duplicateProject, loadState, openProject, renameProject, saveState, startState, updateActive, type ProjectsState } from "./projects";

const fresh = (): Blueprint => createCrowdfundBlueprint({ realmPath: DEFAULT_REALM_PATH, name: "Crowdfund" });

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function load(): ProjectsState {
  const saved = loadState(read(STORE_KEY));
  if (saved) return saved;
  // Before projects existed, the studio kept one blueprint under another key. Keep that work.
  try {
    const old = read(ACTIVE_KEY);
    if (old) return startState(parseBlueprint(JSON.parse(old)));
  } catch {
    /* unreadable: start fresh */
  }
  return startState(fresh());
}

/** All projects, and the open one as "the" Blueprint that every view reads and replaces. */
export function useProjects() {
  const [state, setState] = useState<ProjectsState>(load);
  const [storageError, setStorageError] = useState(false);
  const blueprint = activeProject(state).blueprint;

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, saveState(state));
      localStorage.setItem(ACTIVE_KEY, serializeBlueprint(activeProject(state).blueprint));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [state]);

  const actions = useMemo(
    () => ({
      setBlueprint: (next: Blueprint) => setState((s) => updateActive(s, next)),
      create: (next: Blueprint) => setState((s) => addProject(s, next)),
      open: (id: string) => setState((s) => openProject(s, id)),
      rename: (id: string, name: string) => setState((s) => renameProject(s, id, name)),
      duplicate: (id: string) => setState((s) => duplicateProject(s, id)),
      remove: (id: string) => setState((s) => deleteProject(s, id, fresh)),
    }),
    [],
  );
  const reset = useCallback(() => setState((s) => updateActive(s, fresh())), []);
  return { state, blueprint, storageError, reset, ...actions };
}
