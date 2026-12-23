package handler

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// The palette the dashboard offers; frontend/src/lib/zones.ts holds the hex values.
var zoneColorNames = map[string]bool{
	"red": true, "orange": true, "yellow": true, "green": true, "blue": true, "indigo": true, "violet": true,
	"pastel-red": true, "pastel-orange": true, "pastel-yellow": true, "pastel-green": true,
	"pastel-blue": true, "pastel-indigo": true, "pastel-violet": true,
}

type zoneColorRequest struct {
	Color string `json:"color"`
}

// SetColor changes a zone's colour for every visitor.
func (h *EnvironmentHandler) SetColor(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "zoneID"), 10, 64)
	if err != nil || id <= 0 {
		writeLightingError(w, http.StatusBadRequest, "invalid zone id")
		return
	}

	var req zoneColorRequest
	if !decodeAdminJSON(w, r, &req) {
		return
	}
	if !zoneColorNames[req.Color] {
		writeLightingError(w, http.StatusBadRequest, "unknown colour")
		return
	}

	tag, err := h.db.Exec(r.Context(),
		`UPDATE zones SET color = $2, updated_at = NOW() WHERE id = $1`, id, req.Color)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to change the colour")
		return
	}
	if tag.RowsAffected() == 0 {
		writeLightingError(w, http.StatusNotFound, "zone not found")
		return
	}

	writeLightingJSON(w, http.StatusOK, map[string]any{"areaId": id, "color": req.Color})
}
