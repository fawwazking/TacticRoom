package app

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

func teamMembership(ctx context.Context, tx pgx.Tx, teamID, userID string) (TeamMembership, error) {
	var v TeamMembership
	err := tx.QueryRow(ctx, `SELECT t.id,t.name,t.owner_id,t.created_at,m.id,m.team_id,u.id,u.name,m.role,m.joined_at FROM teams t JOIN memberships m ON m.team_id=t.id JOIN users u ON u.id=m.user_id WHERE t.id=$1 AND m.user_id=$2`, teamID, userID).Scan(&v.Team.ID, &v.Team.Name, &v.Team.OwnerID, &v.Team.CreatedAt, &v.Membership.ID, &v.Membership.TeamID, &v.Membership.User.ID, &v.Membership.User.Name, &v.Membership.Role, &v.Membership.JoinedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, hidden()
	}
	return v, err
}
func (a *App) getTeam(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	return v, 200, err
}
func (a *App) createTeam(req *request) (any, int, error) {
	m, err := decodeBody(req.W, req.R, "name")
	if err != nil {
		return nil, 0, err
	}
	name, err := text(m, "name", 2, 60, true, true)
	if err != nil {
		return nil, 0, err
	}
	now := time.Now().UTC()
	u := req.Session.User
	t := Team{ID: newID(), Name: name, OwnerID: u.ID, CreatedAt: now}
	member := Membership{ID: newID(), TeamID: t.ID, User: PublicUser{ID: u.ID, Name: u.Name}, Role: "owner", JoinedAt: now}
	if _, err = req.Tx.Exec(req.R.Context(), "INSERT INTO teams(id,name,owner_id,created_at) VALUES($1,$2,$3,$4)", t.ID, t.Name, t.OwnerID, t.CreatedAt); err != nil {
		return nil, 0, err
	}
	_, err = req.Tx.Exec(req.R.Context(), "INSERT INTO memberships(id,team_id,user_id,role,joined_at) VALUES($1,$2,$3,'owner',$4)", member.ID, t.ID, u.ID, now)
	return TeamMembership{Team: t, Membership: member}, 201, err
}
func (a *App) listTeams(req *request) (any, int, error) {
	p, err := a.pagination(req)
	if err != nil {
		return nil, 0, err
	}
	bounded, t, id := p.bounds()
	rows, err := req.Tx.Query(req.R.Context(), `SELECT t.id,t.name,t.owner_id,t.created_at,m.id,m.team_id,u.id,u.name,m.role,m.joined_at FROM teams t JOIN memberships m ON m.team_id=t.id JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND (NOT $2 OR (t.created_at,t.id)<($3,$4)) ORDER BY t.created_at DESC,t.id DESC LIMIT $5`, req.Session.User.ID, bounded, t, id, p.Limit+1)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []TeamMembership{}
	for rows.Next() {
		var v TeamMembership
		if err = rows.Scan(&v.Team.ID, &v.Team.Name, &v.Team.OwnerID, &v.Team.CreatedAt, &v.Membership.ID, &v.Membership.TeamID, &v.Membership.User.ID, &v.Membership.User.Name, &v.Membership.Role, &v.Membership.JoinedAt); err != nil {
			return nil, 0, err
		}
		items = append(items, v)
	}
	return pageOf(a, p, items, func(v TeamMembership) (time.Time, string) { return v.Team.CreatedAt, v.Team.ID }), 200, rows.Err()
}
func (a *App) listMembers(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	p, err := a.pagination(req)
	if err != nil {
		return nil, 0, err
	}
	bounded, t, id := p.bounds()
	rows, err := req.Tx.Query(req.R.Context(), `SELECT m.id,m.team_id,u.id,u.name,m.role,m.joined_at FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.team_id=$1 AND (NOT $2 OR (m.joined_at,m.id)>($3,$4)) ORDER BY m.joined_at,m.id LIMIT $5`, v.Team.ID, bounded, t, id, p.Limit+1)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []Membership{}
	for rows.Next() {
		var m Membership
		if err = rows.Scan(&m.ID, &m.TeamID, &m.User.ID, &m.User.Name, &m.Role, &m.JoinedAt); err != nil {
			return nil, 0, err
		}
		items = append(items, m)
	}
	return pageOf(a, p, items, func(m Membership) (time.Time, string) { return m.JoinedAt, m.ID }), 200, rows.Err()
}
func (a *App) removeMember(req *request) (any, int, error) {
	v, err := teamMembership(req.R.Context(), req.Tx, req.R.PathValue("team_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	if err = ownerOnly(v.Membership); err != nil {
		return nil, 0, err
	}
	var user, role string
	err = req.Tx.QueryRow(req.R.Context(), "SELECT user_id,role FROM memberships WHERE team_id=$1 AND id=$2 FOR UPDATE", v.Team.ID, req.R.PathValue("membership_id")).Scan(&user, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 204, nil
	}
	if err != nil {
		return nil, 0, err
	}
	if role == "owner" {
		return nil, 0, forbidden()
	}
	_, err = req.Tx.Exec(req.R.Context(), "DELETE FROM memberships WHERE team_id=$1 AND id=$2", v.Team.ID, req.R.PathValue("membership_id"))
	if err != nil {
		return nil, 0, err
	}
	_, err = req.Tx.Exec(req.R.Context(), "DELETE FROM socket_presence WHERE user_id=$1 AND tactic_id IN (SELECT id FROM tactics WHERE team_id=$2)", user, v.Team.ID)
	return nil, 204, err
}
