# PilotStudio

**Build Gno.land apps by talking to them.** Describe what you want to an AI, shape it on a visual graph, or edit it as JSON. All three change the same app, and a live preview talks to a real realm on the Gno.land **Onyx testnet**.

**Live:** https://pilotstudio.vercel.app  ·  **Demo video:** https://youtu.be/jSFDuXwiv08  ·  **Repo:** https://github.com/Hakinz12/pilotstudio  ·  Built for the Gnome Tavern hackathon. The demo voiceover is AI-generated.

> Testnet only (Onyx). Not affiliated with or endorsed by Gno.land / Gnolang.

![PilotStudio](docs/banner.png)

## Try it in two minutes

1. Open the live link. The studio starts on a working crowdfunding app.
2. In the AI chat, type a request (for example "add a page that shows only funded campaigns"). The AI proposes a change, shown **ghosted on the graph** first (green = new, amber = changed, red = removed). Click **Apply** to accept or **Reject** to drop it.
3. Click **🎨 Look** to pick a colour scheme, font, corner style, page width, accent colour, logo and tagline, and watch the live app update. The **Crowdfunding, designed** template shows a finished look. Collapse the AI chat or the live app to give the graph more room.
4. Open the **Realm** tab, describe a realm ("a raffle where tickets cost 1 GNOT") and get drafted code, tests and safety checks, plus a script that tests and deploys it.
5. Press **Ctrl+K** to jump anywhere. Press **Ctrl+Z** to undo.
6. Click **Share** for a link to the finished app, an `<iframe>` snippet to embed it, a **Shorten the link** switch that swaps the long link for a short `/a/appname-N` one once the app is published to the gallery (it loads the app from the chain), and **Download the site (.zip)**: the finished website with its design, ready to host on Vercel or Netlify (works on the published studio, not the dev server).
7. In the **Realm** tab, **Generate with live data** turns the app's pages and design into a small realm that serves them from its own address on gno.land, with no hosting, and shows your app's realm's own pages (lists, details) inside the design, read on chain each time the page is opened. The no-live-data version is self-contained and tested by `gno test`. Both are deterministic (no AI) and deployed with the same script as any realm.
8. To send a real transaction you need the [Adena wallet](https://www.adena.app/) on Onyx with a little testnet GNOT from https://faucet.gno.land.

## What it does

| | |
|---|---|
| **One shared model** | AI chat, the graph and the JSON editor all edit one *Application Blueprint*. Nothing is a copy, so they never disagree. |
| **AI that proposes, never applies** | The assistant returns a validated patch. You review it as a diff on the graph and accept or reject it. A patch that would break the app is rejected before you see it. |
| **App gallery on chain** | **Gallery** lists apps published to the `appstore` realm on Gno. Open one as your own copy, publish yours (an app is plain JSON stored in the realm), publish an edited copy as a *fork* that links back to its parent, like an app, update or remove your own. The realm indexes apps with `avl` trees, emits an event for every change, and has its own gnoweb gallery page that links back into the Studio. Nothing is stored by PilotStudio. |
| **Safe sending** | Every transaction shows a confirmation first: the realm, function, arguments and exact GNOT. A realm PilotStudio didn't publish gets a warning. Adena is switched to the Onyx testnet before sending. PilotStudio never holds keys. |
| **Verify before you sign** | Gno realms are open source, so the confirmation has a **Read this realm's code** button. It fetches the realm's real source from the chain (`vm/qfile`), not from PilotStudio, and highlights the function you are about to call. The Explain tab has the same button for every function the app uses. |
| **Realm tab (AI writes realms)** | Describe a realm in plain language. The AI drafts the code and tests from a tested reference, static checks flag wrong imports, old APIs, missing pieces and anything that moves GNOT, and you download one script that runs `gno test` and deploys only if it passes. Then import the realm to build an app for it. |
| **Problems and fix sessions** | A Problems badge collects failed transactions, failed reads, blueprint problems and AI failures in plain words. If the AI can fix one by editing the app, "Ask AI to fix" opens a Fix session with the error and the blueprint; the usual ghost preview and Apply/Reject apply. Wallet, network and realm problems are explained instead, with Try again. |
| **Real realm, live data** | The preview reads from and writes to a Gno realm. Reads go through the node's `vm/qeval_json`; writes are real transactions signed by Adena. |
| **Import any realm** | Paste a `gno.land/r/...` path. PilotStudio reads the realm's functions and builds pages, forms and actions for it. |
| **Finished-app page** | `/player.html` runs the app on its own, from a link. The whole app is stored inside the link. |
| **Design the frontend** | Six colour schemes, four fonts, corner style, page width, accent, logo and tagline. Pages can use hero banners, pictures and highlighted notes, and the AI chat can design with them ("make it look like a premium fundraising site"). |
| **Frontend, two ways** | **Download the site** exports the designed app as a static website (the built player, the app data, `vercel.json` and `_redirects` for the node proxy). **Front page on chain** generates a realm whose `Render` serves the app's pages, menu and design as Markdown, so the app has a home on gno.land with no hosting. With live data it imports the app's realm and embeds that realm's own page; transactions always open the function's page on the app's own realm. gnoweb limits styling to Markdown, so the colours and fonts apply to the downloaded site, not the on-chain page. |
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

 Realm tab ──► /api/realm ──► drafted realm + tests ──► static checks ──► deploy script (gno test, then gnokey)
```

| Path | What it is |
|---|---|
| `packages/blueprint` | The Blueprint engine: schema, connection rules, operations, validation, diff, patch, hashing, import from a realm. Pure TypeScript, no UI. |
| `packages/gno-client` | Node reads, injection-safe argument encoding, exact GNOT amounts, wallet transaction messages. |
| `packages/runtime` | Turns a Blueprint into a running app model (pages, forms, actions) and evaluates conditions as data. |
| `packages/assistant` | Provider-agnostic assistant (OpenAI-compatible APIs and Gemini), including the realm writer and its static checks. Server-side only; it holds the API key. |
| `apps/web` | The studio, the finished-app page and the `/api/assistant` and `/api/realm` endpoints (Vite, React, Tailwind). |
| `templates/realms` | Gno realms: `counter`, `crowdfund`, `guestbook`, `poll`, `tipjar`, `rsvp`, `bounty`, `auction`, `escrow`, `dao`, `site`, `appstore`, each with tests and a `deploy.sh`. |

Design choices worth knowing about:

- **Conditions are data, not code.** A rule like "show Withdraw only to the owner" is `{left, op, right}`, so the preview never runs generated code.
- **Patches are atomic.** If any operation in a patch fails, or the result has a validation error, nothing is applied.
- **Amounts are exact.** GNOT amounts are handled as integers of `ugnot`, never floats.
- **The API key never reaches the browser.** The AI endpoint is a server function.

## The Gno realms

`templates/realms/crowdfund` is an all-or-nothing crowdfunding realm in native GNOT: create a campaign, contribute, the owner withdraws if the goal is met after the deadline, contributors refund if it is missed. It passes 7 tests under `gno test`, and is clean under `gno fmt` and `gno lint`.

The `guestbook`, `poll`, `tipjar` and `rsvp` realms, and the more complex `bounty`, `auction`, `escrow` (no arbiter), `dao` and `site` (an owner-edited Markdown website) realms, use the same patterns and ship with tests. `appstore` (the on-chain app gallery) is the most Gno-specific: `avl` trees with zero-padded keys and owner-prefixed keys for range scans, `chain.Emit` events, `cur realm` caller checks, and a `Render` page that gnoweb shows by itself. `bounty`, `auction`, `escrow` and `dao` were tested with `gno test` as part of deploying them to Onyx (`deploy.sh` runs the tests first and stops if they fail); `site` is deployed the same way.

The studio's template gallery expects the realms under the account in `apps/web/src/config.ts` (`TEMPLATE_REALM_OWNER`). Deploy them under that account, or change that value to your own address.

`templates/realms/deploy.sh` tests a realm with `gno test` and then deploys it. It targets the Onyx testnet by default, and `NETWORK=mainnet` sends the same realm to Gno.land mainnet (`gnoland-1`) after an explicit confirmation. `DRY=1` only simulates. See `templates/realms/README.md`.

## Tests

- **Unit tests** (Vitest): 366 across the five packages, run with `pnpm test`.
- **Browser tests** (Playwright): 42, run with `pnpm e2e`. They run the real app against a fake node, wallet and AI service, covering the ghost preview, apply and undo, share and embed, a Contribute call through the wallet, the Adena network check, and phone layout, collapsing panels, the Problems log with fix sessions, and reading a realm's source before signing, and the app gallery (browse, open a copy, publish, fork, like, unpublish).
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

PilotStudio also uses AI at runtime: the assistant in the chat calls a language model you configure. The chat can only propose changes to a blueprint. The **Realm** tab can draft a new Gno realm with tests; it is checked and then you deploy it yourself with a script. Neither holds keys or sends transactions.

## Verified on chain

A transaction sent from PilotStudio on the Onyx testnet (publishing the DAO app to the on-chain gallery): [286f8348…a178d48 on GnoScan](https://gnoscan.io/transactions/details?chainId=onyx-1&txhash=286f83484cd62e60dc59a8efae24c2323c7320cb79a987add38788a14a178d48).

The DAO realm's own page on the Onyx testnet: [gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/dao](https://onyx.testnets.gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/dao).

**Mainnet (Gno.land `gnoland-1`):** the DAO realm is deployed and enabled at [gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/dao](https://gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/dao), deployed with the same key as on testnet (block 2344758, tx hash `9e464915fe20aa4ae23d42bc2c0a5ecd4033790b082bd8212b19f706425a3ce4`). The studio app itself still talks to the Onyx testnet.

## Credits

Built with [Gno.land](https://gno.land), React, Vite, Tailwind, React Flow, CodeMirror and Playwright. The `counter` template is the official `gno.land/r/demo/counter` example (Apache-2.0).
