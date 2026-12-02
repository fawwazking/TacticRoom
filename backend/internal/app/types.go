package app

import (
	"encoding/json"
	"fmt"
	"time"
)

type PublicUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type User struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}
type Team struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	OwnerID   string    `json:"owner_id"`
	CreatedAt time.Time `json:"created_at"`
}
type Membership struct {
	ID       string     `json:"id"`
	TeamID   string     `json:"team_id"`
	User     PublicUser `json:"user"`
	Role     string     `json:"role"`
	JoinedAt time.Time  `json:"joined_at"`
}
type TeamMembership struct {
	Team       Team       `json:"team"`
	Membership Membership `json:"membership"`
}
type Player struct {
	MarkerID    string  `json:"marker_id"`
	ShirtNumber int     `json:"shirt_number"`
	Label       string  `json:"label"`
	X           float64 `json:"x"`
	Y           float64 `json:"y"`
}
type Arrow struct {
	ArrowID string  `json:"arrow_id"`
	StartX  float64 `json:"start_x"`
	StartY  float64 `json:"start_y"`
	EndX    float64 `json:"end_x"`
	EndY    float64 `json:"end_y"`
}
type Tactic struct {
	ID             string     `json:"id"`
	TeamID         string     `json:"team_id"`
	Title          string     `json:"title"`
	Phase          string     `json:"phase"`
	Formation      string     `json:"formation"`
	Instructions   string     `json:"instructions"`
	Status         string     `json:"status"`
	Version        int        `json:"version"`
	Players        []Player   `json:"players"`
	Arrows         []Arrow    `json:"arrows"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	UpdatedBy      string     `json:"updated_by"`
	SharedAt       *time.Time `json:"shared_at"`
	LastMutationID string     `json:"last_mutation_id"`
}
type TacticMutation struct {
	Tactic           Tactic `json:"tactic"`
	ClientMutationID string `json:"client_mutation_id"`
}
type Invitation struct {
	ID         string     `json:"id"`
	TeamID     string     `json:"team_id"`
	Role       string     `json:"role"`
	Status     string     `json:"status"`
	CreatedAt  time.Time  `json:"created_at"`
	ExpiresAt  time.Time  `json:"expires_at"`
	AcceptedBy *string    `json:"accepted_by"`
	AcceptedAt *time.Time `json:"accepted_at"`
	RevokedAt  *time.Time `json:"revoked_at"`
}
type Comment struct {
	ID              string     `json:"id"`
	TacticID        string     `json:"tactic_id"`
	Author          PublicUser `json:"author"`
	Body            string     `json:"body"`
	ClientRequestID string     `json:"client_request_id"`
	CreatedAt       time.Time  `json:"created_at"`
}
type PageInfo struct {
	NextCursor *string `json:"next_cursor"`
	HasMore    bool    `json:"has_more"`
}
type Page[T any] struct {
	Items []T      `json:"items"`
	Page  PageInfo `json:"page"`
}
type Presence struct {
	User            PublicUser `json:"user"`
	Role            string     `json:"role"`
	ConnectionCount int        `json:"connection_count"`
	IsEditing       bool       `json:"is_editing"`
}
type Event struct {
	EventID         string    `json:"event_id"`
	Sequence        int64     `json:"sequence"`
	TacticID        string    `json:"tactic_id"`
	Type            string    `json:"type"`
	Version         int       `json:"version"`
	Payload         any       `json:"payload"`
	ServerTimestamp time.Time `json:"server_timestamp"`
}
type FieldError struct {
	Path    string `json:"path"`
	Code    string `json:"code"`
	Message string `json:"message"`
}
type APIError struct {
	Status  int          `json:"-"`
	Code    string       `json:"code"`
	Message string       `json:"message"`
	Fields  []FieldError `json:"fields,omitempty"`
	Details any          `json:"details,omitempty"`
}

func (e *APIError) Error() string { return fmt.Sprintf("%d %s", e.Status, e.Code) }
func problem(status int, code, message string) error {
	return &APIError{Status: status, Code: code, Message: message}
}
func invalid(field, code, message string) error {
	return &APIError{Status: 422, Code: "validation_failed", Message: "Periksa data yang dikirim.", Fields: []FieldError{{Path: field, Code: code, Message: message}}}
}
func hidden() error    { return problem(404, "not_found", "Resource tidak ditemukan.") }
func forbidden() error { return problem(403, "forbidden", "Aksi ini tidak diizinkan.") }
func unauthenticated() error {
	return problem(401, "unauthenticated", "Sesi tidak berlaku. Silakan masuk kembali.")
}
func marshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}
