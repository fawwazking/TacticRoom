package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type invitationCreated struct {
	Invitation Invitation `json:"invitation"`
	Token      string     `json:"token"`
}

func demoTest(t *testing.T) (*DB, *browser, *browser) {
	t.Helper()
	db := testDB(t)
	if err := SeedDemo(context.Background(), db, "Integration demo password 123", "Integration demo password 123"); err != nil {
		t.Fatal(err)
	}
	if err := SeedDemo(context.Background(), db, "Integration demo password 123", "Integration demo password 123"); err != nil {
		t.Fatal("seed rerun", err)
	}
	server := testServer(t, db)
	owner, player := newBrowser(server.URL), newBrowser(server.URL)
	loginAs(t, owner, "owner@example.test")
	loginAs(t, player, "player@example.test")
	return db, owner, player
}
func TestInvitationConcurrencyAndCapacity(t *testing.T) {
	db, owner, _ := demoTest(t)
	ctx := context.Background()
	var hash string
	if err := db.Pool.QueryRow(ctx, "SELECT password_hash FROM users WHERE id='demo-owner'").Scan(&hash); err != nil {
		t.Fatal(err)
	}
	racers := []*browser{}
	for i := 0; i < 4; i++ {
		name := fmt.Sprintf("racer-%d", i)
		if _, err := db.Pool.Exec(ctx, "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4)", name, "Demo "+name, name+"@example.test", hash); err != nil {
			t.Fatal(err)
		}
		b := newBrowser(owner.base)
		loginAs(t, b, name+"@example.test")
		racers = append(racers, b)
	}
	invite := func() invitationCreated {
		return decode[invitationCreated](t, call(t, owner, "POST", "/teams/demo-team/invitations", nil, 201))
	}
	race := func(bs []*browser, tokens []string) []int {
		var wg sync.WaitGroup
		results := make(chan int, len(bs))
		for i, b := range bs {
			wg.Add(1)
			go func(i int, b *browser) {
				defer wg.Done()
				status, _, _, err := b.call("POST", "/invitations/accept", map[string]string{"token": tokens[i]})
				if err != nil {
					results <- 0
				} else {
					results <- status
				}
			}(i, b)
		}
		wg.Wait()
		close(results)
		statuses := []int{}
		for status := range results {
			statuses = append(statuses, status)
		}
		sort.Ints(statuses)
		return statuses
	}
	one := invite()
	if got := race(racers[:2], []string{one.Token, one.Token}); fmt.Sprint(got) != "[200 410]" {
		t.Fatal("single use race", got)
	}
	// There are now 3 members. Fill 26 more slots; two different pending invites
	// must not both claim the final available slot.
	tx, err := db.Begin(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 26; i++ {
		uid := fmt.Sprintf("filler-%d", i)
		if _, err = tx.Exec(ctx, "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4)", uid, "Demo "+uid, uid+"@example.test", hash); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO memberships(id,team_id,user_id,role,joined_at) VALUES($1,'demo-team',$2,'player',$3)", newID(), uid, time.Now().UTC()); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	a, b := invite(), invite()
	if got := race(racers[2:], []string{a.Token, b.Token}); fmt.Sprint(got) != "[200 409]" {
		t.Fatal("capacity race", got)
	}
	var count, accepted int
	if err = db.Pool.QueryRow(ctx, "SELECT count(*) FROM memberships WHERE team_id='demo-team'").Scan(&count); err != nil || count != 30 {
		t.Fatal("capacity exceeded", count, err)
	}
	if err = db.Pool.QueryRow(ctx, "SELECT count(*) FROM invitations WHERE id IN ($1,$2) AND accepted_by IS NOT NULL", a.Invitation.ID, b.Invitation.ID).Scan(&accepted); err != nil || accepted != 1 {
		t.Fatal("failed accept consumed token", accepted, err)
	}
	call(t, owner, "POST", "/teams/demo-team/invitations", nil, 409)
}
func dialStatus(t *testing.T, b *browser, team, tactic, origin string, want int) {
	t.Helper()
	u, _ := url.Parse(b.base)
	headers := http.Header{}
	if origin != "" {
		headers.Set("Origin", origin)
	}
	for _, cookie := range b.client.Jar.Cookies(u) {
		headers.Add("Cookie", cookie.String())
	}
	conn, resp, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(b.base, "http")+"/api/v1/ws/teams/"+team+"/tactics/"+tactic, headers)
	if conn != nil {
		conn.Close()
	}
	if err == nil || resp == nil || resp.StatusCode != want {
		t.Fatalf("WS denial status want=%d response=%v err=%v", want, resp, err)
	}
	resp.Body.Close()
}
func TestWebSocketSecurityLifecycleAndComments(t *testing.T) {
	db, owner, player := demoTest(t)
	ctx := context.Background()
	anon := newBrowser(owner.base)
	dialStatus(t, anon, "demo-team", "demo-shared-tactic", testOrigin, 401)
	dialStatus(t, player, "demo-team", "demo-shared-tactic", "https://evil.example.test", 403)
	dialStatus(t, player, "demo-team", "demo-draft-tactic", testOrigin, 404)
	dialStatus(t, player, "wrong-team", "demo-shared-tactic", testOrigin, 404)
	// The same account can own one team while remaining read-only in another.
	ownTeam := decode[TeamMembership](t, call(t, player, "POST", "/teams", map[string]string{"name": "Tim Pemain"}, 201))
	call(t, player, "PATCH", "/tactics/demo-shared-tactic", map[string]any{"base_version": 1, "client_mutation_id": newID(), "title": "forbidden"}, 403)
	viewer := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, viewer, "snapshot")
	ownerSocket := connect(t, owner, "demo-team", "demo-shared-tactic")
	next(t, ownerSocket, "snapshot")
	key := newID()
	e := call(t, player, "POST", "/tactics/demo-shared-tactic/comments", map[string]string{"body": "Komentar realtime", "client_request_id": key}, 201)
	created := next(t, ownerSocket, "comment.created")
	if created.Version != 1 {
		t.Fatal("comment changed version")
	}
	var response struct {
		Comment Comment `json:"comment"`
	}
	_ = json.Unmarshal(e.Data, &response)
	call(t, player, "POST", "/tactics/demo-shared-tactic/comments", map[string]string{"body": "Komentar realtime", "client_request_id": key}, 200)
	var count int
	_ = db.Pool.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE tactic_id='demo-shared-tactic' AND event_type='comment.created'").Scan(&count)
	if count != 1 {
		t.Fatal("duplicate broadcast", count)
	}
	call(t, player, "DELETE", "/tactics/demo-shared-tactic/comments/"+response.Comment.ID, nil, 204)
	next(t, ownerSocket, "comment.deleted")
	next(t, viewer, "comment.created")
	next(t, viewer, "comment.deleted")
	second := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, second, "snapshot")
	third := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, third, "snapshot")
	dialStatus(t, player, "demo-team", "demo-shared-tactic", testOrigin, 429)
	if err := viewer.conn.WriteJSON(map[string]any{"type": "presence.set", "payload": map[string]bool{"is_editing": true}}); err != nil {
		t.Fatal(err)
	}
	closeCode(t, viewer, 4403)
	call(t, player, "POST", "/auth/logout", nil, 204)
	next(t, second, "access.revoked")
	closeCode(t, second, 4401)
	next(t, third, "access.revoked")
	closeCode(t, third, 4401)
	loginAs(t, player, "player@example.test")
	expiring := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, expiring, "snapshot")
	tx, err := db.Begin(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "UPDATE sessions SET expires_at=$1 WHERE user_id='demo-player' AND revoked_at IS NULL", time.Now().UTC().Add(100*time.Millisecond)); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	event := next(t, expiring, "access.revoked")
	if !strings.Contains(string(marshal(event.Payload)), "session_expired") {
		t.Fatal("expiry reason")
	}
	closeCode(t, expiring, 4401)
	loginAs(t, player, "player@example.test")
	removed := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, removed, "snapshot")
	secondServer := testServer(t, db)
	otherInstance := &browser{base: secondServer.URL, client: owner.client, csrf: owner.csrf}
	call(t, otherInstance, "DELETE", "/teams/demo-team/members/demo-player-membership", nil, 204)
	next(t, removed, "access.revoked")
	closeCode(t, removed, 4403)
	call(t, player, "GET", "/tactics/demo-shared-tactic", nil, 404)
	call(t, player, "GET", "/teams/"+ownTeam.Team.ID, nil, 200)
	call(t, otherInstance, "DELETE", "/teams/demo-team/members/demo-player-membership", nil, 204)
}
func TestRealtimeHundredCommittedUpdates(t *testing.T) {
	db, owner, player := demoTest(t)
	s := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, s, "snapshot")
	latency := []time.Duration{}
	version := 1
	for i := 0; i < 100; i++ {
		key := newID()
		e := call(t, owner, "PATCH", "/tactics/demo-shared-tactic", map[string]any{"base_version": version, "client_mutation_id": key, "instructions": fmt.Sprintf("Pembaruan demo %d", i)}, 200)
		v := decode[TacticMutation](t, e)
		version = v.Tactic.Version
		event := next(t, s, "tactic.updated")
		if event.Version != version {
			t.Fatal("lost/reordered event")
		}
		latency = append(latency, time.Since(event.ServerTimestamp))
	}
	sort.Slice(latency, func(i, j int) bool { return latency[i] < latency[j] })
	t.Logf("100 HTTP->PostgreSQL->WS updates, loopback Go clients, poll=20ms: p95=%s max=%s (not a two-browser benchmark)", latency[94], latency[99])
	var stored int
	if err := db.Pool.QueryRow(context.Background(), "SELECT version FROM tactics WHERE id='demo-shared-tactic'").Scan(&stored); err != nil || stored != 101 {
		t.Fatal("persistence mismatch", stored, err)
	}
}
func TestWebSocketHeartbeatSurvivesHTTPTimeout(t *testing.T) {
	if testing.Short() {
		t.Skip("26 second heartbeat integration check")
	}
	_, owner, player := demoTest(t)
	s := connect(t, player, "demo-team", "demo-shared-tactic")
	next(t, s, "snapshot")
	select {
	case err := <-s.closed:
		t.Fatal("premature close before protocol ping", err)
	case <-time.After(26 * time.Second):
	}
	call(t, owner, "PATCH", "/tactics/demo-shared-tactic", map[string]any{"base_version": 1, "client_mutation_id": newID(), "title": "Sesudah heartbeat"}, 200)
	next(t, s, "tactic.updated")
}
func TestRateLimitAndCookieAttributes(t *testing.T) {
	_, owner, _ := demoTest(t)
	anon := newBrowser(owner.base)
	status, e, header, err := anon.call("GET", "/auth/csrf", nil)
	if err != nil || status != 200 {
		t.Fatal(err)
	}
	cookie := header.Get("Set-Cookie")
	for _, want := range []string{"HttpOnly", "SameSite=Lax", "Path=/"} {
		if !strings.Contains(cookie, want) {
			t.Fatal("cookie missing", want)
		}
	}
	if strings.Contains(cookie, "Secure") {
		t.Fatal("test dev cookie unexpectedly secure")
	}
	anon.csrf = decode[struct {
		Token string `json:"csrf_token"`
	}](t, e).Token
	for i := 0; i < 5; i++ {
		call(t, anon, "POST", "/auth/login", map[string]string{"email": "missing@example.test", "password": "wrong"}, 401)
	}
	status, e, header, err = anon.call("POST", "/auth/login", map[string]string{"email": "missing@example.test", "password": "wrong"})
	if err != nil || status != 429 || e.Error.Code != "rate_limited" || header.Get("Retry-After") == "" {
		t.Fatal("missing rate limit", status, err)
	}
}
