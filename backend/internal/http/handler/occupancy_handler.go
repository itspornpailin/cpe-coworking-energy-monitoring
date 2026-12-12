package handler

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// OccupancyHandler serves the people count kept from the two door counters. Public.
type OccupancyHandler struct {
	db *pgxpool.Pool
}

func NewOccupancyHandler(db *pgxpool.Pool) *OccupancyHandler {
	return &OccupancyHandler{db: db}
}

type doorNode struct {
	NodeID string   `json:"nodeId"`
	Name   string   `json:"name"`
	X      *float64 `json:"x"`
	Y      *float64 `json:"y"`
}

type occupancyResponse struct {
	Count     int        `json:"count"`
	UpdatedAt time.Time  `json:"updatedAt"`
	Doors     []doorNode `json:"doors"`
}

// Current returns how many people are in the room and where the door counters are.
func (h *OccupancyHandler) Current(w http.ResponseWriter, r *http.Request) {
	var result occupancyResponse

	if err := h.db.QueryRow(r.Context(),
		`SELECT current_count, updated_at FROM room_occupancy;`,
	).Scan(&result.Count, &result.UpdatedAt); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the people count")
		return
	}

	rows, err := h.db.Query(r.Context(), `
SELECT node_id, COALESCE(NULLIF(name, ''), node_id), x_pos, y_pos
FROM sensor_nodes
WHERE node_type = 'door' AND is_active
ORDER BY node_id;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the doors")
		return
	}
	defer rows.Close()

	result.Doors = []doorNode{}

	for rows.Next() {
		var d doorNode
		if err := rows.Scan(&d.NodeID, &d.Name, &d.X, &d.Y); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read a door")
			return
		}
		result.Doors = append(result.Doors, d)
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read the doors")
		return
	}

	writeLightingJSON(w, http.StatusOK, result)
}

type occupancyPoint struct {
	At    time.Time `json:"at"`
	Count int       `json:"count"`
}

type occupancyHistoryResponse struct {
	Hours  int              `json:"hours"`
	Points []occupancyPoint `json:"points"`
}

// History returns the count after every change in the last ?hours= (default 24), as a
// step line: one point at the start, one per crossing or midnight reset, one at now.
func (h *OccupancyHandler) History(w http.ResponseWriter, r *http.Request) {
	hours, ok := parseHours(r.URL.Query().Get("hours"))
	if !ok {
		writeLightingError(w, http.StatusBadRequest, "hours must be a whole number from 1 to 2232")
		return
	}

	ctx := r.Context()
	now := time.Now()
	from := now.Add(-time.Duration(hours) * time.Hour)

	// The count when the range starts; 0 if nothing was recorded before it.
	start := 0

	err := h.db.QueryRow(ctx, `
SELECT count_after FROM occupancy_events
WHERE count_after IS NOT NULL AND received_at < $1
ORDER BY received_at DESC, id DESC
LIMIT 1;`, from).Scan(&start)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the people count")
		return
	}

	result := occupancyHistoryResponse{
		Hours:  hours,
		Points: []occupancyPoint{{At: from, Count: start}},
	}

	rows, err := h.db.Query(ctx, `
SELECT received_at, count_after FROM occupancy_events
WHERE count_after IS NOT NULL AND received_at >= $1
ORDER BY received_at, id;`, from)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the people count")
		return
	}
	defer rows.Close()

	last := start

	for rows.Next() {
		var p occupancyPoint
		if err := rows.Scan(&p.At, &p.Count); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read the people count")
			return
		}
		result.Points = append(result.Points, p)
		last = p.Count
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read the people count")
		return
	}

	result.Points = append(result.Points, occupancyPoint{At: now, Count: last})

	writeLightingJSON(w, http.StatusOK, result)
}
