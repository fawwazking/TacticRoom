package app

import (
	"errors"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
)

const invitationColumns = "id,team_id,created_at,expires_at,accepted_by,accepted_at,revoked_at"

type scanner interface{ Scan(...any) error }

func scanInvitation(row scanner) (Invitation, error) {
	var v Invitation
	v.Role = "player"
	err := row.Scan(&v.ID, &v.TeamID, &v.CreatedAt, &v.ExpiresAt, &v.AcceptedBy, &v.AcceptedAt, &v.RevokedAt)
	v.Status = "pending"
	switch {
	case v.AcceptedAt != nil:
		v.Status = "accepted"
	case v.RevokedAt != nil:
		v.Status = "revoked"
	case !time.Now().Before(v.ExpiresAt):
		v.Status = "expired"
	}
	return v, err
}
func invitationUsable(v Invitation) error {
	switch v.Status {
	case "accepted":
		return problem(410, "invitation_used", "Undangan sudah dipakai.")
	case "revoked":
		return problem(410, "invitation_revoked", "Undangan telah dicabut.")
	case "expired":
		return problem(410, "invitation_expired", "Undangan telah kedaluwarsa.")
	}
	return nil
}
func (a *App) createInvitation(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(v.Membership); err != nil {
		return nil, 0, err
	}
	var count int
	if err = req.Tx.QueryRow(req.R.Context(), "SELECT count(*) FROM memberships WHERE team_id=$1", v.Team.ID).Scan(&count); err != nil {
		return nil, 0, err
	}
	if count >= 30 {
		return nil, 0, problem(409, "team_full", "Tim sudah memiliki 30 anggota.")
	}
	token := randomToken()
	now := time.Now().UTC()
	inv := Invitation{ID: newID(), TeamID: v.Team.ID, Role: "player", Status: "pending", CreatedAt: now, ExpiresAt: now.Add(168 * time.Hour)}
	_, err = req.Tx.Exec(req.R.Context(), "INSERT INTO invitations(id,team_id,token_hash,created_at,expires_at) VALUES($1,$2,$3,$4,$5)", inv.ID, inv.TeamID, digest(token), now, inv.ExpiresAt)
	return struct {
		Invitation Invitation `json:"invitation"`
		Token      string     `json:"token"`
	}{inv, token}, 201, err
}
func (a *App) listInvitations(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(v.Membership); err != nil {
		return nil, 0, err
	}
	p, err := a.pagination(req)
	if err != nil {
		return nil, 0, err
	}
	bounded, t, id := p.bounds()
	rows, err := req.Tx.Query(req.R.Context(), "SELECT "+invitationColumns+" FROM invitations WHERE team_id=$1 AND (NOT $2 OR (created_at,id)<($3,$4)) ORDER BY created_at DESC,id DESC LIMIT $5", v.Team.ID, bounded, t, id, p.Limit+1)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []Invitation{}
	for rows.Next() {
		inv, e := scanInvitation(rows)
		if e != nil {
			return nil, 0, e
		}
		items = append(items, inv)
	}
	return pageOf(a, p, items, func(v Invitation) (time.Time, string) { return v.CreatedAt, v.ID }), 200, rows.Err()
}
func (a *App) revokeInvitation(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(v.Membership); err != nil {
		return nil, 0, err
	}
	inv, err := scanInvitation(req.Tx.QueryRow(req.R.Context(), "SELECT "+invitationColumns+" FROM invitations WHERE team_id=$1 AND id=$2 FOR UPDATE", v.Team.ID, req.R.PathValue("invitation_id")))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, hidden()
	}
	if err != nil {
		return nil, 0, err
	}
	if inv.Status == "accepted" {
		return nil, 0, invitationUsable(inv)
	}
	if inv.Status != "pending" {
		return nil, 204, nil
	}
	_, err = req.Tx.Exec(req.R.Context(), "UPDATE invitations SET revoked_at=$2 WHERE id=$1", inv.ID, time.Now().UTC())
	return nil, 204, err
}

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func (a *App) invitationFromBody(req *request) (Invitation, error) {
	if err := a.rate(req.R.Context(), "invitation:"+req.Session.User.ID+":"+clientIP(req.R), 20); err != nil {
		return Invitation{}, err
	}
	m, err := decodeBody(req.W, req.R, "token")
	if err != nil {
		return Invitation{}, err
	}
	token, err := text(m, "token", 32, 128, false, true)
	if err != nil {
		return Invitation{}, err
	}
	if !tokenPattern.MatchString(token) {
		return Invitation{}, invalid("/token", "invalid", "Token tidak valid.")
	}
	v, err := scanInvitation(req.Tx.QueryRow(req.R.Context(), "SELECT "+invitationColumns+" FROM invitations WHERE token_hash=$1 FOR UPDATE", digest(token)))
	if errors.Is(err, pgx.ErrNoRows) {
		return v, hidden()
	}
	if err != nil {
		return v, err
	}
	return v, invitationUsable(v)
}
func (a *App) previewInvitation(req *request) (any, int, error) {
	inv, err := a.invitationFromBody(req)
	if err != nil {
		return nil, 0, err
	}
	var team struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	err = req.Tx.QueryRow(req.R.Context(), "SELECT id,name FROM teams WHERE id=$1", inv.TeamID).Scan(&team.ID, &team.Name)
	return struct {
		Team    any       `json:"team"`
		Role    string    `json:"role"`
		Expires time.Time `json:"expires_at"`
	}{team, "player", inv.ExpiresAt}, 200, err
}
func (a *App) acceptInvitation(req *request) (any, int, error) {
	inv, err := a.invitationFromBody(req)
	if err != nil {
		return nil, 0, err
	}
	var team Team
	err = req.Tx.QueryRow(req.R.Context(), "SELECT id,name,owner_id,created_at FROM teams WHERE id=$1 FOR UPDATE", inv.TeamID).Scan(&team.ID, &team.Name, &team.OwnerID, &team.CreatedAt)
	if err != nil {
		return nil, 0, err
	}
	var exists bool
	err = req.Tx.QueryRow(req.R.Context(), "SELECT EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=$2)", team.ID, req.Session.User.ID).Scan(&exists)
	if err != nil {
		return nil, 0, err
	}
	if exists {
		return nil, 0, problem(409, "already_member", "Anda sudah menjadi anggota tim.")
	}
	var count int
	if err = req.Tx.QueryRow(req.R.Context(), "SELECT count(*) FROM memberships WHERE team_id=$1", team.ID).Scan(&count); err != nil {
		return nil, 0, err
	}
	if count >= 30 {
		return nil, 0, problem(409, "team_full", "Tim sudah memiliki 30 anggota.")
	}
	now := time.Now().UTC()
	u := req.Session.User
	member := Membership{ID: newID(), TeamID: team.ID, User: PublicUser{ID: u.ID, Name: u.Name}, Role: "player", JoinedAt: now}
	_, err = req.Tx.Exec(req.R.Context(), "INSERT INTO memberships(id,team_id,user_id,role,joined_at) VALUES($1,$2,$3,'player',$4)", member.ID, team.ID, u.ID, now)
	if err != nil {
		return nil, 0, err
	}
	_, err = req.Tx.Exec(req.R.Context(), "UPDATE invitations SET accepted_by=$2,accepted_at=$3 WHERE id=$1", inv.ID, u.ID, now)
	return struct {
		ID         string     `json:"invitation_id"`
		Team       Team       `json:"team"`
		Membership Membership `json:"membership"`
	}{inv.ID, team, member}, 200, err
}
