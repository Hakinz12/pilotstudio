#!/usr/bin/env bash
# Tests a realm template and deploys it to the Onyx testnet under your own address.
#
#   ./deploy.sh <realm> <your g1 address> <key name> [name]   e.g.  ./deploy.sh poll g1abc... mykey
#
# A deployed realm cannot be changed. To publish a fixed version next to the old one, give it a new name:
#   ./deploy.sh appstore g1abc... mykey appstore2
#   DRY=1 ./deploy.sh poll g1abc... mykey                  tests and simulates, deploys nothing
#
# Mainnet (gnoland-1) spends real GNOT, so it must be asked for:
#   NETWORK=mainnet ./deploy.sh appstore g1abc... mykey
#   DRY=1 NETWORK=mainnet ./deploy.sh appstore g1abc... mykey   simulates only
# Set GAS_FEE (default 35000ugnot) if the network asks for a higher fee.
#
# The template folder is copied first, so your repo copy stays untouched.
set -euo pipefail

if [ "$#" -lt 3 ] || [ "$#" -gt 4 ]; then
  echo "Usage: $0 <realm: counter|crowdfund|guestbook|poll|tipjar|rsvp|bounty|auction|escrow|dao|site|appstore> <g1 address> <key name> [deployed name]" >&2
  exit 1
fi
realm="$1"; addr="$2"; key="$3"; name="${4:-$realm}"
case "$name" in ""|*[!a-z0-9_]*) echo "The deployed name can use lower-case letters, digits and _ only" >&2; exit 1 ;; esac
network="${NETWORK:-onyx}"
case "$network" in
  onyx)    chain="onyx-1";     rpc="https://rpc.onyx.testnets.gno.land:443"; web="https://onyx.testnets.gno.land" ;;
  mainnet) chain="gnoland-1";  rpc="https://rpc.gno.land:443";               web="https://gno.land" ;;
  *) echo "NETWORK can be onyx (the default) or mainnet" >&2; exit 1 ;;
esac
here="$(cd "$(dirname "$0")" && pwd)"
[ -d "$here/$realm" ] || { echo "No template called '$realm' in $here" >&2; exit 1; }
case "$addr" in g1*) ;; *) echo "The address should start with g1" >&2; exit 1 ;; esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp -r "$here/$realm/." "$work/"
path="gno.land/r/$addr/$name"
sed -i "s#gno.land/r/demo/$realm#$path#g;s#OWNER_ADDRESS#$addr#g;s#^package $realm\$#package $name#" "$work/gnomod.toml" "$work"/*.gno

cd "$work"
echo "== gno test ($path)"
gno test ./... -v

flags=(-pkgpath "$path" -pkgdir . -gas-fee "${GAS_FEE:-35000ugnot}" -gas-wanted 35000000 -chainid "$chain" -remote "$rpc")
if [ "${DRY:-}" = "1" ]; then
  echo "== simulate only (nothing is deployed)"
  gnokey maketx addpkg "${flags[@]}" -simulate only "$key"
else
  if [ "$network" = "mainnet" ]; then
    echo "This deploys to MAINNET ($chain). It spends real GNOT, and a deployed realm cannot be changed or removed."
    read -r -p "Type mainnet to continue: " sure
    [ "$sure" = "mainnet" ] || { echo "Cancelled. Nothing was deployed." >&2; exit 1; }
  fi
  echo "== deploy to $network"
  gnokey maketx addpkg "${flags[@]}" "$key"
  echo
  echo "Deployed. In PilotStudio use Import realm with:"
  echo "  $path"
  echo
  echo "== can the node see it?"
  sleep 6
  if gnokey query vm/qrender -remote "$rpc" -data "$path:" >/dev/null 2>&1; then
    echo "Yes: $web/r/$addr/$name"
  else
    echo "Not yet. The transaction went through, but this node does not show the realm. Check again in a few minutes with:"
    echo "  gnokey query vm/qrender -remote $rpc -data '$path:'"
  fi
  if [ "$network" = "mainnet" ]; then
    echo
    echo "For the top of your DoraHacks build Details:"
    echo "  Mainnet deployment link: $web/r/$addr/$name"
    echo "  Mainnet realm or package path: $path"
  fi
fi
