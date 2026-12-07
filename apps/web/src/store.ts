import { createCrowdfundBlueprint, parseBlueprint, serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { emptyHistory, record, redo as redoStep, undo as undoStep, type History } from "./history";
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

  // Undo steps live in memory per project (they reset when the page is reloaded).
  const stateRef = useRef(state);
  stateRef.current = state;
  const histories = useRef(new Map<string, History<Blueprint>>());
  const [, bump] = useState(0);
  const hist = (id: string) => histories.current.get(id) ?? emptyHistory<Blueprint>();
  const setHist = (id: string, h: History<Blueprint>) => {
    histories.current.set(id, h);
    bump((n) => n + 1);
  };
  const commit = (next: ProjectsState) => {
    stateRef.current = next;
    setState(next);
  };

  const actions = useMemo(
    () => ({
      setBlueprint: (next: Blueprint) => {
        const cur = stateRef.current;
        const before = activeProject(cur).blueprint;
        if (next === before) return;
        setHist(cur.activeId, record(hist(cur.activeId), before, Date.now()));
        commit(updateActive(cur, next));
      },
      create: (next: Blueprint) => setState((s) => addProject(s, next)),
      open: (id: string) => setState((s) => openProject(s, id)),
      rename: (id: string, name: string) => setState((s) => renameProject(s, id, name)),
      duplicate: (id: string) => setState((s) => duplicateProject(s, id)),
      remove: (id: string) => setState((s) => deleteProject(s, id, fresh)),
      undo: () => {
        const cur = stateRef.current;
        const step = undoStep(hist(cur.activeId), activeProject(cur).blueprint);
        if (!step) return;
        setHist(cur.activeId, step.history);
        commit(updateActive(cur, step.value));
      },
      redo: () => {
        const cur = stateRef.current;
        const step = redoStep(hist(cur.activeId), activeProject(cur).blueprint);
        if (!step) return;
        setHist(cur.activeId, step.history);
        commit(updateActive(cur, step.value));
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const reset = useCallback(() => actions.setBlueprint(fresh()), [actions]);
  const h = hist(state.activeId);
  return { state, blueprint, storageError, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0, ...actions };
}
