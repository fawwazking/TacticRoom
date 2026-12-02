package app

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestHTTPValidationBoundaries(t *testing.T) {
	_, owner, _ := demoTest(t)
	for _, tc := range []struct {
		name, body, media string
		status            int
	}{{"malformed", `{"name":`, "application/json", 400}, {"unknown_field", `{"name":"Valid team","owner_id":"forged"}`, "application/json", 422}, {"null", `{"name":null}`, "application/json", 422}, {"nul", `{"name":"Invalid\u0000name"}`, "application/json", 422}, {"media", `{"name":"Valid team"}`, "text/plain", 415}, {"limit", `{"name":"` + strings.Repeat("a", 65536) + `"}`, "application/json", 413}} {
		t.Run(tc.name, func(t *testing.T) {
			req, err := http.NewRequest("POST", owner.base+"/api/v1/teams", strings.NewReader(tc.body))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Origin", testOrigin)
			req.Header.Set("X-CSRF-Token", owner.csrf)
			req.Header.Set("Content-Type", tc.media)
			response, err := owner.client.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			_, _ = io.Copy(io.Discard, response.Body)
			response.Body.Close()
			if response.StatusCode != tc.status {
				t.Fatalf("status %d want %d", response.StatusCode, tc.status)
			}
		})
	}
}
