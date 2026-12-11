# PilotStudio

**Build Gno.land apps by talking to them.** Describe what you want to an AI, shape it on a visual graph, or edit it as JSON. All three change the same app, and a live preview talks to a real realm on the Gno.land **Onyx testnet**.

**Live:** https://pilotstudio.vercel.app  ·  **Repo:** https://github.com/Hakinz12/pilotstudio  ·  Built for the Gnome Tavern hackathon.

> Testnet only (Onyx). Not affiliated with or endorsed by Gno.land / Gnolang.

![PilotStudio](docs/banner.png)

## Try it in two minutes

1. Open the live link. The studio starts on a working crowdfunding app.
2. In the AI chat, type a request (for example "add a page that shows only funded campaigns"). The AI proposes a change, shown **ghosted on the graph** first (green = new, amber = changed, red = removed). Click **Apply** to accept or **Reject** to drop it.
3. Press **Ctrl+K** to jump anywhere. Press **Ctrl+Z** to undo.
4. Click **Share** for a link to the finished app and an `<iframe>` snippet to embed it.
5. To send a real transaction you need the [Adena wallet](https://www.adena.app/) on Onyx with a little testnet GNOT from https://faucet.gno.land.

## What it does

| | |
|---|---|
| **One shared model** | AI chat, the graph and the JSON editor all edit one *Application Blueprint*. Nothing is a copy, so they never disagree. |
| **AI that proposes, never applies** | The assistant returns a validated patch. You review it as a diff on the graph and accept or reject it. A patch that would break the app is rejected before you see it. |
| **Safe sending** | Every transaction shows a confirmation first: the realm, function, arguments and exact GNOT. A realm PilotStudio didn't publish gets a warning. Adena is switched to the Onyx testnet before sending. PilotStudio never holds keys. |
| **Problems and fix sessions** | A Problems badge collects failed transactions, failed reads, blueprint problems and AI failures in plain words. If the AI can fix one by editing the app, "Ask AI to fix" opens a Fix session with the error and the blueprint; the usual ghost preview and Apply/Reject apply. Wallet, network and realm problems are explained instead, with Try again. |
| **Real realm, live data** | The preview reads from and writes to a Gno realm. Reads go through the node's `vm/qeval_json`; writes are real transactions signed by Adena. |
| **Import any realm** | Paste a `gno.land/r/...` path. PilotStudio reads the realm's functions and builds pages, forms and actions for it. |
| **Finished-app page** | `/player.html` runs the app on its own, from a link. The whole app is stored inside the link. |
| **Custom look** | Pick an accent colour, logo and tagline for the finished app. |
| **Templates and projects** | Crowdfund, guestbook, poll, tip jar, RSVP, bounty board, auction, escrow, DAO treasury and on-chain website templates; save, rename, duplicate, export and import projects. |
| **Explain view** | Plain-language description of what the app does, generated from the blueprint (no AI needed). |
| **Quality of life** | Resizable panels, undo/redo, command palette, light and dark themes, works at phone width. |

## How it fits together

```
 AI chat ─┐
 Graph  ──┼──►  Application Blueprint (validated JSON)  ──►  Runtime  ──►  Live preview / finished app
 JSON   ──┘             ▲   patches are atomic                              │
                        │                                                   ▼
                 Assistant (server)                         gno-client ──► Onyx node (reads)
                 proposes patches only                      Adena wallet ─► Onyx node (transactions)
```

| Path | What it is |
|---|---|
| `packages/blueprint` | The Blueprint engine: schema, connection rules, operations, validation, diff, patch, hashing, import from a realm. Pure TypeScript, no UI. |
| `packages/gno-client` | Node reads, injection-safe argument encoding, exact GNOT amounts, wallet transaction messages. |
| `packages/runtime` | Turns a Blueprint into a running app model (pages, forms, actions) and evaluates conditions as data. |
| `packages/assistant` | Provider-agnostic assistant (OpenAI-compatible APIs and Gemini). Server-side only; it holds the API key. |
| `apps/web` | The studio, the finished-app page and the `/api/assistant` endpoint (Vite, React, Tailwind). |
| `templates/realms` | Gno realms: `counter`, `crowdfund`, `guestbook`, `poll`, `tipjar`, `rsvp`, `bounty`, `auction`, `escrow`, `dao`, `site`, each with tests and a `deploy.sh`. |

Design choices worth knowing about:

- **Conditions are data, not code.** A rule like "show Withdraw only to the owner" is `{left, op, right}`, so the preview never runs generated code.
- **Patches are atomic.** If any operation in a patch fails, or the result has a validation error, nothing is applied.
- **Amounts are exact.** GNOT amounts are handled as integers of `ugnot`, never floats.
- **The API key never reaches the browser.** The AI endpoint is a server function.

## The Gno realms

`templates/realms/crowdfund` is an all-or-nothing crowdfunding realm in native GNOT: create a campaign, contribute, the owner withdraws if the goal is met after the deadline, contributors refund if it is missed. It passes 7 tests under `gno test`, and is clean under `gno fmt` and `gno lint`.

The `guestbook`, `poll`, `tipjar` and `rsvp` realms, and the more complex `bounty`, `auction`, `escrow` (no arbiter) `dao` and `site` (an owner-edited Markdown website) realms, use the same patterns and ship with tests. Only `crowdfund`'s tests have been run under the real `gno` tool so far; the others were logic-checked in Go and are run by `deploy.sh` before each deploy. `deploy.sh` runs `gno test` before it deploys. See [`templates/realms/README.md`](templates/realms/README.md).

The studio's template gallery expects the realms under the account in `apps/web/src/config.ts` (`TEMPLATE_REALM_OWNER`). Deploy them under that account, or change that value to your own address.

## Tests

- **Unit tests** (Vitest): 283 across the five packages, run with `pnpm test`.
- **Browser tests** (Playwright): 17, run with `pnpm e2e`. They run the real app against a fake node, wallet and AI service, covering the ghost preview, apply and undo, share and embed, a Contribute call through the wallet, the Adena network check, and phone layout, collapsing panels, and the Problems log with fix sessions.
- **CI** runs type checks, unit tests, the build and the browser tests on every push (`.github/workflows/ci.yml`).

The browser tests use fakes. They do not replace trying the live app with a real wallet.

## Run it yourself

Needs Node 22 and pnpm 10.

```
git clone https://github.com/Hakinz12/pilotstudio.git
cd pilotstudio
pnpm install
cp apps/web/env.example apps/web/.env.local   # then add your AI key (optional)
pnpm --filter @pilotstudio/web dev
```

The studio works without an AI key; only the AI chat needs one. Set these in `apps/web/.env.local`, or in Vercel's settings:

```
LLM_API_KEY=...
LLM_BASE_URL=https://api.groq.com/openai/v1     # any OpenAI-compatible API
LLM_MODEL=llama-3.3-70b-versatile
# or, for Gemini: GEMINI_API_KEY=... and GEMINI_MODEL=...
```

Deploying: import the repo in Vercel, set the root directory to `apps/web`, add the variables above. `apps/web/vercel.json` does the rest.

## How this was built (AI disclosure)

PilotStudio was built by one developer working with an AI coding assistant (Claude, by Anthropic). The assistant wrote most of the code and tests under the developer's direction. The developer chose the product, reviewed and ran everything, deployed it, and tested it on real systems. Where something could only be checked on a real machine (the Gno toolchain, the wallet, the deployment), the developer ran it.

PilotStudio also uses AI at runtime: the assistant in the chat calls a language model you configure. It can only propose changes to a blueprint. It cannot write new Gno realm code, it does not hold keys, and it never sends transactions.

## Honest limits

- **Testnet only.** Nothing here is audited or meant for real funds.
- **AI scope.** The assistant edits the app (pages, forms, actions, queries, look). It cannot write or deploy a new realm. To use a new realm, deploy it separately and import it.
- **Realm import** skips read functions that need arguments, and supports string, int, int64, bool and address parameters.
- **No in-browser deploy.** Realms are deployed with `deploy.sh` and `gnokey`.
- **Projects are saved in your browser.** Use Export to move them to another device.
- **Embedding.** An embedded app can show live data. Whether a wallet extension works inside an iframe depends on the extension.
- **Template realms** in the gallery must be deployed under the configured owner address before they work.

<!-- Add before submitting: link to a confirmed Onyx transaction made from the live app. -->

## Credits

Built with [Gno.land](https://gno.land), React, Vite, Tailwind, React Flow, CodeMirror and Playwright. The `counter` template is the official `gno.land/r/demo/counter` example (Apache-2.0).
