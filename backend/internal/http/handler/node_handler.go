package handler

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	appmiddleware "github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/http/middleware"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"
)

// Size of the room drawing's coordinate space (its SVG viewBox).
const (
	planWidth  = 870.0
	planHeight = 496.0
)

type NodeHandler struct {
	db   *pgxpool.Pool
	live *telemetry.Store
}

func NewNodeHandler(db *pgxpool.Pool, live *telemetry.Store) *NodeHandler {
	return &NodeHandler{db: db, live: live}
}

type nodeResponse struct {
	NodeID string `json:"nodeId"`
	Name   string `json:"name"`

	X *float64 `json:"x"`
	Y *float64 `json:"y"`

	ZoneID   *int64  `json:"zoneId"`
	ZoneCode *string `json:"zoneCode"`

	LightLux     *float64   `json:"lightLux"`
	TemperatureC *float64   `json:"temperatureC"`
	UpdatedAt    *time.Time `json:"updatedAt"`

	// Stale is true when the node has not reported recently (or never).
	Stale bool `json:"stale"`
}

// List returns every environment node with its position, zone and latest reading.
func (h *NodeHandler) List(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query(r.Context(), `
SELECT n.node_id, n.name, n.x_pos, n.y_pos, z.id, z.code
FROM sensor_nodes n
LEFT JOIN zone_sensor_assignments a ON a.node_id = n.node_id
LEFT JOIN zones z ON z.id = a.zone_id
WHERE n.node_type = 'environment' AND n.is_active
ORDER BY n.node_id;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load nodes")
		return
	}
	defer rows.Close()

	nodes := []nodeResponse{}
	now := time.Now()

	for rows.Next() {
		var n nodeResponse
		var name *string

		if err := rows.Scan(&n.NodeID, &name, &n.X, &n.Y, &n.ZoneID, &n.ZoneCode); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read node")
			return
		}

		n.Name = n.NodeID
		if name != nil && *name != "" {
			n.Name = *name
		}

		n.Stale = true

		if reading, ok := h.live.Get(n.NodeID); ok {
			updated := reading.UpdatedAt
			n.UpdatedAt = &updated
			n.LightLux = reading.LightLux
			n.TemperatureC = reading.TemperatureC
			n.Stale = telemetry.IsStale(reading, now)
		}

		nodes = append(nodes, n)
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read nodes")
		return
	}

	writeLightingJSON(w, http.StatusOK, nodes)
}

type acUnitStatus struct {
	NodeID string `json:"nodeId"`
	Name   string `json:"name"`

	X *float64 `json:"x"`
	Y *float64 `json:"y"`

	// Null when the node has not reported recently (or never).
	Running *bool `json:"running"`
}

// ACUnits returns every air conditioner with its position and ON/OFF state.
// Public: it shows no energy figures, which stay admin-only.
func (h *NodeHandler) ACUnits(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query(r.Context(), `
SELECT node_id, COALESCE(NULLIF(name, ''), node_id), x_pos, y_pos
FROM sensor_nodes
WHERE node_type = 'ac' AND is_active
ORDER BY node_id;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load air conditioners")
		return
	}
	defer rows.Close()

	units := []acUnitStatus{}
	now := time.Now()

	for rows.Next() {
		var u acUnitStatus

		if err := rows.Scan(&u.NodeID, &u.Name, &u.X, &u.Y); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read air conditioner")
			return
		}

		if reading, ok := h.live.Get(u.NodeID); ok && !telemetry.IsStale(reading, now) {
			u.Running = reading.IsRunning
		}

		units = append(units, u)
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read air conditioners")
		return
	}

	writeLightingJSON(w, http.StatusOK, units)
}

type setNodeZoneRequest struct {
	// null removes the node from its zone.
	ZoneID *int64 `json:"zoneId"`
}

// SetZone moves a node to a zone, or removes it from every zone (zoneId = null).
func (h *NodeHandler) SetZone(w http.ResponseWriter, r *http.Request) {
	var req setNodeZoneRequest
	if !decodeAdminJSON(w, r, &req) {
		return
	}

	nodeID := chi.URLParam(r, "nodeID")
	ctx := r.Context()

	tx, err := h.db.Begin(ctx)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to update node")
		return
	}
	defer tx.Rollback(ctx)

	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM sensor_nodes WHERE node_id = $1 AND node_type = 'environment')`,
		nodeID).Scan(&exists); err != nil || !exists {
		writeLightingError(w, http.StatusNotFound, "node not found")
		return
	}

	if _, err := tx.Exec(ctx,
		`DELETE FROM zone_sensor_assignments WHERE node_id = $1`, nodeID); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to update node")
		return
	}

	if req.ZoneID != nil {
		_, err := tx.Exec(ctx,
			`INSERT INTO zone_sensor_assignments (zone_id, node_id) VALUES ($1, $2)`,
			*req.ZoneID, nodeID)

		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" { // foreign key: no such zone
			writeLightingError(w, http.StatusNotFound, "zone not found")
			return
		}
		if err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to update node")
			return
		}
	}

	if err := tx.Commit(ctx); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to update node")
		return
	}

	writeLightingJSON(w, http.StatusOK, map[string]any{"nodeId": nodeID, "zoneId": req.ZoneID})
}

type setNodePositionRequest struct {
	// Both null removes the node from the drawing.
	X *float64 `json:"x"`
	Y *float64 `json:"y"`
}

// validPosition reports whether x and y are either both unset or both inside the drawing.
func validPosition(x, y *float64) bool {
	if x == nil || y == nil {
		return x == nil && y == nil
	}

	return !math.IsNaN(*x) && !math.IsNaN(*y) &&
		*x >= 0 && *x <= planWidth &&
		*y >= 0 && *y <= planHeight
}

// SetPosition places a node on the room drawing.
func (h *NodeHandler) SetPosition(w http.ResponseWriter, r *http.Request) {
	var req setNodePositionRequest
	if !decodeAdminJSON(w, r, &req) {
		return
	}

	if !validPosition(req.X, req.Y) {
		writeLightingError(w, http.StatusBadRequest,
			"x and y must both be set inside the drawing (870 x 496) or both be null")
		return
	}

	nodeID := chi.URLParam(r, "nodeID")

	tag, err := h.db.Exec(r.Context(), `
UPDATE sensor_nodes
SET x_pos = $2, y_pos = $3, updated_at = NOW()
WHERE node_id = $1 AND node_type IN ('environment', 'ac', 'door');`,
		nodeID, req.X, req.Y)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to update node")
		return
	}
	if tag.RowsAffected() == 0 {
		writeLightingError(w, http.StatusNotFound, "node not found")
		return
	}

	writeLightingJSON(w, http.StatusOK, map[string]any{"nodeId": nodeID, "x": req.X, "y": req.Y})
}

// nodeLabel cleans a label typed by an admin. An empty result means "remove my label".
func nodeLabel(name string) (string, bool) {
	if strings.TrimSpace(name) == "" {
		return "", true
	}

	return cleanZoneName(name)
}

// SetName saves the signed-in admin's own display name for a sensor or air conditioner.
// Other admins keep their own names. The node id (from the MQTT topic) never changes.
func (h *NodeHandler) SetName(w http.ResponseWriter, r *http.Request) {
	admin, ok := appmiddleware.AdminFromContext(r)
	if !ok {
		writeLightingError(w, http.StatusUnauthorized, "authentication required")
		return
	}

	var req zoneNameRequest
	if !decodeAdminJSON(w, r, &req) {
		return
	}

	nodeID := chi.URLParam(r, "nodeID")

	name, ok := nodeLabel(req.Name)
	if !ok {
		writeLightingError(w, http.StatusBadRequest, "name must be 1-60 characters")
		return
	}

	if name == "" {
		if _, err := h.db.Exec(r.Context(),
			`DELETE FROM admin_node_labels WHERE user_id = $1 AND node_id = $2`,
			admin.ID, nodeID); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to rename node")
			return
		}

		writeLightingJSON(w, http.StatusOK, map[string]any{"nodeId": nodeID, "name": nil})
		return
	}

	tag, err := h.db.Exec(r.Context(), `
INSERT INTO admin_node_labels (user_id, node_id, name)
SELECT $1, node_id, $3
FROM sensor_nodes
WHERE node_id = $2 AND node_type IN ('environment', 'ac')
ON CONFLICT (user_id, node_id) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW();`,
		admin.ID, nodeID, name)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to rename node")
		return
	}
	if tag.RowsAffected() == 0 {
		writeLightingError(w, http.StatusNotFound, "node not found")
		return
	}

	writeLightingJSON(w, http.StatusOK, map[string]any{"nodeId": nodeID, "name": name})
}

// Labels returns the signed-in admin's own names, as { nodeId: name }.
func (h *NodeHandler) Labels(w http.ResponseWriter, r *http.Request) {
	admin, ok := appmiddleware.AdminFromContext(r)
	if !ok {
		writeLightingError(w, http.StatusUnauthorized, "authentication required")
		return
	}

	rows, err := h.db.Query(r.Context(),
		`SELECT node_id, name FROM admin_node_labels WHERE user_id = $1`, admin.ID)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load names")
		return
	}
	defer rows.Close()

	labels := map[string]string{}

	for rows.Next() {
		var nodeID, name string
		if err := rows.Scan(&nodeID, &name); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read names")
			return
		}

		labels[nodeID] = name
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read names")
		return
	}

	writeLightingJSON(w, http.StatusOK, labels)
}

// decodeAdminJSON reads a small JSON body into dst and writes the error response itself.
func decodeAdminJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if !hasJSONContentType(r) {
		writeLightingError(w, http.StatusUnsupportedMediaType, "content type must be application/json")
		return false
	}

	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	defer r.Body.Close()

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()

	if err := decoder.Decode(dst); err != nil {
		writeLightingError(w, http.StatusBadRequest, "invalid request body")
		return false
	}

	return true
}
