package app

import (
	"bufio"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ListenAddr   string
	DatabaseURL  string
	Origins      []string
	CookieSecure bool
	CursorKey    []byte
	Environment  string
	PollInterval time.Duration
}

// LoadEnv loads an optional local file without overriding explicit environment variables.
// It deliberately does not expand shell expressions or execute file contents.
func LoadEnv(file string) error {
	f, err := os.Open(file)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			return errors.New("invalid env assignment")
		}
		key = strings.TrimSpace(key)
		val = strings.TrimSpace(val)
		if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
			val = val[1 : len(val)-1]
		}
		if _, exists := os.LookupEnv(key); !exists {
			if err := os.Setenv(key, val); err != nil {
				return err
			}
		}
	}
	return scanner.Err()
}
func ConfigFromEnv() (Config, error) {
	c := Config{ListenAddr: os.Getenv("LISTEN_ADDR"), DatabaseURL: os.Getenv("DATABASE_URL"), Environment: os.Getenv("APP_ENV"), CursorKey: []byte(os.Getenv("CURSOR_SIGNING_KEY")), PollInterval: 50 * time.Millisecond}
	if c.ListenAddr == "" {
		c.ListenAddr = "127.0.0.1:8080"
	}
	if c.Environment == "" {
		c.Environment = "development"
	}
	secure := os.Getenv("COOKIE_SECURE")
	if secure == "" {
		secure = "true"
	}
	var err error
	c.CookieSecure, err = strconv.ParseBool(secure)
	if err != nil {
		return c, errors.New("COOKIE_SECURE must be true or false")
	}
	raw := os.Getenv("ALLOWED_ORIGINS")
	if raw == "" && c.Environment == "development" {
		raw = "http://localhost:5173,http://127.0.0.1:5173"
	}
	for _, s := range strings.Split(raw, ",") {
		if s = strings.TrimSpace(s); s != "" {
			c.Origins = append(c.Origins, s)
		}
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is required")
	}
	if len(c.CursorKey) < 32 || strings.Contains(strings.ToLower(string(c.CursorKey)), "replace") {
		return c, errors.New("CURSOR_SIGNING_KEY must contain at least 32 random bytes, not a placeholder")
	}
	if c.Environment != "development" && c.Environment != "production" {
		return c, errors.New("APP_ENV must be development or production")
	}
	host, _, err := net.SplitHostPort(c.ListenAddr)
	if err != nil {
		return c, errors.New("LISTEN_ADDR must be host:port")
	}
	if !c.CookieSecure && (c.Environment != "development" || (host != "localhost" && net.ParseIP(host) != nil && !net.ParseIP(host).IsLoopback()) || (host != "localhost" && net.ParseIP(host) == nil)) {
		return c, errors.New("insecure cookie requires development and loopback listen address")
	}
	if len(c.Origins) == 0 {
		return c, errors.New("ALLOWED_ORIGINS must not be empty")
	}
	for _, origin := range c.Origins {
		u, e := url.Parse(origin)
		if e != nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") || strings.Contains(origin, "*") {
			return c, fmt.Errorf("invalid origin configuration")
		}
		if c.Environment == "production" && u.Scheme != "https" {
			return c, errors.New("production origins must use https")
		}
	}
	return c, nil
}
