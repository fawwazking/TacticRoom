package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestValidationAndCanonicalCoordinates(t *testing.T) {
	for _, tc := range []struct {
		raw   string
		valid bool
	}{{"1.0", true}, {"1e0", true}, {"1.0000000000000000001", false}, {`"1"`, false}} {
		_, err := integer(object{"base_version": json.RawMessage(tc.raw)}, "base_version", 1, 2147483647, true)
		if (err == nil) != tc.valid {
			t.Fatalf("integer %s: %v", tc.raw, err)
		}
	}
	for _, tc := range []struct {
		raw   string
		want  float64
		valid bool
	}{{"1.005", 1.01, true}, {"99.995", 100, true}, {"100.0000000000000000001", 0, false}, {"-1e-1000000000", 0, false}, {"1e-1000000000", 0, true}, {"-0e1000000000", 0, true}} {
		got, err := coordinate(object{"x": json.RawMessage(tc.raw)}, "x", "/players/0")
		if (err == nil) != tc.valid || tc.valid && got != tc.want {
			t.Fatalf("decimal %s: %v %v", tc.raw, got, err)
		}
	}
	players := presetPlayers("4-3-3")
	players[6].X = 43.125
	got, err := playersValue(marshal(players))
	if err != nil || got[6].X != 43.13 {
		t.Fatalf("rounding: %v %v", got, err)
	}
	for _, tc := range []struct {
		name string
		edit func([]Player)
	}{{"coordinate", func(p []Player) { p[0].X = 100.001 }}, {"duplicate_marker", func(p []Player) { p[1].MarkerID = p[0].MarkerID }}, {"duplicate_shirt", func(p []Player) { p[1].ShirtNumber = p[0].ShirtNumber }}, {"empty_label", func(p []Player) { p[0].Label = " \t" }}} {
		t.Run(tc.name, func(t *testing.T) {
			p := presetPlayers("4-3-3")
			tc.edit(p)
			if _, err := playersValue(marshal(p)); err == nil {
				t.Fatal("expected invalid players")
			}
		})
	}
	raw := marshal(players)
	var values []map[string]any
	_ = json.Unmarshal(raw, &values)
	delete(values[0], "x")
	if _, err := playersValue(marshal(values)); err == nil {
		t.Fatal("missing x accepted as zero")
	}
	if _, err := arrowsValue(json.RawMessage(`[{"arrow_id":"a","start_x":1,"start_y":1,"end_x":1,"end_y":1}]`)); err == nil {
		t.Fatal("zero arrow accepted")
	}
	for _, bad := range []string{`{"a":null}`, `{"unknown":1}`, `[]`, `null`} {
		if _, err := parseObject([]byte(bad), []string{"a"}, ""); err == nil {
			t.Fatal("invalid object accepted")
		}
	}
	m := object{"body": marshal(strings.Repeat("⚽", 1000))}
	if _, err := text(m, "body", 1, 1000, true, true); err != nil {
		t.Fatal("Unicode code points miscounted")
	}
	m["body"] = marshal(strings.Repeat("⚽", 1001))
	if _, err := text(m, "body", 1, 1000, true, true); err == nil {
		t.Fatal("overlong Unicode text accepted")
	}
}
func TestPasswordHash(t *testing.T) {
	hash, err := hashPassword("a demo password 123")
	if err != nil {
		t.Fatal(err)
	}
	if hash == "a demo password 123" || !checkPassword(hash, "a demo password 123") || checkPassword(hash, "wrong") || checkPassword("malformed", "x") {
		t.Fatal("password verification")
	}
}
func TestInvitationTerminalPriority(t *testing.T) {
	for _, status := range []string{"accepted", "revoked", "expired"} {
		err := invitationUsable(Invitation{Status: status})
		if e, ok := err.(*APIError); !ok || e.Status != 410 {
			t.Fatal("terminal invitation accepted")
		}
	}
	if invitationUsable(Invitation{Status: "pending"}) != nil {
		t.Fatal("pending invitation rejected")
	}
}
