// People counting: each doorway node sends how many people it has counted in and out since it
// started. The server adds the increases of both doors to one count for the room.
package telemetry

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/domain"
)

// resetHour is when the count starts again from 0 (local time). Students stay in the room until
// about 03:00, so at midnight people are still inside; at 06:00 the room is empty.
const resetHour = 6

// maxDoorRise is the most people one message may add in one direction. The largest seen from
// the hardware was 2. The broker is public, so a sender must not be able to add thousands.
const maxDoorRise = 50

// doorCounts is what a door node said in one message.
type doorCounts struct {
	// The board's own ID. It changes when the board at a door is replaced.
	board string

	in, out int
	at      time.Time
}

// crossedSince returns how many people went in and out between two messages of one door.
// It returns 0 when the two cannot be compared, so now is only a new starting point: the first
// message, a new day, a restarted board (its counts go back to 0), a replaced board, or a rise
// too large to be true.
func crossedSince(previous, now doorCounts) (in, out int) {
	in, out = now.in-previous.in, now.out-previous.out

	if previous.at.Before(countingDayStart(now.at)) ||
		previous.board != now.board ||
		in < 0 || out < 0 ||
		in > maxDoorRise || out > maxDoorRise {

		return 0, 0
	}

	return in, out
}

// CountDoor updates the room's count from the running totals a door node sent.
func (s *Store) CountDoor(
	ctx context.Context,
	nodeID string,
	board string,
	in int,
	out int,
	at time.Time,
) error {
	s.doorMu.Lock()
	defer s.doorMu.Unlock()

	previous, now := s.doors[nodeID], doorCounts{board: board, in: in, out: out, at: at}
	peopleIn, peopleOut := crossedSince(previous, now)

	if peopleIn+peopleOut > 0 {
		// After a failed save the old totals stay, so the next message counts these people.
		if err := s.RecordDoor(ctx, nodeID, peopleIn, peopleOut, at); err != nil {
			return err
		}
	} else if previous.in != in || previous.out != out {
		log.Printf("door %s: counting starts from %d in, %d out (was %d, %d)",
			nodeID, in, out, previous.in, previous.out)
	}

	s.doors[nodeID] = now

	return nil
}

// RecordDoor stores the people who went through a door, one event each, and updates the
// room's count, which never goes below zero. Only door nodes already registered in
// sensor_nodes are accepted.
func (s *Store) RecordDoor(
	ctx context.Context,
	nodeID string,
	in int,
	out int,
	at time.Time,
) error {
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

	// A crossing just after the reset hour must not add to the previous day's count.
	if err := resetIfNewDay(ctx, tx, at); err != nil {
		return err
	}

	// In before out, so people who only passed through do not make an empty room negative.
	for i := range in + out {
		eventType, delta := domain.OccupancyOneIn, 1
		if i >= in {
			eventType, delta = domain.OccupancyOneOut, -1
		}

		var countAfter int

		if err := tx.QueryRow(ctx, `
UPDATE room_occupancy
SET current_count = GREATEST(0, current_count + $1), updated_at = $2
RETURNING current_count;`,
			delta, at,
		).Scan(&countAfter); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
INSERT INTO occupancy_events (node_id, event_type, delta, count_after, measured_at)
VALUES ($1, $2, $3, $4, $5);`,
			nodeID, string(eventType), delta, countAfter, normalizeTime(at),
		); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

// ResetOccupancyIfNewDay sets the count to 0 once a new counting day has started (server time).
// Door counters drift: a missed or doubled crossing stays in the count until it is reset,
// so people-counting systems reset every day. This one does it at resetHour.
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

// resetIfNewDay stores the reset as a door-less manual_adjustment at resetHour, so the
// graph drops to 0 there. It does nothing when the count already changed since then or is 0.
func resetIfNewDay(ctx context.Context, tx pgx.Tx, now time.Time) error {
	dayStart := countingDayStart(now)

	var count int

	err := tx.QueryRow(ctx, `
SELECT current_count FROM room_occupancy
WHERE updated_at < $1 AND current_count > 0
FOR UPDATE;`, dayStart).Scan(&count)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
INSERT INTO occupancy_events (node_id, event_type, delta, count_after, measured_at, received_at)
VALUES (NULL, 'manual_adjustment', $1, 0, $2, $2);`, -count, dayStart); err != nil {
		return err
	}

	_, err = tx.Exec(ctx, `UPDATE room_occupancy SET current_count = 0, updated_at = $1;`, dayStart)

	return err
}

// countingDayStart returns the latest resetHour at or before t.
func countingDayStart(t time.Time) time.Time {
	start := time.Date(t.Year(), t.Month(), t.Day(), resetHour, 0, 0, 0, t.Location())
	if t.Before(start) {
		return start.AddDate(0, 0, -1)
	}

	return start
}
