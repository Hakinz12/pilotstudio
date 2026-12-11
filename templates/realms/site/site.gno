// Package site is a small website that lives on chain. The owner writes pages in Markdown; anyone can read
// them at gno.land/r/<owner>/site (the home page) and gno.land/r/<owner>/site:<page>. Only the owner can edit.
// deploy.sh fills in the owner's address, so whoever deploys the realm owns the site.
package site

import (
	"strconv"
	"strings"
)

// ownerAddr is replaced with the deployer's address by deploy.sh. Until then nobody can edit the site.
const ownerAddr = "OWNER_ADDRESS"

const (
	maxSlugLen  = 30
	maxTitleLen = 80
	maxBodyLen  = 2000
	maxNameLen  = 60
	maxPages    = 30
)

// Panic messages, kept as constants so tests and clients can match them.
const (
	errOwner   = "only the site owner can do this"
	errSlug    = "page name must be 1-30 characters: lowercase letters, digits and dashes"
	errTitle   = "title must be 1-80 characters, no control characters"
	errBody    = "text must be at most 2000 characters (no control characters other than line breaks)"
	errName    = "site name must be 1-60 characters, no control characters"
	errUnknown = "unknown page"
	errFull    = "the site already has 30 pages"
)

// Page is one page of the site.
type Page struct {
	slug  string
	title string
	body  string // Markdown, written by the owner
}

var (
	siteName = "My site"
	pages    []*Page
)

// SetSiteName changes the name shown at the top of the home page.
func SetSiteName(cur realm, name string) {
	requireOwner(cur)
	name = strings.TrimSpace(name)
	if name == "" || len(name) > maxNameLen || !cleanLine(name) {
		panic(errName)
	}
	siteName = name
}

// SetPage creates the page called slug or replaces it. The page called "home" is shown on the front page.
func SetPage(cur realm, slug, title, body string) {
	requireOwner(cur)
	if !validSlug(slug) {
		panic(errSlug)
	}
	title = strings.TrimSpace(title)
	if title == "" || len(title) > maxTitleLen || !cleanLine(title) {
		panic(errTitle)
	}
	if len(body) > maxBodyLen || !cleanBody(body) {
		panic(errBody)
	}
	if p := find(slug); p != nil {
		p.title = title
		p.body = body
		return
	}
	if len(pages) >= maxPages {
		panic(errFull)
	}
	pages = append(pages, &Page{slug: slug, title: title, body: body})
}

// DeletePage removes a page.
func DeletePage(cur realm, slug string) {
	requireOwner(cur)
	for i, p := range pages {
		if p.slug == slug {
			pages = append(pages[:i], pages[i+1:]...)
			return
		}
	}
	panic(errUnknown)
}

// PageCount returns how many pages the site has.
func PageCount() int {
	return len(pages)
}

// SiteName returns the site's name.
func SiteName() string {
	return siteName
}

// PagesJSON returns every page as a JSON array: slug, title and the text in "description".
func PagesJSON() string {
	out := "["
	for i, p := range pages {
		if i > 0 {
			out += ","
		}
		out += `{"id":` + strconv.Itoa(i+1) + `,"slug":` + jsonString(p.slug) + `,"title":` + jsonString(p.title) + `,"description":` + jsonString(p.body) + `}`
	}
	return out + "]"
}

// Render shows the site. An empty path is the home page; any other path is a page name.
func Render(path string) string {
	if path == "" {
		out := "# " + escape(siteName) + "\n\n"
		if home := find("home"); home != nil {
			out += home.body + "\n\n"
		}
		if len(pages) == 0 {
			return out + "_No pages yet._\n"
		}
		out += "## Pages\n\n"
		for _, p := range pages {
			if p.slug == "home" {
				continue
			}
			out += "- [" + escape(p.title) + "](:" + p.slug + ")\n"
		}
		return out
	}
	p := find(path)
	if p == nil {
		return "# Page not found\n\n[Back to the home page](:)\n"
	}
	return "# " + escape(p.title) + "\n\n" + p.body + "\n\n---\n\n[Back to " + escape(siteName) + "](:)\n"
}

// ---- internals ----------------------------------------------------------

func requireOwner(cur realm) {
	if cur.Previous().Address().String() != ownerAddr {
		panic(errOwner)
	}
}

func find(slug string) *Page {
	for _, p := range pages {
		if p.slug == slug {
			return p
		}
	}
	return nil
}

func validSlug(s string) bool {
	if s == "" || len(s) > maxSlugLen {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}

// cleanLine rejects control characters (and DEL), so a value can sit on one line and inside JSON.
func cleanLine(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] == 0x7f {
			return false
		}
	}
	return true
}

// cleanBody is like cleanLine but allows line breaks and tabs, which Markdown needs.
func cleanBody(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '\n' || c == '\t' {
			continue
		}
		if c < 0x20 || c == 0x7f {
			return false
		}
	}
	return true
}

// escape stops a title or name from turning into Markdown formatting or links.
func escape(s string) string {
	out := ""
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '\\', '`', '*', '_', '[', ']', '<', '>', '#', '|':
			out += "\\"
		}
		out += s[i : i+1]
	}
	return out
}

// jsonString quotes s as a JSON string, escaping the line breaks and tabs a page body may hold.
func jsonString(s string) string {
	out := `"`
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '"':
			out += `\"`
		case '\\':
			out += `\\`
		case '\n':
			out += `\n`
		case '\t':
			out += `\t`
		default:
			out += s[i : i+1]
		}
	}
	return out + `"`
}
