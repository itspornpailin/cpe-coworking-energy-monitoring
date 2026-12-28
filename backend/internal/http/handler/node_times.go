package handler

import (
	"net/http"
	"time"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"
)

// nodeTime is when a sensor's shown value last changed hands (updated) and when the server
// last heard from it (received). They differ only for air conditioners, because not every
// message settles ON or OFF. Updated is null until the first one that does.
type nodeTime struct {
	Updated  *time.Time `json:"updated"`
	Received time.Time  `json:"received"`
}

func updatedTime(reading telemetry.LiveReading, nodeType string) *time.Time {
	if !reading.DecidedAt.IsZero() {
		return &reading.DecidedAt
	}
	if nodeType == "ac" {
		return nil
	}
	return &reading.ReceivedAt
}

// Times returns both for each sensor. A node with no message is left out. Doors only send
// when someone passes, so theirs comes from the stored events.
func (h *NodeHandler) Times(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query(r.Context(), `
SELECT n.node_id, n.node_type, (SELECT MAX(e.received_at) FROM occupancy_events e WHERE e.node_id = n.node_id)
FROM sensor_nodes n
WHERE n.is_active;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load sensor times")
		return
	}
	defer rows.Close()

	times := map[string]nodeTime{}

	for rows.Next() {
		var nodeID, nodeType string
		var doorEvent *time.Time

		if err := rows.Scan(&nodeID, &nodeType, &doorEvent); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read a sensor time")
			return
		}

		if reading, ok := h.live.Get(nodeID); ok {
			times[nodeID] = nodeTime{Updated: updatedTime(reading, nodeType), Received: reading.ReceivedAt}
		} else if doorEvent != nil {
			times[nodeID] = nodeTime{Updated: doorEvent, Received: *doorEvent}
		}
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read sensor times")
		return
	}

	writeLightingJSON(w, http.StatusOK, times)
}
