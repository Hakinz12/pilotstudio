package dao

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
)

// Must equal the module path in gnomod.toml. The deploy script rewrites both.
const testPkgPath = "gno.land/r/demo/dao"

// Addresses taken from the official Gno docs and examples.
var (
	alice    = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	bob      = address("g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec")
	carol    = address("g1akeqsvhucjt8gf5yupyzjxsjd29wv8fayng37c")
	stranger = address("g1wdjkuer9wgc47h6lta047h6lta047h6l56jtjc")
)

func reset() {
	members = nil
	proposals = nil
	treasury = 0
	totalWt = 0
}

func balance(addr address) int64 {
	return banker.NewReadonlyBanker().GetCoin(addr, "ugnot")
}

// asSending makes `who` the caller and attaches `amount` ugnot to the next call.
// It takes no realm argument on purpose: a function whose first parameter is a realm is a crossing function.
func asSending(who address, amount int64) {
	testing.SetRealm(testing.NewUserRealm(who))
	testing.IssueCoins(chain.PackageAddress(testPkgPath), chain.Coins{{Denom: "ugnot", Amount: amount}})
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: amount}})
}

func as(who address) {
	testing.SetRealm(testing.NewUserRealm(who))
	testing.SetOriginSend(chain.Coins{})
}

// fundAll gives alice 650, bob 300 and carol 100 of voting weight (treasury 1050).
func fundAll(cur realm) {
	asSending(alice, 600)
	Fund(cross(cur))
	asSending(bob, 300)
	Fund(cross(cur))
	asSending(carol, 100)
	Fund(cross(cur))
	asSending(alice, 50)
	Fund(cross(cur))
}

func TestFundBuildsWeight(cur realm, t *testing.T) {
	reset()
	as(alice)
	uassert.AbortsWithMessage(t, cur, errPayment, func() { Fund(cross(cur)) })
	fundAll(cur)

	uassert.Equal(t, int64(1050), TreasuryBalance())
	uassert.Equal(t, 3, MemberCount())
	uassert.True(t, strings.Contains(MemberJSON(alice.String()), `"funded":650`), "alice weight adds up")
	uassert.True(t, strings.Contains(MemberJSON(stranger.String()), `"member":false`), "stranger is not a member")
	uassert.True(t, strings.Contains(StatsJSON(), `"totalWeight":1050`), "stats")
}

func TestProposeRules(cur realm, t *testing.T) {
	reset()
	fundAll(cur)

	as(stranger)
	uassert.AbortsWithMessage(t, cur, errNotMember, func() { Propose(cross(cur), "x", "", 10, 3600) })
	as(carol)
	uassert.AbortsWithMessage(t, cur, errTitle, func() { Propose(cross(cur), " ", "", 10, 3600) })
	uassert.AbortsWithMessage(t, cur, errDescription, func() { Propose(cross(cur), "x", strings.Repeat("y", 501), 10, 3600) })
	uassert.AbortsWithMessage(t, cur, errAmount, func() { Propose(cross(cur), "x", "", 0, 3600) })
	uassert.AbortsWithMessage(t, cur, errAmount, func() { Propose(cross(cur), "x", "", 2000, 3600) })
	uassert.AbortsWithMessage(t, cur, errDuration, func() { Propose(cross(cur), "x", "", 10, 5) })
	uassert.Equal(t, 0, ProposalCount())
}

func TestApprovedProposalIsPaid(cur realm, t *testing.T) {
	reset()
	fundAll(cur)

	as(carol)
	id := Propose(cross(cur), "Fund a [x](http://evil) meetup", "Pizza.", 400, 3600)
	uassert.Equal(t, 1, id)
	uassert.False(t, strings.Contains(Render("1"), "[x]("), "markdown links are escaped")
	uassert.True(t, strings.Contains(Render(""), "Treasury"), "list shows the treasury")

	as(stranger)
	uassert.AbortsWithMessage(t, cur, errNotMember, func() { Vote(cross(cur), id, true) })
	uassert.AbortsWithMessage(t, cur, errStillVoting, func() { Execute(cross(cur), id) })

	as(alice)
	Vote(cross(cur), id, true)
	uassert.AbortsWithMessage(t, cur, errAlreadyVote, func() { Vote(cross(cur), id, false) })
	as(bob)
	Vote(cross(cur), id, false)
	uassert.True(t, strings.Contains(ProposalJSON(id), `"yes":650`), "yes weight")
	uassert.True(t, strings.Contains(ProposalJSON(id), `"no":300`), "no weight")

	testing.SkipHeights(750) // 750 blocks x 5s = 3750s, past the 3600s voting period
	as(carol)
	uassert.AbortsWithMessage(t, cur, errVotingOver, func() { Vote(cross(cur), id, true) })

	before := balance(carol)
	as(stranger) // anyone may execute
	Execute(cross(cur), id)
	uassert.Equal(t, int64(400), balance(carol)-before)
	uassert.Equal(t, int64(650), TreasuryBalance())
	uassert.True(t, strings.Contains(ProposalJSON(id), `"status":"paid"`), "paid")
	uassert.AbortsWithMessage(t, cur, errExecuted, func() { Execute(cross(cur), id) })
}

func TestNoQuorumOrNoMajorityIsRejected(cur realm, t *testing.T) {
	reset()
	fundAll(cur)

	// Only carol votes: 100 of 1050 is below half of the weight.
	as(carol)
	small := Propose(cross(cur), "Small", "", 100, 120)
	Vote(cross(cur), small, true)
	// Alice and bob take part, but the larger side votes no.
	as(alice)
	against := Propose(cross(cur), "Against", "", 100, 120)
	Vote(cross(cur), against, false)
	as(bob)
	Vote(cross(cur), against, true)

	testing.SkipHeights(30) // 150s, past the 120s voting period
	before := balance(carol)
	as(stranger)
	Execute(cross(cur), small)
	Execute(cross(cur), against)

	uassert.True(t, strings.Contains(ProposalJSON(small), `"status":"rejected"`), "no quorum")
	uassert.True(t, strings.Contains(ProposalJSON(against), `"status":"rejected"`), "majority no")
	uassert.Equal(t, int64(0), balance(carol)-before)
	uassert.Equal(t, int64(1050), TreasuryBalance())
}

func TestUnknownProposal(cur realm, t *testing.T) {
	reset()
	uassert.AbortsWithMessage(t, cur, errUnknown, func() { ProposalJSON(9) })
	uassert.True(t, strings.Contains(Render("9"), "not found"), "unknown id renders a message")
	uassert.True(t, strings.Contains(Render(""), "No proposals yet"), "empty list")
}
