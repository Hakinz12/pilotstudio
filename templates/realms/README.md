# Realm templates

Three realms that the PilotStudio generators start from:

| Directory | What it is |
|---|---|
| `counter/` | The official `gno.land/r/demo/counter` example (Gno repo, Apache-2.0). Smoke test for the toolchain, deployment and wallet path. |
| `guestbook/` | A tiny public guestbook (sign with a name and message). No funds. A second realm for testing Import realm and for demos. Not yet run: test it with `gno test` first. |
| `crowdfund/` | All-or-nothing crowdfunding in native GNOT: create a campaign, contribute, owner withdraws if the goal is met after the deadline, contributors refund if it is missed. |

These files target Gno `0.9` as declared in `gnomod.toml`, and were written against the `chain/mainnet` branch of `gnolang/gno` (the code Onyx follows). `crowdfund` passes 7 tests under `gno test` (gno v1.8.0), with `gno fmt` and `gno lint` clean. `counter` has not been run yet. Re-run step 1 after any change.

## 1. Test locally (needs the `gno` CLI, see https://docs.gno.land/builders/install)

```
cd crowdfund
gno fmt ./...
gno lint ./...
gno test ./... -v
```

Paste any output that is not all PASS back to Claude. Do the same in `counter/`.

## 2. Deploy to the Onyx testnet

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

## 3. Try it on chain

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
