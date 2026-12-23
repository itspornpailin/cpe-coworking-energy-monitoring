package handler

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// Refused before the database is touched, so a nil one is enough.
func TestSetColorRefusesColoursOutsideThePalette(t *testing.T) {
	for _, body := range []string{`{"color":"#ff0000"}`, `{"color":""}`, `{}`} {
		route := chi.NewRouteContext()
		route.URLParams.Add("zoneID", "1")
		r := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
		w := httptest.NewRecorder()

		(&EnvironmentHandler{}).SetColor(w, r)

		if w.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d", body, w.Code)
		}
	}
}
