package app

import (
	"os"
	"path/filepath"
	"testing"
)

func TestConfigSafetyAndEnv(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("LISTEN_ADDR", "127.0.0.1:8080")
	t.Setenv("DATABASE_URL", "postgres://example.invalid/demo")
	t.Setenv("ALLOWED_ORIGINS", "http://localhost:5173")
	t.Setenv("COOKIE_SECURE", "false")
	t.Setenv("CURSOR_SIGNING_KEY", "unit-test-only-random-key-0123456789abcdef")
	if _, err := ConfigFromEnv(); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ key, value string }{{"LISTEN_ADDR", "0.0.0.0:8080"}, {"APP_ENV", "production"}, {"ALLOWED_ORIGINS", "*"}, {"CURSOR_SIGNING_KEY", "REPLACE_WITH_RANDOM_KEY"}} {
		t.Run(tc.key, func(t *testing.T) {
			t.Setenv(tc.key, tc.value)
			if _, err := ConfigFromEnv(); err == nil {
				t.Fatal("unsafe configuration accepted")
			}
		})
	}
	t.Setenv("TACTICROOM_ENV_TEST", "already-set")
	file := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(file, []byte("TACTICROOM_ENV_TEST=from-file\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := LoadEnv(file); err != nil {
		t.Fatal(err)
	}
	if os.Getenv("TACTICROOM_ENV_TEST") != "already-set" {
		t.Fatal("dotenv overwrote explicit environment")
	}
}
