package app

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

const commentColumns = "c.id,c.tactic_id,u.id,u.name,c.body,c.client_request_id::text,c.created_at"

func scanComment(row scanner) (Comment, error) {
	var c Comment
	err := row.Scan(&c.ID, &c.TacticID, &c.Author.ID, &c.Author.Name, &c.Body, &c.ClientRequestID, &c.CreatedAt)
	return c, err
}
func (a *App) commentsPage(ctx context.Context, tx pgx.Tx, tacticID string, p pagination) (Page[Comment], error) {
	bounded, t, id := p.bounds()
	rows, err := tx.Query(ctx, "SELECT "+commentColumns+` FROM comments c JOIN users u ON u.id=c.author_id WHERE c.tactic_id=$1 AND c.deleted_at IS NULL AND (NOT $2 OR (c.created_at,c.id)<($3,$4)) ORDER BY c.created_at DESC,c.id DESC LIMIT $5`, tacticID, bounded, t, id, p.Limit+1)
	if err != nil {
		return Page[Comment]{}, err
	}
	defer rows.Close()
	items := []Comment{}
	for rows.Next() {
		c, e := scanComment(rows)
		if e != nil {
			return Page[Comment]{}, e
		}
		items = append(items, c)
	}
	return pageOf(a, p, items, func(c Comment) (time.Time, string) { return c.CreatedAt, c.ID }), rows.Err()
}
func (a *App) listComments(req *request) (any, int, error) {
	t, _, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	p, err := a.pagination(req)
	if err != nil {
		return nil, 0, err
	}
	page, err := a.commentsPage(req.R.Context(), req.Tx, t.ID, p)
	return page, 200, err
}
func (a *App) createComment(req *request) (any, int, error) {
	t, _, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	m, err := decodeBody(req.W, req.R, "body", "client_request_id")
	if err != nil {
		return nil, 0, err
	}
	body, err := text(m, "body", 1, 1000, true, true)
	if err != nil {
		return nil, 0, err
	}
	key, err := uuidValue(m, "client_request_id")
	if err != nil {
		return nil, 0, err
	}
	var oldID, oldHash string
	var deleted *time.Time
	err = req.Tx.QueryRow(req.R.Context(), "SELECT id,body_hash,deleted_at FROM comments WHERE tactic_id=$1 AND author_id=$2 AND client_request_id=$3", t.ID, req.Session.User.ID, key).Scan(&oldID, &oldHash, &deleted)
	replay := err == nil
	if replay {
		if deleted != nil {
			return nil, 0, problem(409, "comment_deleted", "Komentar dengan request ini telah dihapus.")
		}
		if oldHash != digest(body) {
			return nil, 0, problem(409, "idempotency_key_reused", "client_request_id sudah digunakan dengan isi berbeda.")
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, err
	} else {
		oldID = newID()
		_, err = req.Tx.Exec(req.R.Context(), "INSERT INTO comments(id,tactic_id,author_id,body,body_hash,client_request_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)", oldID, t.ID, req.Session.User.ID, body, digest(body), key, time.Now().UTC())
		if err != nil {
			return nil, 0, err
		}
	}
	c, err := scanComment(req.Tx.QueryRow(req.R.Context(), "SELECT "+commentColumns+" FROM comments c JOIN users u ON u.id=c.author_id WHERE c.id=$1", oldID))
	if err != nil {
		return nil, 0, err
	}
	status := 200
	if !replay {
		status = 201
		err = appendEvent(req.R.Context(), req.Tx, t, "comment.created", struct {
			Comment Comment `json:"comment"`
		}{c})
	}
	return struct {
		Comment  Comment `json:"comment"`
		Replayed bool    `json:"replayed"`
	}{c, replay}, status, err
}
func (a *App) deleteComment(req *request) (any, int, error) {
	t, _, err := tacticAccess(req.R.Context(), req.Tx, req.R.PathValue("tactic_id"), req.Session.User.ID)
	if err != nil {
		return nil, 0, err
	}
	var author string
	var deleted *time.Time
	err = req.Tx.QueryRow(req.R.Context(), "SELECT author_id,deleted_at FROM comments WHERE id=$1 AND tactic_id=$2 FOR UPDATE", req.R.PathValue("comment_id"), t.ID).Scan(&author, &deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, hidden()
	}
	if err != nil {
		return nil, 0, err
	}
	if author != req.Session.User.ID {
		return nil, 0, forbidden()
	}
	if deleted != nil {
		return nil, 204, nil
	}
	now := time.Now().UTC()
	_, err = req.Tx.Exec(req.R.Context(), "UPDATE comments SET body=NULL,deleted_at=$2 WHERE id=$1", req.R.PathValue("comment_id"), now)
	if err != nil {
		return nil, 0, err
	}
	err = appendEvent(req.R.Context(), req.Tx, t, "comment.deleted", struct {
		ID string    `json:"comment_id"`
		At time.Time `json:"deleted_at"`
	}{req.R.PathValue("comment_id"), now})
	return nil, 204, err
}
