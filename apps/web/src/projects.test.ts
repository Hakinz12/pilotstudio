import { createBlueprint, serializeBlueprint } from "@pilotstudio/blueprint";
import { expect, test } from "vitest";
import { activeProject, addProject, deleteProject, duplicateProject, loadState, openProject, projectId, renameProject, saveState, startState, updateActive } from "./projects";

const bp = (name: string, id?: string) => createBlueprint({ name, ...(id ? { id } : {}) });

test("adding makes the new project active and keeps names unique", () => {
  let s = startState(bp("Crowdfund"));
  s = addProject(s, bp("Crowdfund"));
  expect(s.projects.map((p) => p.blueprint.name)).toEqual(["Crowdfund 2", "Crowdfund"]);
  expect(activeProject(s).blueprint.name).toBe("Crowdfund 2");
});

test("importing a project with an id already in use never overwrites", () => {
  const a = bp("A", "bp_same");
  let s = startState(a);
  s = addProject(s, bp("B", "bp_same"));
  expect(s.projects).toHaveLength(2);
  expect(new Set(s.projects.map(projectId)).size).toBe(2);
});

test("edits go to the open project only", () => {
  let s = startState(bp("A"));
  s = addProject(s, bp("B"));
  const b = activeProject(s).blueprint;
  s = updateActive(s, { ...b, name: "B edited" });
  expect(s.projects.map((p) => p.blueprint.name)).toEqual(["B edited", "A"]);
});

test("rename, duplicate, open and delete", () => {
  let s = startState(bp("A"));
  const aId = s.activeId;
  s = duplicateProject(s, aId);
  expect(s.projects[0]!.blueprint.name).toBe("A copy");
  expect(s.activeId).not.toBe(aId);
  s = renameProject(s, aId, "  ");
  expect(s.projects.find((p) => projectId(p) === aId)!.blueprint.name).toBe("A");
  s = renameProject(s, aId, "A copy");
  expect(s.projects.find((p) => projectId(p) === aId)!.blueprint.name).toBe("A copy 2");
  s = openProject(s, aId);
  expect(s.activeId).toBe(aId);
  s = deleteProject(s, aId, () => bp("Fresh"));
  expect(s.projects).toHaveLength(1);
  expect(s.activeId).toBe(projectId(s.projects[0]!));
  s = deleteProject(s, s.activeId, () => bp("Fresh"));
  expect(s.projects[0]!.blueprint.name).toBe("Fresh");
});

test("saving and loading round-trips; damaged entries are skipped", () => {
  let s = startState(bp("A"));
  s = addProject(s, bp("B"));
  const back = loadState(saveState(s))!;
  expect(back.projects.map((p) => serializeBlueprint(p.blueprint))).toEqual(s.projects.map((p) => serializeBlueprint(p.blueprint)));
  expect(back.activeId).toBe(s.activeId);
  const broken = JSON.parse(saveState(s));
  broken.projects[0].blueprint = { nonsense: true };
  expect(loadState(JSON.stringify(broken))!.projects).toHaveLength(1);
  expect(loadState("not json")).toBeUndefined();
  expect(loadState(null)).toBeUndefined();
});
