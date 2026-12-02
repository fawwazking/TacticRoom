package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5"
)

const testOrigin = "http://localhost:5173"

type envelope struct {
	Data      json.RawMessage `json:"data"`
	Error     APIError        `json:"error"`
	RequestID string          `json:"request_id"`
}
type browser struct {
	base   string
	client *http.Client
	csrf   string
}

func newBrowser(base string) *browser {
	jar, _ := cookiejar.New(nil)
	return &browser{base: base, client: &http.Client{Jar: jar, Timeout: 12 * time.Second}}
}
func (b *browser) call(method, path string, body any) (int, envelope, http.Header, error) {
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(marshal(body))
	}
	req, err := http.NewRequest(method, b.base+"/api/v1"+path, reader)
	if err != nil {
		return 0, envelope{}, nil, err
	}
	if method != "GET" {
		req.Header.Set("Origin", testOrigin)
		req.Header.Set("X-CSRF-Token", b.csrf)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := b.client.Do(req)
	if err != nil {
		return 0, envelope{}, nil, err
	}
	defer resp.Body.Close()
	var e envelope
	if resp.StatusCode != 204 {
		if err = json.NewDecoder(resp.Body).Decode(&e); err != nil {
			return resp.StatusCode, e, resp.Header, err
		}
	}
	return resp.StatusCode, e, resp.Header, nil
}
func call(t *testing.T, b *browser, method, path string, body any, want int) envelope {
	t.Helper()
	status, e, header, err := b.call(method, path, body)
	if err != nil {
		t.Fatal(err)
	}
	if status != want {
		t.Fatalf("%s %s: status=%d want=%d error=%s fields=%+v", method, path, status, want, e.Error.Code, e.Error.Fields)
	}
	if header.Get("X-Request-ID") == "" || header.Get("Cache-Control") != "no-store" {
		t.Fatal("missing response headers")
	}
	if want != 204 && e.RequestID != header.Get("X-Request-ID") {
		t.Fatal("request id mismatch")
	}
	return e
}
func decode[T any](t *testing.T, e envelope) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(e.Data, &v); err != nil {
		t.Fatal(err)
	}
	return v
}
func boot(t *testing.T, b *browser) {
	t.Helper()
	v := decode[struct {
		CSRF string `json:"csrf_token"`
	}](t, call(t, b, "GET", "/auth/csrf", nil, 200))
	b.csrf = v.CSRF
}
func loginAs(t *testing.T, b *browser, email string) {
	t.Helper()
	boot(t, b)
	e := call(t, b, "POST", "/auth/login", map[string]any{"email": email, "password": "Integration demo password 123"}, 200)
	b.csrf = decode[struct {
		CSRF string `json:"csrf_token"`
	}](t, e).CSRF
}

type captured struct {
	Schema  string `json:"schema"`
	Payload any    `json:"payload"`
}

func testDB(t *testing.T) *DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set: PostgreSQL integration tests not run")
	}
	ctx := context.Background()
	admin, err := OpenDB(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "tacticroom_test_" + strings.ReplaceAll(newID(), "-", "")
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err = admin.Pool.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	db, err := OpenDB(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.Pool.Close()
		_, _ = admin.Pool.Exec(ctx, "DROP SCHEMA "+quoted+" CASCADE")
		admin.Pool.Close()
	})
	if err = Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err = Migrate(ctx, db); err != nil {
		t.Fatalf("migration rerun: %v", err)
	}
	return db
}
func testServer(t *testing.T, db *DB) *httptest.Server {
	t.Helper()
	a, err := New(db, Config{Origins: []string{testOrigin}, CursorKey: []byte("test-only-cursor-key-0123456789abcdef"), PollInterval: 20 * time.Millisecond}, log.New(io.Discard, "", 0))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewUnstartedServer(a.Handler())
	server.Config.ReadHeaderTimeout = 5 * time.Second
	server.Config.ReadTimeout = 15 * time.Second
	server.Config.WriteTimeout = 15 * time.Second
	server.Config.IdleTimeout = 60 * time.Second
	server.Start()
	t.Cleanup(server.Close)
	return server
}

type socketClient struct {
	conn   *websocket.Conn
	events chan Event
	closed chan error
}

func connect(t *testing.T, b *browser, team, tactic string) *socketClient {
	t.Helper()
	u, _ := url.Parse(b.base)
	headers := http.Header{"Origin": []string{testOrigin}}
	for _, c := range b.client.Jar.Cookies(u) {
		headers.Add("Cookie", c.String())
	}
	conn, resp, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(b.base, "http")+"/api/v1/ws/teams/"+team+"/tactics/"+tactic, headers)
	if err != nil {
		if resp != nil {
			t.Fatalf("WS upgrade %d", resp.StatusCode)
		}
		t.Fatal(err)
	}
	client := &socketClient{conn: conn, events: make(chan Event, 512), closed: make(chan error, 1)}
	t.Cleanup(func() { conn.Close() })
	go func() {
		var seq int64
		for {
			var e Event
			if err := conn.ReadJSON(&e); err != nil {
				client.closed <- err
				return
			}
			if e.Sequence != seq+1 {
				client.closed <- fmt.Errorf("sequence gap %d -> %d", seq, e.Sequence)
				return
			}
			seq = e.Sequence
			client.events <- e
		}
	}()
	return client
}
func next(t *testing.T, s *socketClient, kind string) Event {
	t.Helper()
	timer := time.NewTimer(4 * time.Second)
	defer timer.Stop()
	for {
		select {
		case e := <-s.events:
			if e.Type == kind {
				return e
			}
			if e.Type != "presence.changed" {
				t.Fatalf("unexpected event %s waiting for %s", e.Type, kind)
			}
		case err := <-s.closed:
			t.Fatalf("socket closed waiting for %s: %v", kind, err)
		case <-timer.C:
			t.Fatalf("no %s event", kind)
		}
	}
}
func closeCode(t *testing.T, s *socketClient, want int) {
	t.Helper()
	select {
	case err := <-s.closed:
		var code int
		if e, ok := err.(*websocket.CloseError); ok {
			code = e.Code
		}
		if code != want {
			t.Fatalf("close=%d want=%d err=%v", code, want, err)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("socket not closed")
	}
}
func createTacticFor(t *testing.T, b *browser, team, title string) Tactic {
	t.Helper()
	v := decode[TacticMutation](t, call(t, b, "POST", "/teams/"+team+"/tactics", map[string]any{"title": title, "phase": "attacking", "formation": "4-3-3", "client_mutation_id": newID()}, 201))
	return v.Tactic
}
func share(t *testing.T, b *browser, tactic Tactic) Tactic {
	t.Helper()
	return decode[TacticMutation](t, call(t, b, "POST", "/tactics/"+tactic.ID+"/share", map[string]any{"base_version": tactic.Version, "client_mutation_id": newID()}, 200)).Tactic
}
func TestPostgreSQLMVP(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	if err := CheckMigrations(ctx, db); err != nil {
		t.Fatal(err)
	}
	hash, err := hashPassword("Integration demo password 123")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"owner", "player", "outsider"} {
		_, err = db.Pool.Exec(ctx, "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4)", name, "Demo "+name, name+"@example.test", hash)
		if err != nil {
			t.Fatal(err)
		}
	}
	server := testServer(t, db)
	owner := newBrowser(server.URL)
	player := newBrowser(server.URL)
	outsider := newBrowser(server.URL)
	loginAs(t, owner, "owner@example.test")
	loginAs(t, player, "player@example.test")
	loginAs(t, outsider, "outsider@example.test")
	captures := []captured{}
	capture := func(schema string, e envelope) {
		captures = append(captures, captured{Schema: schema, Payload: map[string]any{"data": json.RawMessage(e.Data), "request_id": e.RequestID}})
	}
	var team TeamMembership
	var tactic Tactic
	var membershipID string
	t.Run("sessions_csrf_and_rotation", func(t *testing.T) {
		anon := newBrowser(server.URL)
		call(t, anon, "GET", "/auth/me", nil, 401)
		call(t, anon, "POST", "/auth/login", map[string]any{"email": "owner@example.test", "password": "x"}, 403)
		boot(t, anon)
		old := anon.csrf
		bad := call(t, anon, "POST", "/auth/login", map[string]any{"email": "owner@example.test", "password": "wrong"}, 401)
		if bad.Error.Code != "invalid_credentials" {
			t.Fatal("credential disclosure")
		}
		e := call(t, anon, "POST", "/auth/register", map[string]any{"name": "Pemain Baru", "email": " NEW@example.test ", "password": "Integration demo password 123"}, 201)
		v := decode[struct {
			User User   `json:"user"`
			CSRF string `json:"csrf_token"`
		}](t, e)
		if v.CSRF == old || v.User.Email != "new@example.test" {
			t.Fatal("session rotation/normalization")
		}
		call(t, anon, "POST", "/teams", map[string]any{"name": "test"}, 403)
		anon.csrf = v.CSRF
		call(t, anon, "GET", "/auth/me", nil, 200)
		u, _ := url.Parse(server.URL)
		cookies := anon.client.Jar.Cookies(u)
		if len(cookies) != 1 {
			t.Fatal("cookie not set")
		}
		req, _ := http.NewRequest("POST", server.URL+"/api/v1/teams", bytes.NewReader(marshal(map[string]string{"name": "test"})))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CSRF-Token", anon.csrf)
		resp, err := anon.client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 403 {
			t.Fatal("missing Origin accepted")
		}
		call(t, anon, "POST", "/auth/logout", nil, 204)
		call(t, anon, "GET", "/auth/me", nil, 401)
	})
	t.Run("teams_and_invitation_single_use", func(t *testing.T) {
		e := call(t, owner, "POST", "/teams", map[string]any{"name": "Garuda Muda FC"}, 201)
		team = decode[TeamMembership](t, e)
		capture("TeamMembershipResponse", e)
		capture("TeamsPageResponse", call(t, owner, "GET", "/teams", nil, 200))
		call(t, owner, "GET", "/teams/"+team.Team.ID, nil, 200)
		call(t, player, "GET", "/teams/"+team.Team.ID, nil, 404)
		type created struct {
			Invitation Invitation `json:"invitation"`
			Token      string     `json:"token"`
		}
		inv := decode[created](t, call(t, owner, "POST", "/teams/"+team.Team.ID+"/invitations", nil, 201))
		if len(inv.Token) < 43 || inv.Invitation.ExpiresAt.Sub(inv.Invitation.CreatedAt) != 168*time.Hour {
			t.Fatal("token entropy/expiry contract")
		}
		var stored string
		if err := db.Pool.QueryRow(ctx, "SELECT token_hash FROM invitations WHERE id=$1", inv.Invitation.ID).Scan(&stored); err != nil || stored == inv.Token {
			t.Fatal("raw invitation token stored")
		}
		call(t, player, "POST", "/invitations/preview", map[string]string{"token": inv.Token}, 200)
		accepted := decode[struct {
			Membership Membership `json:"membership"`
		}](t, call(t, player, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 200))
		membershipID = accepted.Membership.ID
		call(t, player, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 410)
		call(t, outsider, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 410)
		call(t, player, "POST", "/teams/"+team.Team.ID+"/invitations", nil, 403)
		capture("InvitationsPageResponse", call(t, owner, "GET", "/teams/"+team.Team.ID+"/invitations", nil, 200))
		call(t, player, "GET", "/teams/"+team.Team.ID+"/invitations", nil, 403)
		inv = decode[created](t, call(t, owner, "POST", "/teams/"+team.Team.ID+"/invitations", nil, 201))
		e = call(t, player, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 409)
		if e.Error.Code != "already_member" {
			t.Fatal(e.Error.Code)
		}
		call(t, owner, "DELETE", "/teams/"+team.Team.ID+"/invitations/"+inv.Invitation.ID, nil, 204)
		call(t, owner, "DELETE", "/teams/"+team.Team.ID+"/invitations/"+inv.Invitation.ID, nil, 204)
		e = call(t, outsider, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 410)
		if e.Error.Code != "invitation_revoked" {
			t.Fatal(e.Error.Code)
		}
		inv = decode[created](t, call(t, owner, "POST", "/teams/"+team.Team.ID+"/invitations", nil, 201))
		createdAt := time.Now().UTC().Add(-8 * 24 * time.Hour)
		_, err := db.Pool.Exec(ctx, "UPDATE invitations SET created_at=$2,expires_at=$3 WHERE id=$1", inv.Invitation.ID, createdAt, createdAt.Add(168*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		e = call(t, outsider, "POST", "/invitations/accept", map[string]string{"token": inv.Token}, 410)
		if e.Error.Code != "invitation_expired" {
			t.Fatal(e.Error.Code)
		}
		call(t, owner, "DELETE", "/teams/"+team.Team.ID+"/members/"+team.Membership.ID, nil, 403)
		members := call(t, player, "GET", "/teams/"+team.Team.ID+"/members", nil, 200)
		capture("MembersPageResponse", members)
		if bytes.Contains(members.Data, []byte("email")) {
			t.Fatal("member email leak")
		}
	})
	t.Run("draft_visibility_atomic_versions_and_share", func(t *testing.T) {
		tactic = createTacticFor(t, owner, team.Team.ID, "Build up dari belakang")
		if tactic.Version != 1 || len(tactic.Players) != 11 || tactic.Status != "draft" || len(tactic.Arrows) != 0 {
			t.Fatal("create defaults")
		}
		call(t, player, "GET", "/tactics/"+tactic.ID, nil, 404)
		call(t, outsider, "GET", "/tactics/"+tactic.ID, nil, 404)
		p := decode[Page[Tactic]](t, call(t, player, "GET", "/teams/"+team.Team.ID+"/tactics?status=draft", nil, 200))
		if len(p.Items) != 0 {
			t.Fatal("draft listed for player")
		}
		tactic = share(t, owner, tactic)
		if tactic.Version != 2 || tactic.SharedAt == nil {
			t.Fatal("share version")
		}
		call(t, player, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 2, "client_mutation_id": newID(), "title": "forbidden"}, 403)
		e := call(t, player, "GET", "/tactics/"+tactic.ID, nil, 200)
		capture("TacticResponse", e)
		invalidPlayers := append([]Player(nil), tactic.Players...)
		invalidPlayers[0].X = 101
		call(t, owner, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 2, "client_mutation_id": newID(), "players": invalidPlayers}, 422)
		call(t, owner, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 2, "client_mutation_id": newID(), "formation": "4-4-2"}, 422)
		positions := append([]Player(nil), tactic.Players...)
		positions[6].X = 43.125
		e = call(t, owner, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 2, "client_mutation_id": newID(), "players": positions, "instructions": "Instruksi tersimpan atomik"}, 200)
		capture("TacticMutationResponse", e)
		tactic = decode[TacticMutation](t, e).Tactic
		if tactic.Version != 3 || tactic.Players[6].X != 43.13 {
			t.Fatal("canonical save")
		}
		statuses := make(chan int, 2)
		var wg sync.WaitGroup
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				status, _, _, err := owner.call("PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 3, "client_mutation_id": newID(), "title": fmt.Sprintf("Build up versi %d", i)})
				if err != nil {
					statuses <- 0
				} else {
					statuses <- status
				}
			}(i)
		}
		wg.Wait()
		close(statuses)
		got := []int{}
		for status := range statuses {
			got = append(got, status)
		}
		sort.Ints(got)
		if fmt.Sprint(got) != "[200 409]" {
			t.Fatal(got)
		}
		e = call(t, owner, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": 3, "client_mutation_id": newID(), "title": "stale"}, 409)
		captures = append(captures, captured{Schema: "VersionConflict", Payload: map[string]any{"error": e.Error, "request_id": e.RequestID}})
		tactic = decode[Tactic](t, call(t, owner, "GET", "/tactics/"+tactic.ID, nil, 200))
		if tactic.Version != 4 || tactic.Instructions != "Instruksi tersimpan atomik" {
			t.Fatal("stale overwrite")
		}
		last := tactic.LastMutationID
		key := newID()
		noop := decode[TacticMutation](t, call(t, owner, "POST", "/tactics/"+tactic.ID+"/share", map[string]any{"base_version": 4, "client_mutation_id": key}, 200))
		if noop.Tactic.Version != 4 || noop.Tactic.LastMutationID != last || noop.ClientMutationID != key {
			t.Fatal("share no-op")
		}
	})
	t.Run("comment_idempotency_tombstone_and_permissions", func(t *testing.T) {
		key := newID()
		body := map[string]string{"body": "  Komentar yang sama  ", "client_request_id": key}
		type result struct {
			Comment  Comment `json:"comment"`
			Replayed bool    `json:"replayed"`
		}
		var first result
		statuses := make(chan int, 2)
		results := make(chan result, 2)
		var wg sync.WaitGroup
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				status, e, _, err := player.call("POST", "/tactics/"+tactic.ID+"/comments", body)
				if err != nil {
					statuses <- 0
					return
				}
				var v result
				_ = json.Unmarshal(e.Data, &v)
				statuses <- status
				results <- v
			}()
		}
		wg.Wait()
		close(statuses)
		close(results)
		got := []int{}
		for status := range statuses {
			got = append(got, status)
		}
		sort.Ints(got)
		if fmt.Sprint(got) != "[200 201]" {
			t.Fatal(got)
		}
		for v := range results {
			if first.Comment.ID != "" && first.Comment.ID != v.Comment.ID {
				t.Fatal("duplicate comments")
			}
			first = v
		}
		if first.Comment.Body != "Komentar yang sama" {
			t.Fatal("body normalization")
		}
		e := call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", body, 200)
		capture("CommentCreatedResponse", e)
		call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", map[string]string{"body": "different", "client_request_id": key}, 409)
		call(t, outsider, "POST", "/tactics/"+tactic.ID+"/comments", body, 404)
		call(t, owner, "DELETE", "/tactics/"+tactic.ID+"/comments/"+first.Comment.ID, nil, 403)
		call(t, player, "DELETE", "/tactics/"+tactic.ID+"/comments/"+first.Comment.ID, nil, 204)
		call(t, player, "DELETE", "/tactics/"+tactic.ID+"/comments/"+first.Comment.ID, nil, 204)
		e = call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", body, 409)
		if e.Error.Code != "comment_deleted" {
			t.Fatal("deleted comment revived")
		}
		call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", map[string]string{"body": " \n\t ", "client_request_id": newID()}, 422)
		var count, version int
		if err := db.Pool.QueryRow(ctx, "SELECT count(*) FROM comments WHERE tactic_id=$1 AND author_id='player' AND client_request_id=$2", tactic.ID, key).Scan(&count); err != nil || count != 1 {
			t.Fatal("uniqueness")
		}
		_ = db.Pool.QueryRow(ctx, "SELECT version FROM tactics WHERE id=$1", tactic.ID).Scan(&version)
		if version != tactic.Version {
			t.Fatal("comments changed tactic version")
		}
	})
	t.Run("pagination_filter_and_cursor_context", func(t *testing.T) {
		for i := 0; i < 5; i++ {
			call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", map[string]string{"body": fmt.Sprintf("Komentar %d", i), "client_request_id": newID()}, 201)
		}
		path := "/tactics/" + tactic.ID + "/comments?limit=2"
		e := call(t, player, "GET", path, nil, 200)
		capture("CommentsPageResponse", e)
		p := decode[Page[Comment]](t, e)
		if !p.Page.HasMore || p.Page.NextCursor == nil {
			t.Fatal("missing next cursor")
		}
		call(t, player, "GET", path+"&cursor="+url.QueryEscape(*p.Page.NextCursor)+"x", nil, 400)
		call(t, player, "GET", "/tactics/"+tactic.ID+"/comments?limit=3&cursor="+url.QueryEscape(*p.Page.NextCursor), nil, 400)
		seen := map[string]bool{}
		for {
			for _, c := range p.Items {
				if seen[c.ID] {
					t.Fatal("duplicate page item")
				}
				seen[c.ID] = true
			}
			if !p.Page.HasMore {
				if p.Page.NextCursor != nil {
					t.Fatal("terminal cursor")
				}
				break
			}
			p = decode[Page[Comment]](t, call(t, player, "GET", path+"&cursor="+url.QueryEscape(*p.Page.NextCursor), nil, 200))
		}
		if len(seen) != 5 {
			t.Fatal(len(seen))
		}
		call(t, player, "GET", path+"&limit=0", nil, 422)
		call(t, owner, "GET", "/teams/"+team.Team.ID+"/tactics?status=public", nil, 422)
		createTacticFor(t, owner, team.Team.ID, "literal 100% judul")
		found := decode[Page[Tactic]](t, call(t, owner, "GET", "/teams/"+team.Team.ID+"/tactics?q=%25", nil, 200))
		if len(found.Items) != 1 {
			t.Fatal("search treated literal percent as wildcard")
		}
	})
	t.Run("websocket_snapshot_commit_reconnect_presence_and_revocation", func(t *testing.T) {
		second := testServer(t, db)
		ownerSecond := &browser{base: second.URL, client: owner.client, csrf: owner.csrf}
		viewer := connect(t, player, team.Team.ID, tactic.ID)
		snapshot := next(t, viewer, "snapshot")
		if snapshot.Sequence != 1 || snapshot.Version != tactic.Version {
			t.Fatal("initial snapshot")
		}
		captures = append(captures, captured{Schema: "SnapshotEvent", Payload: snapshot})
		// A failed transaction must never be visible, even if its outbox row was inserted.
		tx, err := db.Begin(ctx, true)
		if err != nil {
			t.Fatal(err)
		}
		candidate := tactic
		candidate.Version++
		candidate.Title = "Rolled back"
		candidate.LastMutationID = newID()
		candidate.UpdatedAt = time.Now().UTC()
		candidate, err = saveTactic(ctx, tx, candidate)
		if err != nil {
			t.Fatal(err)
		}
		if err = appendEvent(ctx, tx, candidate, "tactic.updated", TacticMutation{candidate, candidate.LastMutationID}); err != nil {
			t.Fatal(err)
		}
		time.Sleep(100 * time.Millisecond)
		select {
		case e := <-viewer.events:
			if e.Type == "tactic.updated" {
				t.Fatal("uncommitted event")
			}
		default:
		}
		_ = tx.Rollback(ctx)
		key := newID()
		e := call(t, ownerSecond, "PATCH", "/tactics/"+tactic.ID, map[string]any{"base_version": tactic.Version, "client_mutation_id": key, "title": "Committed across instances"}, 200)
		tactic = decode[TacticMutation](t, e).Tactic
		updated := next(t, viewer, "tactic.updated")
		if updated.Version != tactic.Version {
			t.Fatal("broadcast version")
		}
		captures = append(captures, captured{Schema: "TacticUpdatedEvent", Payload: updated})
		if string(marshal(updated.Payload)) != string(e.Data) {
			var a, b any
			_ = json.Unmarshal(marshal(updated.Payload), &a)
			_ = json.Unmarshal(e.Data, &b)
			if !bytes.Equal(marshal(a), marshal(b)) {
				t.Fatal("response/event mismatch")
			}
		}
		ownerSocket := connect(t, owner, team.Team.ID, tactic.ID)
		next(t, ownerSocket, "snapshot")
		if err := ownerSocket.conn.WriteJSON(map[string]any{"type": "presence.set", "payload": map[string]bool{"is_editing": true}}); err != nil {
			t.Fatal(err)
		}
		presence := next(t, viewer, "presence.changed")
		deadline := time.Now().Add(3 * time.Second)
		for !bytes.Contains(marshal(presence.Payload), []byte(`"is_editing":true`)) {
			if time.Now().After(deadline) {
				t.Fatal("editing presence missing")
			}
			presence = next(t, viewer, "presence.changed")
		}
		viewer.conn.Close()
		viewer = connect(t, player, team.Team.ID, tactic.ID)
		snap := next(t, viewer, "snapshot")
		if snap.Sequence != 1 || snap.Version != tactic.Version {
			t.Fatal("reconnect did not reset snapshot")
		}
		// Commit an update and revoke membership atomically; queued data must lose to denial.
		tx, err = db.Begin(ctx, true)
		if err != nil {
			t.Fatal(err)
		}
		candidate = tactic
		candidate.Version++
		candidate.LastMutationID = newID()
		candidate.UpdatedAt = time.Now().UTC()
		candidate, err = saveTactic(ctx, tx, candidate)
		if err != nil {
			t.Fatal(err)
		}
		if err = appendEvent(ctx, tx, candidate, "tactic.updated", TacticMutation{candidate, candidate.LastMutationID}); err != nil {
			t.Fatal(err)
		}
		_, err = tx.Exec(ctx, "DELETE FROM memberships WHERE id=$1", membershipID)
		if err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		revoked := next(t, viewer, "access.revoked")
		captures = append(captures, captured{Schema: "AccessRevokedEvent", Payload: revoked})
		closeCode(t, viewer, 4403)
		call(t, player, "GET", "/tactics/"+tactic.ID, nil, 404)
		call(t, player, "POST", "/tactics/"+tactic.ID+"/comments", map[string]string{"body": "no access", "client_request_id": newID()}, 404)
		// Session-wide logout revokes owner sockets as well, independent of tactic events.
		next(t, ownerSocket, "tactic.updated") // The owner retained permission for the committed update.
		call(t, ownerSecond, "POST", "/auth/logout", nil, 204)
		next(t, ownerSocket, "access.revoked")
		closeCode(t, ownerSocket, 4401)
	})
	if dest := os.Getenv("CONTRACT_CAPTURE_PATH"); dest != "" {
		if err := os.MkdirAll(filepath.Dir(dest), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(dest, marshal(captures), 0600); err != nil {
			t.Fatal(err)
		}
	}
}
