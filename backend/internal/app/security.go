package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/argon2"
)

func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
func newID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}
func digest(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func equal(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func hashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return "$argon2id$v=19$m=65536,t=3,p=2$" + base64.RawStdEncoding.EncodeToString(salt) + "$" + base64.RawStdEncoding.EncodeToString(hash), nil
}
func checkPassword(encoded, password string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != "v=19" || parts[3] != "m=65536,t=3,p=2" {
		return false
	}
	salt, e := base64.RawStdEncoding.DecodeString(parts[4])
	if e != nil || len(salt) != 16 {
		return false
	}
	want, e := base64.RawStdEncoding.DecodeString(parts[5])
	if e != nil || len(want) != 32 {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return subtle.ConstantTimeCompare(want, got) == 1
}

type session struct {
	Hash    string
	User    User
	CSRF    string
	Expires time.Time
	Revoked *time.Time
}

func loadSession(ctx context.Context, tx pgx.Tx, hash string) (session, error) {
	var s session
	s.Hash = hash
	err := tx.QueryRow(ctx, `SELECT COALESCE(u.id,''),COALESCE(u.name,''),COALESCE(u.email,''),s.csrf_token,s.expires_at,s.revoked_at FROM sessions s LEFT JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1`, hash).Scan(&s.User.ID, &s.User.Name, &s.User.Email, &s.CSRF, &s.Expires, &s.Revoked)
	if errors.Is(err, pgx.ErrNoRows) {
		return s, unauthenticated()
	}
	return s, err
}
func (s session) valid() bool {
	return s.Hash != "" && s.Revoked == nil && time.Now().Before(s.Expires)
}
func (s session) response() any {
	return struct {
		User    User      `json:"user"`
		CSRF    string    `json:"csrf_token"`
		Expires time.Time `json:"session_expires_at"`
	}{s.User, s.CSRF, s.Expires}
}
func (a *App) issueSession(req *request, user *User) (session, error) {
	now := time.Now().UTC()
	s := session{CSRF: randomToken(), Expires: now.Add(30 * time.Minute)}
	var uid any
	if user != nil {
		s.User = *user
		uid = user.ID
		s.Expires = now.Add(168 * time.Hour)
	}
	token := randomToken()
	s.Hash = digest(token)
	if req.Session.Hash != "" {
		if _, err := req.Tx.Exec(req.R.Context(), "UPDATE sessions SET revoked_at=$2 WHERE token_hash=$1 AND revoked_at IS NULL", req.Session.Hash, now); err != nil {
			return s, err
		}
	}
	if _, err := req.Tx.Exec(req.R.Context(), "INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4)", s.Hash, uid, s.CSRF, s.Expires); err != nil {
		return s, err
	}
	req.CookieToken = token
	req.CookieExpires = s.Expires
	return s, nil
}

// Database fixed windows work across instances and remain charged on failed transactions.
func (a *App) rate(ctx context.Context, key string, limit int) error {
	start := time.Now().UTC().Truncate(time.Minute)
	var hits int
	err := a.DB.Pool.QueryRow(ctx, `INSERT INTO rate_limits(key,window_start,hits) VALUES($1,$2,1) ON CONFLICT(key) DO UPDATE SET window_start=EXCLUDED.window_start,hits=CASE WHEN rate_limits.window_start=EXCLUDED.window_start THEN rate_limits.hits+1 ELSE 1 END RETURNING hits`, digest(key), start).Scan(&hits)
	if err != nil {
		return err
	}
	if hits > limit {
		return problem(429, "rate_limited", "Terlalu banyak permintaan. Coba lagi nanti.")
	}
	return nil
}
