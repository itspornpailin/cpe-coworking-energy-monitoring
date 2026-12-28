package httpserver

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/config"
)

func TestSensorLogNeedsAnAdmin(t *testing.T) {
	router := NewRouter(config.Config{FrontendOrigin: "http://localhost:5173"}, time.Now(), nil, nil)

	for _, path := range []string{"/admin/sensor-log", "/admin/sensor-log/2026-12-28", "/admin/sensor-log.csv"} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1"+path, nil))

		if rec.Code != http.StatusUnauthorized {
			t.Errorf("guest GET %s: status %d, want 401", path, rec.Code)
		}
	}
}
