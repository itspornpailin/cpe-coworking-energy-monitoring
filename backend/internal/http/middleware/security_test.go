package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

var okHandler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusNoContent)
})

func TestSecurityHeaders(t *testing.T) {
	for _, hsts := range []bool{false, true} {
		rec := httptest.NewRecorder()
		SecurityHeaders(hsts)(okHandler).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))

		for name, want := range map[string]string{
			"X-Content-Type-Options":  "nosniff",
			"X-Frame-Options":         "DENY",
			"Referrer-Policy":         "no-referrer",
			"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
		} {
			if got := rec.Header().Get(name); got != want {
				t.Errorf("hsts=%v %s = %q, want %q", hsts, name, got, want)
			}
		}

		if got := rec.Header().Get("Strict-Transport-Security") != ""; got != hsts {
			t.Errorf("hsts=%v but Strict-Transport-Security present = %v", hsts, got)
		}
	}
}

func TestRequireSameOrigin(t *testing.T) {
	const allowed = "https://dash.example.edu"

	cases := []struct {
		name, method, origin string
		want                 int
	}{
		{"post from the dashboard", http.MethodPost, allowed, http.StatusNoContent},
		{"patch from the dashboard", http.MethodPatch, allowed, http.StatusNoContent},
		{"post from another site", http.MethodPost, "https://evil.example", http.StatusForbidden},
		{"delete from another site", http.MethodDelete, "https://evil.example", http.StatusForbidden},
		{"put from an opaque origin", http.MethodPut, "null", http.StatusForbidden},
		{"post without Origin (curl, server to server)", http.MethodPost, "", http.StatusNoContent},
		{"get from another site is only a read", http.MethodGet, "https://evil.example", http.StatusNoContent},
		{"preflight is left to CORS", http.MethodOptions, "https://evil.example", http.StatusNoContent},
	}

	for _, c := range cases {
		req := httptest.NewRequest(c.method, "/", nil)
		if c.origin != "" {
			req.Header.Set("Origin", c.origin)
		}

		rec := httptest.NewRecorder()
		// A trailing slash in the configured origin must not matter.
		RequireSameOrigin(allowed+"/")(okHandler).ServeHTTP(rec, req)

		if rec.Code != c.want {
			t.Errorf("%s: status = %d, want %d", c.name, rec.Code, c.want)
		}
	}
}
