package app

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type cursor struct {
	Scope string    `json:"s"`
	Time  time.Time `json:"t"`
	ID    string    `json:"i"`
}
type pagination struct {
	Limit  int
	Cursor *cursor
	Scope  string
}

func (a *App) pagination(req *request, extras ...string) (pagination, error) {
	p := pagination{Limit: 20}
	q := req.R.URL.Query()
	allowed := map[string]bool{"limit": true, "cursor": true}
	for _, v := range extras {
		allowed[v] = true
	}
	for key, values := range q {
		if !allowed[key] || len(values) != 1 {
			return p, invalid("/"+key, "invalid", "Parameter query tidak valid.")
		}
	}
	if raw, ok := q["limit"]; ok {
		n, err := strconv.Atoi(raw[0])
		if err != nil || n < 1 || n > 100 {
			return p, invalid("/limit", "out_of_range", "Limit harus antara 1 dan 100.")
		}
		p.Limit = n
	}
	scopeQ := url.Values{}
	for k, v := range q {
		if k != "cursor" && k != "limit" {
			scopeQ[k] = v
		}
	}
	scopeQ.Set("limit", strconv.Itoa(p.Limit))
	p.Scope = digest(req.Session.User.ID + "\n" + req.R.URL.Path + "\n" + scopeQ.Encode())
	if raw, ok := q["cursor"]; ok {
		token := raw[0]
		fail := func() (pagination, error) {
			return p, problem(400, "invalid_cursor", "Cursor tidak valid untuk daftar ini.")
		}
		if len(token) == 0 || len(token) > 2048 {
			return fail()
		}
		body, signature, ok := strings.Cut(token, ".")
		if !ok {
			return fail()
		}
		b, e := base64.RawURLEncoding.DecodeString(body)
		if e != nil {
			return fail()
		}
		sig, e := base64.RawURLEncoding.DecodeString(signature)
		if e != nil {
			return fail()
		}
		mac := hmac.New(sha256.New, a.Config.CursorKey)
		mac.Write(b)
		if !hmac.Equal(sig, mac.Sum(nil)) {
			return fail()
		}
		var c cursor
		if e = json.Unmarshal(b, &c); e != nil || c.Scope != p.Scope || c.ID == "" || len(c.ID) > 128 || c.Time.IsZero() {
			return fail()
		}
		p.Cursor = &c
	}
	return p, nil
}
func pageOf[T any](a *App, p pagination, items []T, key func(T) (time.Time, string)) Page[T] {
	if items == nil {
		items = []T{}
	}
	info := PageInfo{}
	if len(items) > p.Limit {
		items = items[:p.Limit]
		t, id := key(items[len(items)-1])
		b := marshal(cursor{Scope: p.Scope, Time: t, ID: id})
		mac := hmac.New(sha256.New, a.Config.CursorKey)
		mac.Write(b)
		token := base64.RawURLEncoding.EncodeToString(b) + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
		info.HasMore = true
		info.NextCursor = &token
	}
	return Page[T]{Items: items, Page: info}
}
func (p pagination) bounds() (bool, time.Time, string) {
	if p.Cursor == nil {
		return false, time.Unix(0, 0).UTC(), ""
	}
	return true, p.Cursor.Time, p.Cursor.ID
}
