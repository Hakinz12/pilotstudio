#!/usr/bin/env bash
# Puts a few sample entries into the deployed escrow, bounty, auction and DAO realms, so the app
# and the realm pages have real data to show.
#
#   ./seed.sh <your g1... address> <gnokey key name>          # sends real transactions on Onyx
#   DRY=1 ./seed.sh <address> <key>                           # only prints what it would send
#
# Run it once: running it again adds the same entries a second time.
# Costs a few GNOT in total: 0.8 GNOT of bounty rewards stay locked until awarded or refunded,
# and the 2 GNOT put into the DAO treasury cannot be withdrawn.
set -euo pipefail

addr="${1:-}"
key="${2:-}"
[ -n "$addr" ] && [ -n "$key" ] || { echo "usage: ./seed.sh <g1... address> <gnokey key name>" >&2; exit 1; }
case "$addr" in g1*) ;; *) echo "The address should start with g1" >&2; exit 1 ;; esac

if [ "${DRY:-}" != "1" ]; then
  read -r -s -p "Password for key '$key': " pw
  echo
fi

call() { # call <realm> <func> <send or ""> <arg>...
  local realm="$1" fn="$2" send="$3"
  shift 3
  local cmd=(gnokey maketx call -pkgpath "gno.land/r/$addr/$realm" -func "$fn")
  for a in "$@"; do cmd+=(-args "$a"); done
  [ -n "$send" ] && cmd+=(-send "$send")
  cmd+=(-gas-fee 10000ugnot -gas-wanted 10000000 -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443)
  echo "== $realm.$fn $*"
  if [ "${DRY:-}" = "1" ]; then
    echo "   ${cmd[*]} $key"
  else
    printf '%s\n' "$pw" | "${cmd[@]}" -insecure-password-stdin "$key" 2>&1 | grep -E "OK!|GAS USED|Error|error|panic|msg:" || true
  fi
}

week=604800
# Escrow listings (price in ugnot; 1 GNOT = 1000000). The last argument is the waiting period in seconds.
call escrow CreateListing "" "Vintage mechanical keyboard" "Tactile switches, USB-C, light wear." 3000000 86400
call escrow CreateListing "" "Handmade tote bag" "Hand-sewn cotton bag, brand new." 1500000 86400
call escrow CreateListing "" "Used Solidity textbook" "Good condition, some notes in the margins." 800000 86400

# Bounties (the reward is the amount sent with the call, and stays locked until awarded or refunded).
call bounty Post 500000ugnot "Write a beginner Gno tutorial" "A short written guide to deploying a first realm on Onyx." $week
call bounty Post 300000ugnot "Design a logo for a community DAO" "One square logo, SVG or PNG." $week

# Auctions (starting bid in ugnot, then the duration in seconds).
call auction Create "" "Signed hackathon poster" "Limited print, signed by the team." 1000000 259200
call auction Create "" "Mentoring session" "One hour of help with your first realm." 2000000 259200

# DAO: fund the treasury (this makes you a member), then propose a grant.
call dao Fund 2000000ugnot
call dao Propose "" "Fund a community meetup" "Venue and snacks for a Gno builders meetup." 1000000 $week

# Website: the home page and two more. (Only the account that deployed the site may do this.)
call site SetSiteName "" "Gno Tavern"
call site SetPage "" home "Welcome" $'A tiny website that lives on the Gno chain.\n\nEvery page here is written by the owner and read by anyone.'
call site SetPage "" about "About" "This site was built with **PilotStudio** on the Onyx testnet."
call site SetPage "" links "Links" $'- [gno.land](https://gno.land)\n- [Gno docs](https://docs.gno.land)'

echo
echo "Done. Check the pages, for example:"
echo "  https://onyx.testnets.gno.land/r/$addr/escrow"
