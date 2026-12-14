# Realm templates

Realms that PilotStudio's templates and generators start from. Each one is a small, self-contained Gno realm with its own tests.

| Directory | What it is | Funds? |
|---|---|---|
| `counter/` | The official `gno.land/r/demo/counter` example (Gno repo, Apache-2.0). Smoke test for the toolchain, deployment and wallet path. | no |
| `crowdfund/` | All-or-nothing crowdfunding in native GNOT: create a campaign, contribute, owner withdraws if the goal is met after the deadline, contributors refund if it is missed. | yes |
| `guestbook/` | Public guestbook: sign with a name and message, newest first. | no |
| `poll/` | A question with 2-6 options, one vote per account, creator can close it. Not sybil-resistant (anyone can make accounts), so for friendly votes only. | no |
| `tipjar/` | Open a jar, collect GNOT tips with an optional name and message, owner withdraws. | yes |
| `rsvp/` | Event sign-up with limited places; people can give their place back; organiser can close it. | no |
| `bounty/` | Bounty board: lock a GNOT reward for a task, people submit work, the poster awards one submission or refunds after the deadline. | yes |
| `auction/` | Timed auction: bids lock GNOT, the previous leader is refunded, a late bid extends the deadline, anyone settles after it ends. | yes |
| `escrow/` | Escrow marketplace: the buyer's GNOT is held until the buyer confirms; timeouts let the buyer reclaim or the seller claim. No arbiter, so a dispute ends only by the buyer confirming or the seller refunding. | yes |
| `site/` | A website on chain: the owner writes Markdown pages (the page called `home` is the front page), anyone reads them at `gno.land/r/<owner>/site` and `site:<page>`. Only the owner can edit; `deploy.sh` makes the deployer the owner. | no |
| `appstore/` | The on-chain gallery for PilotStudio apps. Publish an app (its Blueprint JSON) under your account, fork someone else's with the link kept, like an app once, update or remove your own. Indexed with `avl` trees, emits an event for every change, and `Render` is a ready-made gallery page. Publishing locks a small storage deposit (about 0.1 GNOT per 1,000 characters). | no |
| `dao/` | Treasury DAO: fund the treasury for voting weight, members propose grants, weighted voting with a half-weight quorum, passed proposals are paid out. Contributions cannot be withdrawn. | yes |

These files target Gno `0.9` as declared in `gnomod.toml`, written against the `chain/mainnet` branch of `gnolang/gno` (the code Onyx follows).

**Status of the tests.** `crowdfund`, `bounty`, `auction`, `escrow`, `dao` and `site` have passed their tests under the real `gno test` (deploy.sh runs them before every deploy). `appstore` has passed its tests under `gno test` too. `guestbook`, `poll`, `tipjar`, `rsvp` and `counter` were run during development only in plain Go with stand-ins for the Gno libraries. Run `./deploy.sh <name> <your g1 address> <key>` (below): it runs `gno test` first and stops if anything fails.

## Quickest path: `deploy.sh`

Needs the `gno` and `gnokey` tools, a key (`gnokey add <key>`) and a funded address (https://faucet.gno.land, pick Onyx).

```
cd templates/realms
DRY=1 ./deploy.sh poll <g1addr> <key>     # tests, then simulates the deploy and sends nothing
./deploy.sh poll <g1addr> <key>           # tests, then deploys
```

It works on a temporary copy, so your folder is not changed. It fills in your address in both the module path and the test file. Then in PilotStudio choose **New project** and pick the template, or use **Import realm** with `gno.land/r/<g1addr>/poll`.

### Mainnet

The same script can deploy to Gno.land mainnet (`gnoland-1`). That spends real GNOT and a deployed realm cannot be changed or removed, so it has to be asked for, and the script makes you type `mainnet` before it sends anything.

```
DRY=1 NETWORK=mainnet ./deploy.sh appstore <g1addr> <key>    # tests and simulates only, sends nothing
NETWORK=mainnet ./deploy.sh appstore <g1addr> <key>          # tests, asks you to type "mainnet", then deploys
```

Your address needs GNOT on mainnet first (the simulation shows the real fee). Set `GAS_FEE` (default `35000ugnot`) if the network asks for more. After the deploy the script checks that the node can see the realm and prints the two lines the DoraHacks form asks for (deployment link and realm path).

The studio's templates look for the realms under the account set in `apps/web/src/config.ts` (`TEMPLATE_REALM_OWNER`). Deploy them under that account, or change that value to your own address.

## Manual steps (what the script does)

### 1. Test locally (needs the `gno` CLI, see https://docs.gno.land/builders/install)

```
cd crowdfund
gno fmt ./...
gno lint ./...
gno test ./... -v
```

Paste any output that is not all PASS back to Claude. Do the same in `counter/`.

### 2. Deploy to the Onyx testnet

Use your own address namespace, which needs no registration. Replace `<g1addr>` with your address and `<key>` with your key name.

```
gnokey add <key>
```

Fund the address at https://faucet.gno.land (pick Onyx), then check the balance:

```
gnokey query bank/balances/<g1addr> -remote https://rpc.onyx.testnets.gno.land:443
```

Before deploying, change the module path in **both** places so they agree, then re-run the tests:

- `gnomod.toml`: `module = "gno.land/r/<g1addr>/crowdfund"`
- `crowdfund_test.gno`: `const testPkgPath = "gno.land/r/<g1addr>/crowdfund"`

Deploy (single line, works in PowerShell and bash):

```
gnokey maketx addpkg -pkgpath "gno.land/r/<g1addr>/crowdfund" -pkgdir . -gas-fee 35000ugnot -gas-wanted 35000000 -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 <key>
```

### 3. Try it on chain (crowdfund)

Create a campaign (goal 2 GNOT = 2000000 ugnot, open for 300 seconds):

```
gnokey maketx call -pkgpath "gno.land/r/<g1addr>/crowdfund" -func CreateCampaign -args "Community garden" -args "Seeds and tools" -args 2000000 -args 300 -gas-fee 2000ugnot -gas-wanted 3000000 -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 <key>
```

Contribute 1 GNOT to campaign 1:

```
gnokey maketx call -pkgpath "gno.land/r/<g1addr>/crowdfund" -func Contribute -args 1 -send "1000000ugnot" -gas-fee 2000ugnot -gas-wanted 3000000 -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 <key>
```

Read state without gas:

```
gnokey query vm/qrender -data "gno.land/r/<g1addr>/crowdfund:" -remote https://rpc.onyx.testnets.gno.land:443
gnokey query vm/qeval -data "gno.land/r/<g1addr>/crowdfund.ListJSON()" -remote https://rpc.onyx.testnets.gno.land:443
```

`Withdraw` and `Refund` take `-args <id>` and only succeed after the deadline, under the rules in `crowdfund.gno`.

Deploying crowdfund used about 26.6M gas (fee about 28,000 ugnot at 1 ugnot per 1000 gas), so `addpkg` needs `-gas-wanted 35000000`. Calls are much cheaper. Run with `-simulate only` first to see the real figure.

## Design notes

- Funds enter only through `Contribute`, which requires a plain user call (`IsUserCall`) **and** exactly one `ugnot` coin in `OriginSend`. The pairing is deliberate, see the comment in the source and https://docs.gno.land/resources/effective-gno.
- State changes happen before the banker transfer in `Withdraw` and `Refund`.
- The deadline uses block time. Tests move it with `testing.SkipHeights` (5 seconds per block).
- Read-only getters (`CampaignJSON`, `ListJSON`, `CampaignCount`) are non-crossing, so they are queried with `vm/qeval` and cost no gas. The frontend uses these.
