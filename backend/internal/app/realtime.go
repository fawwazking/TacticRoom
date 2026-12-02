package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5"
)

// Each connection tails the durable ordered outbox at a bounded interval. This avoids
// an in-memory subscribe/read gap and works identically across multiple API processes.
// A shared PostgreSQL advisory lock covers permission checks AND socket writes; a
// membership/session revocation takes the exclusive lock before it can commit.
type stream struct {
	app                                               *App
	conn                                              *websocket.Conn
	ctx                                               context.Context
	sessionHash, userID, tacticID, teamID, presenceID string
	cursor, sequence                                  int64
	version                                           int
	presenceJSON                                      string
	stop                                              chan streamStop
}
type streamStop struct {
	code   int
	reason string
}

func presenceList(ctx context.Context, tx pgx.Tx, tacticID string) ([]Presence, error) {
	rows, err := tx.Query(ctx, `SELECT u.id,u.name,m.role,count(*)::integer,bool_or(p.editing_until>clock_timestamp()) FROM socket_presence p JOIN tactics t ON t.id=p.tactic_id JOIN memberships m ON m.team_id=t.team_id AND m.user_id=p.user_id JOIN users u ON u.id=p.user_id JOIN sessions s ON s.token_hash=p.session_hash WHERE p.tactic_id=$1 AND p.expires_at>clock_timestamp() AND s.expires_at>clock_timestamp() AND s.revoked_at IS NULL AND (t.status='shared' OR m.role='owner') GROUP BY u.id,u.name,m.role ORDER BY u.id`, tacticID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Presence{}
	for rows.Next() {
		var p Presence
		var editing *bool
		if err = rows.Scan(&p.User.ID, &p.User.Name, &p.Role, &p.ConnectionCount, &editing); err != nil {
			return nil, err
		}
		p.IsEditing = p.Role == "owner" && editing != nil && *editing
		items = append(items, p)
	}
	return items, rows.Err()
}
func (a *App) websocket(w http.ResponseWriter, r *http.Request) {
	id := newID()
	requestHeaders(w, id)
	if !a.originAllowed(r.Header.Get("Origin")) {
		writeError(w, id, problem(403, "origin_not_allowed", "Origin tidak diizinkan."))
		return
	}
	cookie, err := r.Cookie("tr_session")
	if err != nil || len(cookie.Value) > 256 {
		writeError(w, id, unauthenticated())
		return
	}
	initCtx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	tx, err := a.DB.Begin(initCtx, true)
	if err != nil {
		writeError(w, id, problem(503, "service_unavailable", "Database sementara tidak tersedia."))
		return
	}
	defer tx.Rollback(initCtx)
	sess, err := loadSession(initCtx, tx, digest(cookie.Value))
	if err != nil || !sess.valid() || sess.User.ID == "" {
		if err != nil {
			var ae *APIError
			if !errors.As(err, &ae) {
				writeError(w, id, err)
				return
			}
		}
		writeError(w, id, unauthenticated())
		return
	}
	t, member, err := tacticAccess(initCtx, tx, r.PathValue("tactic_id"), sess.User.ID)
	if err != nil {
		writeError(w, id, err)
		return
	}
	if t.TeamID != r.PathValue("team_id") {
		writeError(w, id, hidden())
		return
	}
	if err = a.rate(initCtx, "session:"+sess.Hash, 120); err != nil {
		writeError(w, id, err)
		return
	}
	var total, own int
	err = tx.QueryRow(initCtx, `SELECT count(*)::integer,count(*) FILTER(WHERE session_hash=$2)::integer FROM socket_presence WHERE tactic_id=$1 AND expires_at>clock_timestamp()`, t.ID, sess.Hash).Scan(&total, &own)
	if err != nil {
		writeError(w, id, err)
		return
	}
	if total >= 32 || own >= 3 {
		writeError(w, id, problem(429, "rate_limited", "Batas koneksi tercapai."))
		return
	}
	// Prune crashed/expired leases during new connections without touching live sockets.
	if _, err = tx.Exec(initCtx, "DELETE FROM socket_presence WHERE expires_at<=clock_timestamp()"); err != nil {
		writeError(w, id, err)
		return
	}
	presenceID := newID()
	_, err = tx.Exec(initCtx, "INSERT INTO socket_presence(id,tactic_id,session_hash,user_id,expires_at) VALUES($1,$2,$3,$4,$5)", presenceID, t.ID, sess.Hash, sess.User.ID, time.Now().UTC().Add(40*time.Second))
	if err != nil {
		writeError(w, id, err)
		return
	}
	copyR := r.Clone(initCtx)
	u := *r.URL
	copyR.URL = &u
	copyR.URL.Path = "/api/v1/tactics/" + t.ID + "/comments"
	copyR.URL.RawQuery = ""
	pageRequest := &request{R: copyR, Session: sess}
	p, err := a.pagination(pageRequest)
	if err != nil {
		writeError(w, id, err)
		return
	}
	comments, err := a.commentsPage(initCtx, tx, t.ID, p)
	if err != nil {
		writeError(w, id, err)
		return
	}
	presence, err := presenceList(initCtx, tx, t.ID)
	if err != nil {
		writeError(w, id, err)
		return
	}
	var watermark int64
	if err = tx.QueryRow(initCtx, "SELECT COALESCE(max(id),0) FROM outbox").Scan(&watermark); err != nil {
		writeError(w, id, err)
		return
	}
	upgrader := websocket.Upgrader{HandshakeTimeout: 5 * time.Second, CheckOrigin: func(req *http.Request) bool { return a.originAllowed(req.Header.Get("Origin")) }, ReadBufferSize: 2048, WriteBufferSize: 4096}
	conn, err := upgrader.Upgrade(w, r, w.Header())
	if err != nil {
		return
	}
	socket := &stream{app: a, conn: conn, ctx: r.Context(), sessionHash: sess.Hash, userID: sess.User.ID, tacticID: t.ID, teamID: t.TeamID, presenceID: presenceID, cursor: watermark, version: t.Version, presenceJSON: string(marshal(presence)), stop: make(chan streamStop, 1)}
	payload := struct {
		Tactic     Tactic        `json:"tactic"`
		Membership Membership    `json:"viewer_membership"`
		Comments   Page[Comment] `json:"comments"`
		Presence   []Presence    `json:"presence"`
	}{t, member, comments, presence}
	if err = socket.send("snapshot", newID(), t.Version, payload, time.Now().UTC(), time.Now().Add(5*time.Second)); err != nil {
		conn.Close()
		return
	}
	if err = tx.Commit(initCtx); err != nil {
		_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(1011, "snapshot_commit_failed"), time.Now().Add(time.Second))
		conn.Close()
		return
	}
	// The snapshot was sent while the initialization lock excluded all writers.
	// Mutations committed after releasing it are necessarily above watermark.
	go socket.readLoop()
	socket.writeLoop()
}
func (s *stream) signal(code int, reason string) {
	select {
	case s.stop <- streamStop{code, reason}:
	default:
	}
}
func (s *stream) send(kind, id string, version int, payload any, stamp, deadline time.Time) error {
	s.sequence++
	event := Event{EventID: id, Sequence: s.sequence, TacticID: s.tacticID, Type: kind, Version: version, Payload: payload, ServerTimestamp: stamp.UTC()}
	body := marshal(event)
	if len(body) > 256*1024 {
		return errors.New("frame exceeds bound")
	}
	if err := s.conn.SetWriteDeadline(deadline); err != nil {
		return err
	}
	if err := s.conn.WriteMessage(websocket.TextMessage, body); err != nil {
		return err
	}
	s.version = version
	return nil
}
func (s *stream) close(code int, reason string) {
	_ = s.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(time.Second))
}
func (s *stream) authorized(ctx context.Context, tx pgx.Tx) (Tactic, Membership, string, error) {
	sess, err := loadSession(ctx, tx, s.sessionHash)
	if err != nil {
		var ae *APIError
		if errors.As(err, &ae) {
			return Tactic{}, Membership{}, "session_revoked", nil
		}
		return Tactic{}, Membership{}, "", err
	}
	if sess.Revoked != nil {
		return Tactic{}, Membership{}, "session_revoked", nil
	}
	if !time.Now().Before(sess.Expires) {
		return Tactic{}, Membership{}, "session_expired", nil
	}
	t, m, err := tacticAccess(ctx, tx, s.tacticID, s.userID)
	if err != nil {
		var ae *APIError
		if errors.As(err, &ae) && ae.Status == 404 {
			return t, m, "membership_removed", nil
		}
		return t, m, "", err
	}
	return t, m, "", nil
}
func (s *stream) readLoop() {
	s.conn.SetReadLimit(2048)
	_ = s.conn.SetReadDeadline(time.Now().Add(35 * time.Second))
	s.conn.SetPongHandler(func(string) error { return s.conn.SetReadDeadline(time.Now().Add(35 * time.Second)) })
	for {
		kind, data, err := s.conn.ReadMessage()
		if err != nil {
			s.signal(1000, "disconnected")
			return
		}
		if kind != websocket.TextMessage {
			s.signal(4400, "invalid_message")
			return
		}
		m, err := parseObject(data, []string{"type", "payload"}, "")
		if err != nil {
			s.signal(4400, "invalid_message")
			return
		}
		typ, err := text(m, "type", 1, 30, false, true)
		if err != nil || typ != "presence.set" {
			s.signal(4400, "invalid_message")
			return
		}
		payload, err := parseObject(m["payload"], []string{"is_editing"}, "/payload")
		if err != nil {
			s.signal(4400, "invalid_message")
			return
		}
		raw, ok := payload["is_editing"]
		var editing bool
		if !ok || json.Unmarshal(raw, &editing) != nil {
			s.signal(4400, "invalid_message")
			return
		}
		ctx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
		tx, err := s.app.DB.Begin(ctx, false)
		if err != nil {
			cancel()
			s.signal(1011, "database_unavailable")
			return
		}
		_, member, reason, err := s.authorized(ctx, tx)
		if err != nil || reason != "" {
			_ = tx.Rollback(ctx)
			cancel()
			s.signal(4401, "revalidate_access")
			return
		}
		if editing && member.Role != "owner" {
			_ = tx.Rollback(ctx)
			cancel()
			s.signal(4403, "presence_forbidden")
			return
		}
		if err = s.app.rate(ctx, "presence:"+s.presenceID, 10); err != nil {
			_ = tx.Rollback(ctx)
			cancel()
			s.signal(4429, "retry_after_30_seconds")
			return
		}
		var until any
		if editing {
			until = time.Now().UTC().Add(30 * time.Second)
		}
		_, err = tx.Exec(ctx, "UPDATE socket_presence SET editing_until=$2 WHERE id=$1", s.presenceID, until)
		if err == nil {
			err = tx.Commit(ctx)
		} else {
			_ = tx.Rollback(ctx)
		}
		cancel()
		if err != nil {
			s.signal(1011, "database_unavailable")
			return
		}
	}
}
func (s *stream) writeLoop() {
	defer s.conn.Close()
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_, _ = s.app.DB.Pool.Exec(ctx, "DELETE FROM socket_presence WHERE id=$1", s.presenceID)
	}()
	interval := s.app.Config.PollInterval
	if interval <= 0 {
		interval = 50 * time.Millisecond
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	lastPing := time.Now()
	lastPresence := time.Time{}
	for {
		select {
		case stop := <-s.stop:
			// Reader failures may race a revoke. One final permission check below takes
			// precedence so expired sessions/removals still get terminal semantics.
			if stop.code == 4401 {
				if err := s.tick(false, false); err != nil {
					return
				}
			}
			s.close(stop.code, stop.reason)
			return
		case <-s.ctx.Done():
			s.close(1000, "request_ended")
			return
		case <-ticker.C:
			presenceDue := time.Since(lastPresence) >= time.Second
			pingDue := time.Since(lastPing) >= 25*time.Second
			if err := s.tick(presenceDue, pingDue); err != nil {
				return
			}
			if presenceDue {
				lastPresence = time.Now()
			}
			if pingDue {
				lastPing = time.Now()
			}
		}
	}
}

func (s *stream) tick(presenceDue, pingDue bool) error {
	ctx, cancel := context.WithTimeout(s.ctx, 6*time.Second)
	defer cancel()
	tx, err := s.app.DB.Begin(ctx, false)
	if err != nil {
		s.close(1011, "database_unavailable")
		return err
	}
	defer tx.Rollback(ctx)
	t, _, reason, err := s.authorized(ctx, tx)
	if err != nil {
		s.close(1011, "database_unavailable")
		return err
	}
	deadline := time.Now().Add(5 * time.Second)
	if reason != "" {
		_ = s.send("access.revoked", newID(), s.version, struct {
			Reason string `json:"reason"`
		}{reason}, time.Now().UTC(), deadline)
		code := 4403
		if reason != "membership_removed" {
			code = 4401
		}
		s.close(code, reason)
		return errors.New("access revoked")
	}
	rows, err := tx.Query(ctx, "SELECT id,event_id,event_type,version,payload,created_at FROM outbox WHERE tactic_id=$1 AND id>$2 ORDER BY id LIMIT 101", s.tacticID, s.cursor)
	if err != nil {
		s.close(1011, "database_unavailable")
		return err
	}
	type stored struct {
		id            int64
		eventID, kind string
		version       int
		payload       json.RawMessage
		stamp         time.Time
	}
	pending := []stored{}
	size := 0
	for rows.Next() {
		var e stored
		if err = rows.Scan(&e.id, &e.eventID, &e.kind, &e.version, &e.payload, &e.stamp); err != nil {
			break
		}
		pending = append(pending, e)
		size += len(e.payload)
		if len(pending) > 100 || size > 1024*1024 {
			break
		}
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		s.close(1011, "database_unavailable")
		return err
	}
	if len(pending) > 100 || size > 1024*1024 {
		s.close(1013, "snapshot_required")
		return errors.New("backpressure")
	}
	for _, e := range pending {
		if err = s.send(e.kind, e.eventID, e.version, e.payload, e.stamp, deadline); err != nil {
			s.close(1013, "snapshot_required")
			return err
		}
		s.cursor = e.id
	}
	if presenceDue {
		presence, e := presenceList(ctx, tx, s.tacticID)
		if e != nil {
			s.close(1011, "database_unavailable")
			return e
		}
		body := string(marshal(presence))
		if body != s.presenceJSON {
			if err = s.send("presence.changed", newID(), t.Version, struct {
				Presence []Presence `json:"presence"`
			}{presence}, time.Now().UTC(), deadline); err != nil {
				return err
			}
			s.presenceJSON = body
		}
	}
	if pingDue {
		if _, err = tx.Exec(ctx, "UPDATE socket_presence SET expires_at=$2 WHERE id=$1", s.presenceID, time.Now().UTC().Add(40*time.Second)); err != nil {
			s.close(1011, "database_unavailable")
			return err
		}
		if err = s.conn.WriteControl(websocket.PingMessage, nil, deadline); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		s.close(1011, "database_unavailable")
		return err
	}
	return nil
}
