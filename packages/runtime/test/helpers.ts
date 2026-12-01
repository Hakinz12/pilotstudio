import { createCrowdfundBlueprint, sequentialIds, type Blueprint } from "@pilotstudio/blueprint";
import { compileBlueprint, type RuntimeApp, type RuntimeElement } from "../src/index.js";

export function crowdfund(): Blueprint {
  return createCrowdfundBlueprint({ ids: sequentialIds() });
}

export function compiled(bp: Blueprint = crowdfund()): RuntimeApp {
  const result = compileBlueprint(bp);
  if (!result.ok) throw new Error(`compile failed: ${result.errors.map((e) => e.message).join("; ")}`);
  return result.app;
}

export function page(app: RuntimeApp, route: string) {
  const found = app.pages.find((p) => p.route === route);
  if (!found) throw new Error(`no page ${route}`);
  return found;
}

/** The member(s) of the element union whose `kind` includes K (some members cover two kinds, e.g. "list" | "card"). */
type ElementOf<K extends RuntimeElement["kind"]> = RuntimeElement extends infer E
  ? E extends { kind: infer Kd }
    ? [K] extends [Kd]
      ? E
      : never
    : never
  : never;

export function only<K extends RuntimeElement["kind"]>(el: RuntimeElement | undefined, kind: K): ElementOf<K> {
  if (!el || el.kind !== kind) throw new Error(`expected a ${kind}, got ${el?.kind ?? "nothing"}`);
  return el as ElementOf<K>;
}
