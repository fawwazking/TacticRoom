package app

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type App struct {
	DB            *DB
	Config        Config
	Logger        *log.Logger
	dummyPassword string
}

func New(db *DB, c Config, logger *log.Logger) (*App, error) {
	dummy, err := hashPassword(randomToken())
	if err != nil {
		return nil, err
	}
	return &App{DB: db, Config: c, Logger: logger, dummyPassword: dummy}, nil
}

type request struct {
	W             http.ResponseWriter
	R             *http.Request
	Tx            pgx.Tx
	Session       session
	CookieToken   string
	CookieExpires time.Time
	ClearCookie   bool
}
type endpoint func(*request) (any, int, error)

func (a *App) originAllowed(origin string) bool {
	for _, v := range a.Config.Origins {
		if v == origin {
			return true
		}
	}
	return false
}
func requestHeaders(w http.ResponseWriter, id string) {
	w.Header().Set("X-Request-ID", id)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}
func writeError(w http.ResponseWriter, id string, err error) {
	var api *APIError
	if !errors.As(err, &api) {
		api = &APIError{Status: 500, Code: "internal_error", Message: "Terjadi kesalahan internal."}
	}
	if api.Status == 429 {
		w.Header().Set("Retry-After", "60")
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(api.Status)
	_, _ = w.Write(marshal(struct {
		Error     *APIError `json:"error"`
		RequestID string    `json:"request_id"`
	}{api, id}))
}
func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	add := func(pattern string, public bool, fn endpoint) { mux.HandleFunc(pattern, a.handle(public, fn)) }
	add("GET /api/v1/auth/csrf", true, a.csrf)
	add("POST /api/v1/auth/register", true, a.register)
	add("POST /api/v1/auth/login", true, a.login)
	add("GET /api/v1/auth/me", false, a.me)
	add("POST /api/v1/auth/logout", false, a.logout)
	add("GET /api/v1/teams", false, a.listTeams)
	add("POST /api/v1/teams", false, a.createTeam)
	add("GET /api/v1/teams/{team_id}", false, a.getTeam)
	add("GET /api/v1/teams/{team_id}/members", false, a.listMembers)
	add("DELETE /api/v1/teams/{team_id}/members/{membership_id}", false, a.removeMember)
	add("GET /api/v1/teams/{team_id}/invitations", false, a.listInvitations)
	add("POST /api/v1/teams/{team_id}/invitations", false, a.createInvitation)
	add("DELETE /api/v1/teams/{team_id}/invitations/{invitation_id}", false, a.revokeInvitation)
	add("POST /api/v1/invitations/preview", false, a.previewInvitation)
	add("POST /api/v1/invitations/accept", false, a.acceptInvitation)
	add("GET /api/v1/teams/{team_id}/tactics", false, a.listTactics)
	add("POST /api/v1/teams/{team_id}/tactics", false, a.createTactic)
	add("GET /api/v1/tactics/{tactic_id}", false, a.getTactic)
	add("PATCH /api/v1/tactics/{tactic_id}", false, a.patchTactic)
	add("POST /api/v1/tactics/{tactic_id}/share", false, a.shareTactic)
	add("GET /api/v1/tactics/{tactic_id}/comments", false, a.listComments)
	add("POST /api/v1/tactics/{tactic_id}/comments", false, a.createComment)
	add("DELETE /api/v1/tactics/{tactic_id}/comments/{comment_id}", false, a.deleteComment)
	mux.HandleFunc("GET /api/v1/ws/teams/{team_id}/tactics/{tactic_id}", a.websocket)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		id := newID()
		requestHeaders(w, id)
		writeError(w, id, hidden())
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); origin != "" && a.originAllowed(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Add("Vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			requestHeaders(w, newID())
			if !a.originAllowed(r.Header.Get("Origin")) {
				writeError(w, w.Header().Get("X-Request-ID"), problem(403, "origin_not_allowed", "Origin tidak diizinkan."))
				return
			}
			w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type,X-CSRF-Token")
			w.Header().Set("Access-Control-Expose-Headers", "X-Request-ID,Retry-After")
			w.WriteHeader(204)
			return
		}
		w.Header().Set("Access-Control-Expose-Headers", "X-Request-ID,Retry-After")
		mux.ServeHTTP(w, r)
	})
}
func (a *App) handle(public bool, fn endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := newID()
		requestHeaders(w, id)
		defer func() {
			if recoverValue := recover(); recoverValue != nil {
				a.Logger.Printf("request=%s panic_type=%T", id, recoverValue)
				writeError(w, id, problem(500, "internal_error", "Terjadi kesalahan internal."))
			}
		}()
		ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()
		r = r.WithContext(ctx)
		unsafe := r.Method != http.MethodGet
		if unsafe && !a.originAllowed(r.Header.Get("Origin")) {
			writeError(w, id, problem(403, "origin_not_allowed", "Origin tidak diizinkan."))
			return
		}
		tx, err := a.DB.Begin(ctx, unsafe || r.URL.Path == "/api/v1/auth/csrf")
		if err != nil {
			writeError(w, id, problem(503, "service_unavailable", "Database sementara tidak tersedia."))
			return
		}
		defer tx.Rollback(ctx)
		req := &request{W: w, R: r, Tx: tx}
		if cookie, e := r.Cookie("tr_session"); e == nil && len(cookie.Value) <= 256 {
			s, e := loadSession(ctx, tx, digest(cookie.Value))
			if e == nil && s.valid() {
				req.Session = s
			} else if e != nil {
				var ae *APIError
				if !errors.As(e, &ae) {
					writeError(w, id, e)
					return
				}
			}
		}
		if !public && (!req.Session.valid() || req.Session.User.ID == "") {
			writeError(w, id, unauthenticated())
			return
		}
		if unsafe && (!req.Session.valid() || !equal(req.Session.CSRF, r.Header.Get("X-CSRF-Token"))) {
			writeError(w, id, problem(403, "csrf_invalid", "Token CSRF tidak sah. Ambil token baru."))
			return
		}
		for _, key := range []string{"team_id", "tactic_id", "membership_id", "invitation_id", "comment_id"} {
			v := r.PathValue(key)
			if v != "" && (!utf8.ValidString(v) || utf8.RuneCountInString(v) > 128) {
				writeError(w, id, invalid("/"+key, "invalid", "ID tidak valid."))
				return
			}
		}
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		rateKey := "session:" + req.Session.Hash
		if req.Session.Hash == "" {
			rateKey = "anonymous:" + host
		}
		if err = a.rate(ctx, rateKey, 120); err != nil {
			writeError(w, id, err)
			return
		}
		data, status, err := fn(req)
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			var ae *APIError
			if !errors.As(err, &ae) {
				a.Logger.Printf("request=%s internal_type=%T", id, err)
			}
			writeError(w, id, err)
			return
		}
		if req.ClearCookie {
			http.SetCookie(w, &http.Cookie{Name: "tr_session", Value: "", Path: "/", HttpOnly: true, Secure: a.Config.CookieSecure, SameSite: http.SameSiteLaxMode, MaxAge: -1, Expires: time.Unix(1, 0)})
		} else if req.CookieToken != "" {
			http.SetCookie(w, &http.Cookie{Name: "tr_session", Value: req.CookieToken, Path: "/", HttpOnly: true, Secure: a.Config.CookieSecure, SameSite: http.SameSiteLaxMode, Expires: req.CookieExpires, MaxAge: int(time.Until(req.CookieExpires).Seconds())})
		}
		if status == 204 {
			w.WriteHeader(status)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(status)
		_, _ = w.Write(marshal(struct {
			Data      any    `json:"data"`
			RequestID string `json:"request_id"`
		}{data, id}))
	}
}
func uniqueViolation(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}
func ownerOnly(m Membership) error {
	if m.Role != "owner" {
		return forbidden()
	}
	return nil
}
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
func (a *App) csrf(req *request) (any, int, error) {
	s := req.Session
	var err error
	if !s.valid() {
		s, err = a.issueSession(req, nil)
	}
	return struct {
		Token string `json:"csrf_token"`
	}{s.CSRF}, 200, err
}
func (a *App) me(req *request) (any, int, error) { return req.Session.response(), 200, nil }
func (a *App) logout(req *request) (any, int, error) {
	_, err := req.Tx.Exec(req.R.Context(), "UPDATE sessions SET revoked_at=$2 WHERE token_hash=$1", req.Session.Hash, time.Now().UTC())
	req.ClearCookie = true
	return nil, 204, err
}
func (a *App) register(req *request) (any, int, error) {
	if err := a.rate(req.R.Context(), "register:"+clientIP(req.R), 5); err != nil {
		return nil, 0, err
	}
	m, err := decodeBody(req.W, req.R, "name", "email", "password")
	if err != nil {
		return nil, 0, err
	}
	name, err := text(m, "name", 2, 60, true, true)
	if err != nil {
		return nil, 0, err
	}
	email, err := emailValue(m)
	if err != nil {
		return nil, 0, err
	}
	password, err := text(m, "password", 12, 128, false, true)
	if err != nil {
		return nil, 0, err
	}
	hash, err := hashPassword(password)
	if err != nil {
		return nil, 0, err
	}
	u := User{ID: newID(), Name: name, Email: email}
	_, err = req.Tx.Exec(req.R.Context(), "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4)", u.ID, u.Name, u.Email, hash)
	if uniqueViolation(err) {
		return nil, 0, problem(409, "email_in_use", "Email sudah digunakan.")
	}
	if err != nil {
		return nil, 0, err
	}
	s, err := a.issueSession(req, &u)
	return s.response(), 201, err
}
func (a *App) login(req *request) (any, int, error) {
	m, err := decodeBody(req.W, req.R, "email", "password")
	if err != nil {
		return nil, 0, err
	}
	email, err := emailValue(m)
	if err != nil {
		return nil, 0, err
	}
	password, err := text(m, "password", 1, 128, false, true)
	if err != nil {
		return nil, 0, err
	}
	for key, limit := range map[string]int{"login-ip:" + clientIP(req.R): 50, "login-user:" + clientIP(req.R) + ":" + email: 5} {
		if err = a.rate(req.R.Context(), key, limit); err != nil {
			return nil, 0, err
		}
	}
	var u User
	var hash string
	err = req.Tx.QueryRow(req.R.Context(), "SELECT id,name,email,password_hash FROM users WHERE email=$1", email).Scan(&u.ID, &u.Name, &u.Email, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		hash = a.dummyPassword
	} else if err != nil {
		return nil, 0, err
	}
	valid := checkPassword(hash, password)
	if !valid || u.ID == "" {
		return nil, 0, problem(401, "invalid_credentials", "Email atau password salah.")
	}
	s, err := a.issueSession(req, &u)
	return s.response(), 200, err
}
