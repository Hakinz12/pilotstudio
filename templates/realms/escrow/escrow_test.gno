package escrow

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
)

// Must equal the module path in gnomod.toml. The deploy script rewrites both.
const testPkgPath = "gno.land/r/demo/escrow"

// Addresses taken from the official Gno docs and examples.
var (
	seller   = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	buyer    = address("g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec")
	stranger = address("g1wdjkuer9wgc47h6lta047h6lta047h6l56jtjc")
)

func reset() {
	listings = nil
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

func TestCreateValidation(cur realm, t *testing.T) {
	reset()
	as(seller)

	uassert.AbortsWithMessage(t, cur, errTitle, func() { CreateListing(cross(cur), "  ", "d", 100, 3600) })
	uassert.AbortsWithMessage(t, cur, errTitle, func() { CreateListing(cross(cur), "bad\ntitle", "d", 100, 3600) })
	uassert.AbortsWithMessage(t, cur, errDescription, func() {
		CreateListing(cross(cur), "ok", strings.Repeat("x", 501), 100, 3600)
	})
	uassert.AbortsWithMessage(t, cur, errPrice, func() { CreateListing(cross(cur), "ok", "d", 0, 3600) })
	uassert.AbortsWithMessage(t, cur, errWindow, func() { CreateListing(cross(cur), "ok", "d", 100, 59) })
	uassert.AbortsWithMessage(t, cur, errWindow, func() {
		CreateListing(cross(cur), "ok", "d", 100, maxWindowSecs+1)
	})
	uassert.Equal(t, 0, ListingCount())
}

func TestCreateAndRender(cur realm, t *testing.T) {
	reset()
	as(seller)
	id := CreateListing(cross(cur), "Used bike", "Red.", 2500000, 3600)
	uassert.Equal(t, 1, id)

	uassert.True(t, strings.Contains(Render(""), "Used bike"), "list shows the title")
	uassert.True(t, strings.Contains(Render(""), "2.5 GNOT"), "list shows the price")
	uassert.True(t, strings.Contains(Render("1"), "**Status:** listed"), "detail shows status")
	uassert.True(t, strings.Contains(Render("99"), "not found"), "unknown id renders a message")
	uassert.True(t, strings.Contains(ListingJSON(1), `"price":2500000`), "json price")
}

func TestBuyRules(cur realm, t *testing.T) {
	reset()
	as(seller)
	id := CreateListing(cross(cur), "Used bike", "", 1000, 3600)

	asSending(seller, 1000)
	uassert.AbortsWithMessage(t, cur, errSeller, func() { Buy(cross(cur), id) })
	asSending(buyer, 999)
	uassert.AbortsWithMessage(t, cur, errWrongAmount, func() { Buy(cross(cur), id) })
	asSending(buyer, 1001)
	uassert.AbortsWithMessage(t, cur, errWrongAmount, func() { Buy(cross(cur), id) })
	as(buyer)
	uassert.AbortsWithMessage(t, cur, errWrongAmount, func() { Buy(cross(cur), id) })
	uassert.AbortsWithMessage(t, cur, errNotBuyer, func() { Confirm(cross(cur), id) })

	asSending(buyer, 1000)
	Buy(cross(cur), id)
	uassert.True(t, strings.Contains(ListingJSON(id), `"status":"paid"`), "paid")

	asSending(stranger, 1000)
	uassert.AbortsWithMessage(t, cur, errState, func() { Buy(cross(cur), id) })
}

func TestHappyPathPaysTheSellerOnConfirm(cur realm, t *testing.T) {
	reset()
	as(seller)
	id := CreateListing(cross(cur), "Used bike", "", 1000, 3600)
	asSending(buyer, 1000)
	Buy(cross(cur), id)

	as(buyer)
	uassert.AbortsWithMessage(t, cur, errNotSeller, func() { Ship(cross(cur), id, "sent") })
	uassert.AbortsWithMessage(t, cur, errState, func() { Confirm(cross(cur), id) })
	uassert.AbortsWithMessage(t, cur, errTooEarly, func() { Reclaim(cross(cur), id) })

	as(seller)
	uassert.AbortsWithMessage(t, cur, errNote, func() { Ship(cross(cur), id, "  ") })
	Ship(cross(cur), id, "Courier 123 [x](http://evil)")
	uassert.True(t, strings.Contains(Render("1"), "**Status:** shipped"), "shipped")
	uassert.False(t, strings.Contains(Render("1"), "[x]("), "markdown links are escaped")
	uassert.AbortsWithMessage(t, cur, errTooEarly, func() { Claim(cross(cur), id) })

	as(stranger)
	uassert.AbortsWithMessage(t, cur, errNotBuyer, func() { Confirm(cross(cur), id) })

	before := balance(seller)
	as(buyer)
	Confirm(cross(cur), id)
	uassert.Equal(t, int64(1000), balance(seller)-before)
	uassert.True(t, strings.Contains(ListingJSON(id), `"status":"completed"`), "completed")

	uassert.AbortsWithMessage(t, cur, errState, func() { Confirm(cross(cur), id) })
	as(seller)
	uassert.AbortsWithMessage(t, cur, errState, func() { Refund(cross(cur), id) })
	uassert.AbortsWithMessage(t, cur, errState, func() { Claim(cross(cur), id) })
}

func TestBuyerReclaimsWhenSellerNeverShips(cur realm, t *testing.T) {
	reset()
	as(seller)
	id := CreateListing(cross(cur), "Used bike", "", 500, 120)
	asSending(buyer, 500)
	Buy(cross(cur), id)

	as(seller)
	uassert.AbortsWithMessage(t, cur, errNotBuyer, func() { Reclaim(cross(cur), id) })
	as(buyer)
	uassert.AbortsWithMessage(t, cur, errTooEarly, func() { Reclaim(cross(cur), id) })

	testing.SkipHeights(30) // 30 blocks x 5s = 150s, past the 120s waiting period
	before := balance(buyer)
	Reclaim(cross(cur), id)
	uassert.Equal(t, int64(500), balance(buyer)-before)
	uassert.AbortsWithMessage(t, cur, errState, func() { Reclaim(cross(cur), id) })
}

func TestSellerClaimsWhenBuyerNeverConfirms(cur realm, t *testing.T) {
	reset()
	as(seller)
	id := CreateListing(cross(cur), "Used bike", "", 700, 120)
	asSending(buyer, 700)
	Buy(cross(cur), id)
	as(seller)
	Ship(cross(cur), id, "sent")

	testing.SkipHeights(30)
	as(buyer)
	uassert.AbortsWithMessage(t, cur, errNotSeller, func() { Claim(cross(cur), id) })

	before := balance(seller)
	as(seller)
	Claim(cross(cur), id)
	uassert.Equal(t, int64(700), balance(seller)-before)
	uassert.True(t, strings.Contains(ListingJSON(id), `"status":"completed"`), "completed")
}

func TestDisputeBlocksClaimAndEndsByConfirmOrRefund(cur realm, t *testing.T) {
	reset()
	as(seller)
	first := CreateListing(cross(cur), "First", "", 300, 120)
	second := CreateListing(cross(cur), "Second", "", 200, 120)

	asSending(buyer, 300)
	Buy(cross(cur), first)
	asSending(buyer, 200)
	Buy(cross(cur), second)

	as(buyer)
	uassert.AbortsWithMessage(t, cur, errState, func() { Dispute(cross(cur), first, "broken") })
	as(seller)
	Ship(cross(cur), first, "sent")
	Ship(cross(cur), second, "sent")

	as(seller)
	uassert.AbortsWithMessage(t, cur, errNotBuyer, func() { Dispute(cross(cur), first, "x") })
	as(buyer)
	uassert.AbortsWithMessage(t, cur, errNote, func() { Dispute(cross(cur), first, "  ") })
	Dispute(cross(cur), first, "Arrived broken")
	Dispute(cross(cur), second, "Never arrived")
	uassert.True(t, strings.Contains(Render("1"), "Dispute: Arrived broken"), "reason shown")

	testing.SkipHeights(100)
	as(seller)
	uassert.AbortsWithMessage(t, cur, errState, func() { Claim(cross(cur), first) })

	// First ends with the buyer confirming, second with the seller refunding.
	sellerBefore := balance(seller)
	as(buyer)
	Confirm(cross(cur), first)
	uassert.Equal(t, int64(300), balance(seller)-sellerBefore)

	buyerBefore := balance(buyer)
	as(seller)
	Refund(cross(cur), second)
	uassert.Equal(t, int64(200), balance(buyer)-buyerBefore)
	uassert.True(t, strings.Contains(ListingJSON(second), `"status":"refunded"`), "refunded")
}

func TestCancelOnlyWhileListed(cur realm, t *testing.T) {
	reset()
	as(seller)
	bought := CreateListing(cross(cur), "Bought", "", 100, 120)
	free := CreateListing(cross(cur), "Free", "", 100, 120)
	asSending(buyer, 100)
	Buy(cross(cur), bought)

	as(seller)
	uassert.AbortsWithMessage(t, cur, errState, func() { Cancel(cross(cur), bought) })
	as(buyer)
	uassert.AbortsWithMessage(t, cur, errNotSeller, func() { Cancel(cross(cur), free) })
	as(seller)
	Cancel(cross(cur), free)
	uassert.True(t, strings.Contains(ListingJSON(free), `"status":"cancelled"`), "cancelled")
	asSending(buyer, 100)
	uassert.AbortsWithMessage(t, cur, errState, func() { Buy(cross(cur), free) })
}

func TestUnknownListing(cur realm, t *testing.T) {
	reset()
	uassert.AbortsWithMessage(t, cur, errUnknown, func() { ListingJSON(9) })
	uassert.True(t, strings.Contains(Render(""), "No listings yet"), "empty list")
}
