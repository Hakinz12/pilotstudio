# RealmPilot Studio

An AI-assisted development environment for Gno.land apps. Three ways to build (natural language, an editable visual architecture, and a code editor) all operate on one shared **Application Blueprint**.

> Work in progress for the Gnome Tavern hackathon. Testnet only (Onyx). Not affiliated with or endorsed by Gno.land / Gnolang.

## Layout

| Path | What it is |
|---|---|
| `packages/blueprint` | The Blueprint engine: schema, connection rules, operations, validation, diff, patch, hashing, save/load. Pure TypeScript, no UI. |
| `packages/gno-client` | Talks to a Gno node: reads (`vm/qeval_json`, `vm/qrender`), injection-safe argument encoding, exact GNOT amounts, wallet transaction messages. |
| `packages/runtime` | Turns a Blueprint into a running-app model (pages, forms, actions), binds parameters, evaluates conditions as data. Drives the live preview. |
| `packages/assistant` | The Gemini-backed assistant: proposes Blueprint changes as validated patches, never applies them itself. Server-side only (holds the API key). |
| `templates/realms` | Gno realm templates (`counter`, `crowdfund`). The crowdfund realm has not been verified with `gno test` yet; see its README. |

## Develop

```
pnpm install
pnpm test        # Vitest across packages
pnpm typecheck
```

Requires Node 22 and pnpm 10.

## Blueprint engine in 30 seconds

```ts
import { createBlueprint, applyBlueprintPatch, validateBlueprint, serializeBlueprint } from "@realmpilot/blueprint";

const bp = createBlueprint({ name: "My app" });
const result = applyBlueprintPatch(bp, {
  ops: [
    { op: "createNode", ref: "$home", type: "page", props: { route: "/", title: "Home" } },
    { op: "updateNode", id: "<application node id>", props: { homePageId: "$home" } },
  ],
});
if (result.ok) console.log(validateBlueprint(result.blueprint), serializeBlueprint(result.blueprint));
```

- Every operation is pure and returns a new blueprint.
- A patch is atomic and is rejected if it introduces a validation error.
- Moving a node on the canvas never changes the semantic hash.
- Conditions are structured (`left`, `op`, `right`), never code.
