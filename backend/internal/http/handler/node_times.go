package handler

import (
	"net/http"
	"time"
)

// Times returns when the server last heard from each sensor. A node with no message is left
// out. Doors only send when someone passes, so theirs comes from the stored events.
func (h *NodeHandler) Times(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query(r.Context(), `
SELECT n.node_id, (SELECT MAX(e.received_at) FROM occupancy_events e WHERE e.node_id = n.node_id)
FROM sensor_nodes n
WHERE n.is_active;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load sensor times")
		return
	}
	defer rows.Close()

	times := map[string]time.Time{}

	for rows.Next() {
		var nodeID string
		var doorEvent *time.Time

		if err := rows.Scan(&nodeID, &doorEvent); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read a sensor time")
			return
		}

		if reading, ok := h.live.Get(nodeID); ok {
			times[nodeID] = reading.ReceivedAt
		} else if doorEvent != nil {
			times[nodeID] = *doorEvent
		}
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read sensor times")
		return
	}

	writeLightingJSON(w, http.StatusOK, times)
}
