package site

import (
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
)

var stranger = address("g1dmt3sa5ucvecxuhf3j6ne5r0e3z4x7h6c03xc0")

func reset() {
	siteName = "My site"
	pages = nil
}

func TestOwnerWritesPagesAndTheyRender(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	SetSiteName(cross(cur), "Tavern")
	SetPage(cross(cur), "home", "Welcome", "Hello **travellers**.")
	SetPage(cross(cur), "about", "About us", "We run the tavern.\n\nSecond line.")
	uassert.Equal(t, 2, PageCount())

	home := Render("")
	uassert.True(t, strings.Contains(home, "# Tavern"))
	uassert.True(t, strings.Contains(home, "Hello **travellers**."), "home page body is shown")
	uassert.True(t, strings.Contains(home, "[About us](:about)"), "other pages are linked")
	uassert.False(t, strings.Contains(home, "(:home)"), "home is not listed twice")

	about := Render("about")
	uassert.True(t, strings.Contains(about, "# About us"))
	uassert.True(t, strings.Contains(about, "We run the tavern."))
}

func TestEditingReplacesInPlace(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	SetPage(cross(cur), "about", "About", "one")
	SetPage(cross(cur), "about", "About v2", "two")
	uassert.Equal(t, 1, PageCount())
	uassert.True(t, strings.Contains(Render("about"), "About v2"))
	DeletePage(cross(cur), "about")
	uassert.Equal(t, 0, PageCount())
	uassert.True(t, strings.Contains(Render("about"), "Page not found"))
}

func TestOnlyTheOwnerCanEdit(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(stranger))
	uassert.AbortsWithMessage(t, cur, errOwner, func() { SetPage(cross(cur), "x", "X", "y") })
	uassert.AbortsWithMessage(t, cur, errOwner, func() { SetSiteName(cross(cur), "Mine now") })
	uassert.AbortsWithMessage(t, cur, errOwner, func() { DeletePage(cross(cur), "x") })
	uassert.Equal(t, 0, PageCount())
}

func TestBadInputIsRejected(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	uassert.AbortsWithMessage(t, cur, errSlug, func() { SetPage(cross(cur), "About Us", "t", "b") })
	uassert.AbortsWithMessage(t, cur, errSlug, func() { SetPage(cross(cur), "", "t", "b") })
	uassert.AbortsWithMessage(t, cur, errTitle, func() { SetPage(cross(cur), "a", "", "b") })
	uassert.AbortsWithMessage(t, cur, errTitle, func() { SetPage(cross(cur), "a", "two\nlines", "b") })
	uassert.AbortsWithMessage(t, cur, errBody, func() { SetPage(cross(cur), "a", "t", "bad\x01char") })
	uassert.AbortsWithMessage(t, cur, errBody, func() { SetPage(cross(cur), "a", "t", strings.Repeat("x", maxBodyLen+1)) })
	uassert.AbortsWithMessage(t, cur, errName, func() { SetSiteName(cross(cur), " ") })
	uassert.AbortsWithMessage(t, cur, errUnknown, func() { DeletePage(cross(cur), "nope") })
}

func TestPageLimit(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	for i := 0; i < maxPages; i++ {
		SetPage(cross(cur), "p"+string(rune('a'+i%26))+string(rune('a'+i/26)), "P", "b")
	}
	uassert.Equal(t, maxPages, PageCount())
	uassert.AbortsWithMessage(t, cur, errFull, func() { SetPage(cross(cur), "extra", "P", "b") })
}

func TestJSONEscapesLineBreaksAndQuotes(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	SetPage(cross(cur), "a", `Say "hi"`, "line one\nline two")
	uassert.Equal(t, `[{"id":1,"slug":"a","title":"Say \"hi\"","description":"line one\nline two"}]`, PagesJSON())
}

func TestTitlesCannotInjectMarkdown(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(address(ownerAddr)))
	SetPage(cross(cur), "a", "[x](http://evil)", "b")
	uassert.True(t, strings.Contains(Render(""), `\[x\]`))
}
