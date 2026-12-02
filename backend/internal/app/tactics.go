package app

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const tacticColumns = "id,team_id,title,phase,formation,instructions,status,version,players,arrows,created_at,updated_at,updated_by,shared_at,last_mutation_id::text"

func scanTactic(row scanner) (Tactic, error) {
	var t Tactic
	var players, arrows []byte
	err := row.Scan(&t.ID, &t.TeamID, &t.Title, &t.Phase, &t.Formation, &t.Instructions, &t.Status, &t.Version, &players, &arrows, &t.CreatedAt, &t.UpdatedAt, &t.UpdatedBy, &t.SharedAt, &t.LastMutationID)
	if err != nil {
		return t, err
	}
	if err = json.Unmarshal(players, &t.Players); err != nil {
		return t, err
	}
	err = json.Unmarshal(arrows, &t.Arrows)
	return t, err
}
func loadTactic(ctx context.Context, tx pgx.Tx, id string) (Tactic, error) {
	t, err := scanTactic(tx.QueryRow(ctx, "SELECT "+tacticColumns+" FROM tactics WHERE id=$1", id))
	if errors.Is(err, pgx.ErrNoRows) {
		return t, hidden()
	}
	return t, err
}
func tacticAccess(ctx context.Context, tx pgx.Tx, id, userID string) (Tactic, Membership, error) {
	t, err := loadTactic(ctx, tx, id)
	if err != nil {
		return t, Membership{}, err
	}
	team, err := teamMembership(ctx, tx, t.TeamID, userID)
	if err != nil {
		return t, Membership{}, err
	}
	if t.Status == "draft" && team.Membership.Role != "owner" {
		return t, Membership{}, hidden()
	}
	return t, team.Membership, nil
}
func presetPlayers(formation string) []Player {
	positions := [][2]float64{{10, 50}, {25, 18}, {25, 39}, {25, 61}, {25, 82}, {47, 27}, {43, 50}, {47, 73}, {72, 18}, {78, 50}, {72, 82}}
	if formation == "4-4-2" {
		positions = [][2]float64{{10, 50}, {25, 18}, {25, 39}, {25, 61}, {25, 82}, {50, 17}, {50, 39}, {50, 61}, {50, 83}, {76, 35}, {76, 65}}
	}
	players := make([]Player, 0, 11)
	for i, p := range positions {
		players = append(players, Player{MarkerID: newID(), ShirtNumber: i + 1, Label: "Pemain " + strconv.Itoa(i+1), X: p[0], Y: p[1]})
	}
	return players
}
func saveTactic(ctx context.Context, tx pgx.Tx, t Tactic) (Tactic, error) {
	_, err := tx.Exec(ctx, `UPDATE tactics SET title=$2,phase=$3,formation=$4,instructions=$5,status=$6,version=$7,players=$8,arrows=$9,updated_at=$10,updated_by=$11,shared_at=$12,last_mutation_id=$13 WHERE id=$1`, t.ID, t.Title, t.Phase, t.Formation, t.Instructions, t.Status, t.Version, marshal(t.Players), marshal(t.Arrows), t.UpdatedAt, t.UpdatedBy, t.SharedAt, t.LastMutationID)
	if err != nil {
		return t, err
	}
	return loadTactic(ctx, tx, t.ID)
}
func versionCheck(t Tactic, base int) error {
	if t.Version != base {
		return &APIError{Status: 409, Code: "version_conflict", Message: "Versi server lebih baru. Perubahan lokal belum disimpan.", Details: struct {
			Base    int    `json:"base_version"`
			Current int    `json:"current_version"`
			Tactic  Tactic `json:"current_tactic"`
		}{base, t.Version, t}}
	}
	return nil
}
func (a *App) getTactic(req *request) (any, int, error) {
	t, _, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	return t, 200, err
}
func (a *App) createTactic(req *request) (any, int, error) {
	team, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(team.Membership); err != nil {
		return nil, 0, err
	}
	m, err := decodeBody(req.W, req.R, "title", "formation", "phase", "instructions", "client_mutation_id")
	if err != nil {
		return nil, 0, err
	}
	var t Tactic
	if t.Title, err = text(m, "title", 2, 120, true, true); err != nil {
		return nil, 0, err
	}
	if t.Formation, err = text(m, "formation", 1, 10, false, true); err != nil {
		return nil, 0, err
	}
	if err = enum(t.Formation, "formation", "4-3-3", "4-4-2"); err != nil {
		return nil, 0, err
	}
	if t.Phase, err = text(m, "phase", 1, 30, false, true); err != nil {
		return nil, 0, err
	}
	if err = enum(t.Phase, "phase", "attacking", "defending", "transition", "set_piece"); err != nil {
		return nil, 0, err
	}
	if t.Instructions, err = text(m, "instructions", 0, 5000, false, false); err != nil {
		return nil, 0, err
	}
	if t.LastMutationID, err = uuidValue(m, "client_mutation_id"); err != nil {
		return nil, 0, err
	}
	t.ID = newID()
	t.TeamID = team.Team.ID
	t.Status = "draft"
	t.Version = 1
	t.Players = presetPlayers(t.Formation)
	t.Arrows = []Arrow{}
	t.CreatedAt = time.Now().UTC()
	t.UpdatedAt = t.CreatedAt
	t.UpdatedBy = req.Session.User.ID
	_, err = req.Tx.Exec(req.R.Context(), `INSERT INTO tactics(id,team_id,title,phase,formation,instructions,status,version,players,arrows,created_at,updated_at,updated_by,last_mutation_id) VALUES($1,$2,$3,$4,$5,$6,'draft',1,$7,$8,$9,$9,$10,$11)`, t.ID, t.TeamID, t.Title, t.Phase, t.Formation, t.Instructions, marshal(t.Players), marshal(t.Arrows), t.CreatedAt, t.UpdatedBy, t.LastMutationID)
	if err != nil {
		return nil, 0, err
	}
	t, err = loadTactic(req.R.Context(), req.Tx, t.ID)
	return TacticMutation{Tactic: t, ClientMutationID: t.LastMutationID}, 201, err
}
func (a *App) listTactics(req *request) (any, int, error) {
	team, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	p, err := a.pagination(req, "q", "status")
	if err != nil {
		return nil, 0, err
	}
	query := strings.TrimSpace(req.R.URL.Query().Get("q"))
	if len([]rune(query)) > 120 {
		return nil, 0, invalid("/q", "too_long", "Pencarian maksimum 120 karakter.")
	}
	status := req.R.URL.Query().Get("status")
	if _, set := req.R.URL.Query()["status"]; set {
		if err = enum(status, "status", "draft", "shared"); err != nil {
			return nil, 0, err
		}
	}
	bounded, t, id := p.bounds()
	rows, err := req.Tx.Query(req.R.Context(), "SELECT "+tacticColumns+` FROM tactics WHERE team_id=$1 AND ($2='owner' OR status='shared') AND ($3='' OR status=$3) AND strpos(lower(title),lower($4))>0 AND (NOT $5 OR (updated_at,id)<($6,$7)) ORDER BY updated_at DESC,id DESC LIMIT $8`, team.Team.ID, team.Membership.Role, status, query, bounded, t, id, p.Limit+1)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []Tactic{}
	for rows.Next() {
		v, e := scanTactic(rows)
		if e != nil {
			return nil, 0, e
		}
		items = append(items, v)
	}
	return pageOf(a, p, items, func(t Tactic) (time.Time, string) { return t.UpdatedAt, t.ID }), 200, rows.Err()
}
func (a *App) patchTactic(req *request) (any, int, error) {
	original, member, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(member); err != nil {
		return nil, 0, err
	}
	m, err := decodeBody(req.W, req.R, "base_version", "client_mutation_id", "title", "phase", "instructions", "formation", "players", "arrows")
	if err != nil {
		return nil, 0, err
	}
	base, err := integer(m, "base_version", 1, 2147483647, true)
	if err != nil {
		return nil, 0, err
	}
	mutationID, err := uuidValue(m, "client_mutation_id")
	if err != nil {
		return nil, 0, err
	}
	t := original
	changed := false
	for _, field := range []struct {
		key      string
		min, max int
		trim     bool
		dest     *string
	}{{"title", 2, 120, true, &t.Title}, {"phase", 1, 30, false, &t.Phase}, {"instructions", 0, 5000, false, &t.Instructions}, {"formation", 1, 10, false, &t.Formation}} {
		if _, ok := m[field.key]; ok {
			changed = true
			*field.dest, err = text(m, field.key, field.min, field.max, field.trim, true)
			if err != nil {
				return nil, 0, err
			}
		}
	}
	if err = enum(t.Phase, "phase", "attacking", "defending", "transition", "set_piece"); err != nil {
		return nil, 0, err
	}
	if err = enum(t.Formation, "formation", "4-3-3", "4-4-2"); err != nil {
		return nil, 0, err
	}
	if _, ok := m["formation"]; ok {
		if _, ok = m["players"]; !ok {
			return nil, 0, invalid("/players", "required", "Perubahan formasi memerlukan 11 posisi pemain.")
		}
	}
	if raw, ok := m["players"]; ok {
		changed = true
		t.Players, err = playersValue(raw)
		if err != nil {
			return nil, 0, err
		}
		for i, p := range t.Players {
			if p.MarkerID != original.Players[i].MarkerID {
				return nil, 0, invalid("/players/"+strconv.Itoa(i)+"/marker_id", "immutable", "Identitas dan urutan slot pemain tidak boleh berubah.")
			}
		}
	}
	if raw, ok := m["arrows"]; ok {
		changed = true
		t.Arrows, err = arrowsValue(raw)
		if err != nil {
			return nil, 0, err
		}
	}
	if !changed {
		return nil, 0, invalid("/", "required", "Sertakan sedikitnya satu perubahan.")
	}
	if err = versionCheck(original, base); err != nil {
		return nil, 0, err
	}
	if t.Version == 2147483647 {
		return nil, 0, invalid("/base_version", "out_of_range", "Batas versi telah tercapai.")
	}
	t.Version++
	t.UpdatedAt = time.Now().UTC()
	t.UpdatedBy = req.Session.User.ID
	t.LastMutationID = mutationID
	t, err = saveTactic(req.R.Context(), req.Tx, t)
	if err != nil {
		return nil, 0, err
	}
	result := TacticMutation{Tactic: t, ClientMutationID: mutationID}
	err = appendEvent(req.R.Context(), req.Tx, t, "tactic.updated", result)
	return result, 200, err
}
func (a *App) shareTactic(req *request) (any, int, error) {
	t, member, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(member); err != nil {
		return nil, 0, err
	}
	m, err := decodeBody(req.W, req.R, "base_version", "client_mutation_id")
	if err != nil {
		return nil, 0, err
	}
	base, err := integer(m, "base_version", 1, 2147483647, true)
	if err != nil {
		return nil, 0, err
	}
	mutationID, err := uuidValue(m, "client_mutation_id")
	if err != nil {
		return nil, 0, err
	}
	if err = versionCheck(t, base); err != nil {
		return nil, 0, err
	}
	if t.Status == "shared" {
		return TacticMutation{Tactic: t, ClientMutationID: mutationID}, 200, nil
	}
	if t.Version == 2147483647 {
		return nil, 0, invalid("/base_version", "out_of_range", "Batas versi telah tercapai.")
	}
	now := time.Now().UTC()
	t.Status = "shared"
	t.SharedAt = &now
	t.Version++
	t.UpdatedAt = now
	t.UpdatedBy = req.Session.User.ID
	t.LastMutationID = mutationID
	t, err = saveTactic(req.R.Context(), req.Tx, t)
	if err != nil {
		return nil, 0, err
	}
	result := TacticMutation{Tactic: t, ClientMutationID: mutationID}
	err = appendEvent(req.R.Context(), req.Tx, t, "tactic.updated", result)
	return result, 200, err
}
