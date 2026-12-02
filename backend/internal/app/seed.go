package app

import (
	"context"
	"errors"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

func SeedDemo(ctx context.Context, db *DB, ownerPassword, playerPassword string) error {
	for _, p := range []string{ownerPassword, playerPassword} {
		if n := utf8.RuneCountInString(p); n < 12 || n > 128 {
			return errors.New("DEMO_OWNER_PASSWORD and DEMO_PLAYER_PASSWORD must be 12–128 characters")
		}
	}
	ownerHash, err := hashPassword(ownerPassword)
	if err != nil {
		return err
	}
	playerHash, err := hashPassword(playerPassword)
	if err != nil {
		return err
	}
	tx, err := db.Begin(ctx, true)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	for _, u := range []struct{ id, name, email, hash string }{{"demo-owner", "Pelatih Arif", "owner@example.test", ownerHash}, {"demo-player", "Rizky", "player@example.test", playerHash}} {
		var existing string
		err = tx.QueryRow(ctx, "SELECT id FROM users WHERE email=$1", u.email).Scan(&existing)
		if err == nil && existing != u.id {
			return errors.New("demo email belongs to another account; refusing overwrite")
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err = tx.Exec(ctx, "INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING", u.id, u.name, u.email, u.hash); err != nil {
			return err
		}
	}
	now := time.Now().UTC()
	if _, err = tx.Exec(ctx, "INSERT INTO teams(id,name,owner_id,created_at) VALUES('demo-team','Garuda Muda FC','demo-owner',$1) ON CONFLICT(id) DO NOTHING", now); err != nil {
		return err
	}
	for _, m := range []struct{ id, user, role string }{{"demo-owner-membership", "demo-owner", "owner"}, {"demo-player-membership", "demo-player", "player"}} {
		if _, err = tx.Exec(ctx, "INSERT INTO memberships(id,team_id,user_id,role,joined_at) VALUES($1,'demo-team',$2,$3,$4) ON CONFLICT(team_id,user_id) DO NOTHING", m.id, m.user, m.role, now); err != nil {
			return err
		}
	}
	for _, t := range []struct{ id, title, status, formation string }{{"demo-shared-tactic", "Build up dari belakang", "shared", "4-3-3"}, {"demo-draft-tactic", "Bertahan rapat", "draft", "4-4-2"}} {
		var shared any
		if t.status == "shared" {
			shared = now
		}
		_, err = tx.Exec(ctx, `INSERT INTO tactics(id,team_id,title,phase,formation,instructions,status,version,players,arrows,created_at,updated_at,updated_by,shared_at,last_mutation_id) VALUES($1,'demo-team',$2,'attacking',$3,'Tarik lawan ke kanan. Cari umpan diagonal.',$4,1,$5,'[]',$6,$6,'demo-owner',$7,$8) ON CONFLICT(id) DO NOTHING`, t.id, t.title, t.formation, t.status, marshal(presetPlayers(t.formation)), now, shared, newID())
		if err != nil {
			return err
		}
	}
	_, err = tx.Exec(ctx, "INSERT INTO comments(id,tactic_id,author_id,body,body_hash,client_request_id,created_at) VALUES('demo-comment','demo-shared-tactic','demo-player','Apakah saya turun lebih dekat ke bek?',$1,'22222222-2222-4222-8222-222222222222',$2) ON CONFLICT DO NOTHING", digest("Apakah saya turun lebih dekat ke bek?"), now)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
