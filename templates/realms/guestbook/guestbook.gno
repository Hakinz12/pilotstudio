// Package guestbook is a tiny public guestbook. Anyone can sign it with a name and a message;
// the newest entries are shown first. No funds are involved.
package guestbook

import (
	"strconv"
	"strings"
)

const (
	maxNameLen    = 40
	maxMessageLen = 280
	listLimit     = 20
)

// Panic messages, kept as constants so tests and clients can match them.
const (
	errName    = "name must be 1-40 characters, no control characters"
	errMessage = "message must be 1-280 characters, no control characters"
)

// Entry is one signed message.
type Entry struct {
	id      int
	author  address
	name    string
	message string
}

// entries[i] has id i+1.
var entries []*Entry

// Sign adds a message to the guestbook and returns its id.
func Sign(cur realm, name, message string) int {
	name = strings.TrimSpace(name)
	message = strings.TrimSpace(message)
	if name == "" || len(name) > maxNameLen || !clean(name) {
		panic(errName)
	}
	if message == "" || len(message) > maxMessageLen || !clean(message) {
		panic(errMessage)
	}
	id := len(entries) + 1
	entries = append(entries, &Entry{id: id, author: cur.Previous().Address(), name: name, message: message})
	return id
}

// EntryCount returns how many messages have been signed.
func EntryCount() int {
	return len(entries)
}

// LatestJSON returns the newest messages (up to 20) as a JSON array.
func LatestJSON() string {
	out := "["
	shown := 0
	for i := len(entries) - 1; i >= 0 && shown < listLimit; i-- {
		if shown > 0 {
			out += ","
		}
		e := entries[i]
		out += `{"id":` + strconv.Itoa(e.id) + `,"author":` + quote(e.author.String()) + `,"name":` + quote(e.name) + `,"message":` + quote(e.message) + `}`
		shown++
	}
	return out + "]"
}

// Render shows the guestbook, newest first.
func Render(_ string) string {
	out := "# Guestbook\n\n" + strconv.Itoa(len(entries)) + " message(s).\n\n"
	shown := 0
	for i := len(entries) - 1; i >= 0 && shown < listLimit; i-- {
		e := entries[i]
		out += "**" + escape(e.name) + "**: " + escape(e.message) + "\n\n"
		shown++
	}
	return out
}

// ---- internals ----------------------------------------------------------

func clean(s string) bool {
	for _, r := range s {
		if r < 32 || r == 127 {
			return false
		}
	}
	return true
}

// escape stops user text from becoming markdown formatting or links.
func escape(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch r {
		case '\\', '`', '*', '_', '[', ']', '<', '>', '#', '|':
			b.WriteRune('\\')
		}
		b.WriteRune(r)
	}
	return b.String()
}

func quote(s string) string {
	var b strings.Builder
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		default:
			b.WriteRune(r)
		}
	}
	b.WriteByte('"')
	return b.String()
}
