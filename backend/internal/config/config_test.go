package config

import "testing"

func setBase(t *testing.T) {
	t.Helper()
	t.Setenv("DATABASE_URL", "postgres://u:p@localhost:5432/db")
	t.Setenv("APP_ENV", "development")
	t.Setenv("FRONTEND_ORIGIN", "")
	t.Setenv("TRUST_PROXY", "")
}

func TestLoadRejectsUnknownAppEnv(t *testing.T) {
	setBase(t)
	t.Setenv("APP_ENV", "prod")

	if _, err := Load(); err == nil {
		t.Fatal("APP_ENV=prod must be rejected: it would silently leave the cookie without Secure")
	}
}

func TestLoadProductionNeedsHTTPSOrigin(t *testing.T) {
	bad := []string{"", "http://dash.example.edu", "*", "https://dash.example.edu/app", "dash.example.edu"}

	for _, origin := range bad {
		setBase(t)
		t.Setenv("APP_ENV", "production")
		t.Setenv("FRONTEND_ORIGIN", origin)

		if _, err := Load(); err == nil {
			t.Errorf("FRONTEND_ORIGIN=%q accepted in production", origin)
		}
	}

	setBase(t)
	t.Setenv("APP_ENV", "production")
	t.Setenv("FRONTEND_ORIGIN", "https://dash.example.edu")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("valid production config rejected: %v", err)
	}
	if !cfg.CookieSecure {
		t.Error("CookieSecure must be true in production")
	}
}

func TestLoadTrustProxyDefaultsOff(t *testing.T) {
	setBase(t)

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.TrustProxy {
		t.Error("TrustProxy must default to false")
	}

	t.Setenv("TRUST_PROXY", "true")
	cfg, err = Load()
	if err != nil || !cfg.TrustProxy {
		t.Errorf("TRUST_PROXY=true: TrustProxy = %v, err = %v", cfg.TrustProxy, err)
	}
}
