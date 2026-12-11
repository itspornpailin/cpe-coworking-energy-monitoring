package middleware

import (
	"net/http"
	"strings"
)

// SecurityHeaders adds headers that stop a browser from guessing content types,
// framing the API, or leaking the page address. hsts is for production over HTTPS only:
// browsers ignore it on plain HTTP, and it must stay off while developing on http://localhost.
func SecurityHeaders(hsts bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			header := w.Header()

			header.Set("X-Content-Type-Options", "nosniff")
			header.Set("X-Frame-Options", "DENY")
			header.Set("Referrer-Policy", "no-referrer")
			// The API only returns JSON, so it needs no scripts, styles or frames at all.
			header.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")

			if hsts {
				header.Set("Strict-Transport-Security", "max-age=31536000")
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequireSameOrigin blocks cross-site request forgery: a browser always sends Origin on
// POST, PUT, PATCH and DELETE, so a request that names any site other than the dashboard is refused.
// Requests without Origin (curl, scripts) are allowed: they cannot ride on a victim's cookie.
func RequireSameOrigin(allowedOrigin string) func(http.Handler) http.Handler {
	allowedOrigin = strings.TrimRight(allowedOrigin, "/")

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				next.ServeHTTP(w, r)
				return
			}

			if origin := r.Header.Get("Origin"); origin != "" && origin != allowedOrigin {
				writeAuthorizationError(w, http.StatusForbidden, "request origin not allowed")
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}
