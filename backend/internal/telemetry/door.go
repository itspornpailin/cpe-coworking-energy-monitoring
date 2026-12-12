// People counting: each doorway node reports one person going IN or OUT, and the server
// keeps the count for the room. The nodes' own counters are ignored, because each door
// only knows about itself.
package telemetry

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/domain"
)

// doorEvent turns the direction a door node sends into the event to store.
func doorEvent(direction string) (domain.OccupancyEventType, int, error) {
	switch strings.ToUpper(strings.TrimSpace(direction)) {
	case "IN":
		return domain.OccupancyOneIn, 1, nil
	case "OUT":
		return domain.OccupancyOneOut, -1, nil
	}

	return "", 0, fmt.Errorf("direction must be IN or OUT")
}

// RecordDoor stores one crossing and updates the room's count, which never goes
// below zero. Only door nodes already registered in sensor_nodes are accepted.
func (s *Store) RecordDoor(
	ctx context.Context,
	nodeID string,
	direction string,
	measuredAt time.Time,
) error {
	eventType, delta, err := doorEvent(direction)
	if err != nil {
		return err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var registered bool

	if err := tx.QueryRow(ctx, `
SELECT EXISTS (
    SELECT 1 FROM sensor_nodes
    WHERE node_id = $1 AND node_type = 'door' AND is_active
);`, nodeID).Scan(&registered); err != nil {
		return err
	}

	if !registered {
		return fmt.Errorf("unregistered door node %q", nodeID)
	}

	// A crossing just after midnight must not add to yesterday's count.
	if err := resetIfNewDay(ctx, tx, time.Now()); err != nil {
		return err
	}

	var countAfter int

	if err := tx.QueryRow(ctx, `
UPDATE room_occupancy
SET current_count = GREATEST(0, current_count + $1), updated_at = NOW()
RETURNING current_count;`,
		delta,
	).Scan(&countAfter); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
INSERT INTO occupancy_events (node_id, event_type, delta, count_after, measured_at)
VALUES ($1, $2, $3, $4, $5);`,
		nodeID, string(eventType), delta, countAfter, normalizeTime(measuredAt),
	); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

// ResetOccupancyIfNewDay sets the count to 0 once a new day has started (server time).
// Door counters drift: a missed or doubled crossing stays in the count until it is reset,
// so people-counting systems reset every day, by default at midnight.
func (s *Store) ResetOccupancyIfNewDay(ctx context.Context, now time.Time) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := resetIfNewDay(ctx, tx, now); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

// resetIfNewDay stores the reset as a door-less manual_adjustment at midnight, so the
// graph drops to 0 there. It does nothing when the count already changed today or is 0.
func resetIfNewDay(ctx context.Context, tx pgx.Tx, now time.Time) error {
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())

	var count int

	err := tx.QueryRow(ctx, `
SELECT current_count FROM room_occupancy
WHERE updated_at < $1 AND current_count > 0
FOR UPDATE;`, midnight).Scan(&count)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
INSERT INTO occupancy_events (node_id, event_type, delta, count_after, measured_at, received_at)
VALUES (NULL, 'manual_adjustment', $1, 0, $2, $2);`, -count, midnight); err != nil {
		return err
	}

	_, err = tx.Exec(ctx, `UPDATE room_occupancy SET current_count = 0, updated_at = $1;`, midnight)

	return err
}
