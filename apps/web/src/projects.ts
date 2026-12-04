import { parseBlueprint, randomId, serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";

/** Several apps kept side by side in the browser. A project is just a blueprint; its name is the blueprint's name. */
export interface ProjectRecord {
  blueprint: Blueprint;
  updatedAt: number;
}
export interface ProjectsState {
  projects: ProjectRecord[];
  activeId: string;
}

export const MAX_PROJECTS = 50;
export const STORE_KEY = "pilotstudio.projects.v1";
/** The player page (the finished app) reads the active blueprint from here. */
export const ACTIVE_KEY = "pilotstudio.blueprint.v1";

export const projectId = (p: ProjectRecord): string => p.blueprint.id;

export function startState(first: Blueprint, now = Date.now()): ProjectsState {
  return { projects: [{ blueprint: first, updatedAt: now }], activeId: first.id };
}

export function activeProject(state: ProjectsState): ProjectRecord {
  return state.projects.find((p) => projectId(p) === state.activeId) ?? state.projects[0]!;
}

/** "Crowdfund" -> "Crowdfund 2" when the name is taken. */
export function uniqueName(state: ProjectsState, wanted: string): string {
  const base = wanted.trim().slice(0, 80) || "Untitled app";
  const taken = new Set(state.projects.map((p) => p.blueprint.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 76)} ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Adds a project and makes it the open one. A clashing id gets a fresh one, so imports never overwrite. */
export function addProject(state: ProjectsState, blueprint: Blueprint, now = Date.now()): ProjectsState {
  if (state.projects.length >= MAX_PROJECTS) throw new Error(`You can keep up to ${MAX_PROJECTS} projects. Delete one first.`);
  const clash = state.projects.some((p) => projectId(p) === blueprint.id);
  const next: Blueprint = { ...blueprint, id: clash ? randomId("bp") : blueprint.id, name: uniqueName(state, blueprint.name) };
  return { projects: [{ blueprint: next, updatedAt: now }, ...state.projects], activeId: next.id };
}

export function openProject(state: ProjectsState, id: string): ProjectsState {
  return state.projects.some((p) => projectId(p) === id) ? { ...state, activeId: id } : state;
}

export function updateActive(state: ProjectsState, blueprint: Blueprint, now = Date.now()): ProjectsState {
  return {
    ...state,
    projects: state.projects.map((p) => (projectId(p) === state.activeId ? { blueprint: { ...blueprint, id: state.activeId }, updatedAt: now } : p)),
  };
}

export function renameProject(state: ProjectsState, id: string, name: string): ProjectsState {
  const clean = name.trim().slice(0, 80);
  if (!clean) return state;
  const others: ProjectsState = { ...state, projects: state.projects.filter((p) => projectId(p) !== id) };
  const finalName = uniqueName(others, clean);
  return { ...state, projects: state.projects.map((p) => (projectId(p) === id ? { ...p, blueprint: { ...p.blueprint, name: finalName } } : p)) };
}

export function duplicateProject(state: ProjectsState, id: string, now = Date.now()): ProjectsState {
  const source = state.projects.find((p) => projectId(p) === id);
  if (!source) return state;
  return addProject(state, { ...source.blueprint, id: randomId("bp"), name: `${source.blueprint.name} copy` }, now);
}

/** Removes a project. Removing the last one leaves a fresh `fallback` so the studio is never empty. */
export function deleteProject(state: ProjectsState, id: string, fallback: () => Blueprint): ProjectsState {
  const rest = state.projects.filter((p) => projectId(p) !== id);
  if (rest.length === 0) return startState(fallback());
  return { projects: rest, activeId: state.activeId === id ? projectId(rest[0]!) : state.activeId };
}

// ---- saving and loading -----------------------------------------------------

export function saveState(state: ProjectsState): string {
  return JSON.stringify({ v: 1, activeId: state.activeId, projects: state.projects.map((p) => ({ updatedAt: p.updatedAt, blueprint: JSON.parse(serializeBlueprint(p.blueprint)) })) });
}

/** Reads saved projects, skipping any that no longer parse. Returns undefined when there is nothing usable. */
export function loadState(text: string | null): ProjectsState | undefined {
  if (!text) return undefined;
  try {
    const raw = JSON.parse(text) as { activeId?: unknown; projects?: { updatedAt?: unknown; blueprint?: unknown }[] };
    const projects: ProjectRecord[] = [];
    for (const item of raw.projects ?? []) {
      try {
        projects.push({ blueprint: parseBlueprint(item.blueprint), updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0 });
      } catch {
        /* one unreadable project must not take the others down */
      }
    }
    if (projects.length === 0) return undefined;
    const activeId = projects.some((p) => projectId(p) === raw.activeId) ? (raw.activeId as string) : projectId(projects[0]!);
    return { projects, activeId };
  } catch {
    return undefined;
  }
}
