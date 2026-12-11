package mocksensors

import (
	"context"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const historyDays = 7

// Ratings of the demo air conditioners, so the energy estimate and graph have numbers.
var demoCapacityBtuH = [acCount]int{12000, 12000, 18000, 18000, 24000, 24000, 18000}

// backfill gives a fresh development database a week of history, so the people and energy
// graphs have something to show straight away. It never overwrites what is already stored.
func backfill(ctx context.Context, db *pgxpool.Pool, now time.Time) error {
	if err := backfillACLogs(ctx, db, now); err != nil {
		return err
	}

	return backfillPeople(ctx, db, now)
}

// acOnMinutes is how long demo air conditioner i was ON in the hour starting at t. It follows
// ACRunning, but a running unit cycles its compressor, and weekends are mostly off.
func acOnMinutes(i int, t time.Time) float64 {
	if !ACRunning(i, t) {
		return 0
	}

	if day := t.Weekday(); (day == time.Saturday || day == time.Sunday) && rand.Float64() < 0.7 {
		return 0
	}

	if rand.Float64() < 0.55 {
		return 60
	}

	return float64(25 + rand.IntN(31))
}

func backfillACLogs(ctx context.Context, db *pgxpool.Pool, now time.Time) error {
	batch := &pgx.Batch{}

	for i := range acCount {
		batch.Queue(`
INSERT INTO ac_specs (node_id, brand, capacity_btu_h, seer)
VALUES ($1, 'Demo', $2, 13)
ON CONFLICT (node_id) DO NOTHING;`, acID(i), demoCapacityBtuH[i])

		end := now.Truncate(time.Hour)

		for t := end.Add(-historyDays * 24 * time.Hour); t.Before(end); t = t.Add(time.Hour) {
			minutes := acOnMinutes(i, t)

			batch.Queue(`
INSERT INTO sensor_hourly_logs (node_id, is_running, ac_on_minutes, sample_count, recorded_at)
VALUES ($1, $2, $3, 60, $4)
ON CONFLICT (node_id, recorded_at) DO NOTHING;`, acID(i), minutes > 30, minutes, t)
		}
	}

	return sendBatch(ctx, db, batch)
}

// backfillPeople replays a week of door crossings through the same walk the live mock uses.
// It runs only on an empty history, then sets the room count to where the replay ended.
func backfillPeople(ctx context.Context, db *pgxpool.Pool, now time.Time) error {
	var hasHistory bool

	if err := db.QueryRow(ctx, `
SELECT EXISTS (SELECT 1 FROM occupancy_events WHERE received_at < $1);`,
		now.Add(-3*time.Hour),
	).Scan(&hasHistory); err != nil {
		return err
	}

	if hasHistory {
		return nil
	}

	batch := &pgx.Batch{}
	count := 0
	end := now.Truncate(time.Minute)

	for t := end.Add(-historyDays * 24 * time.Hour); t.Before(end); t = t.Add(time.Minute) {
		for k, step := range crossings(count, DoorTarget(t)) {
			count += step

			door := "door_left"
			if rand.IntN(2) == 1 {
				door = "door_right"
			}

			kind := "one_in"
			if step < 0 {
				kind = "one_out"
			}

			batch.Queue(`
INSERT INTO occupancy_events (node_id, event_type, delta, count_after, measured_at, received_at)
VALUES ($1, $2, $3, $4, $5, $5);`,
				door, kind, step, count, t.Add(time.Duration(k)*15*time.Second))
		}
	}

	batch.Queue(`UPDATE room_occupancy SET current_count = $1, updated_at = $2;`, count, end)

	return sendBatch(ctx, db, batch)
}

func sendBatch(ctx context.Context, db *pgxpool.Pool, batch *pgx.Batch) error {
	results := db.SendBatch(ctx, batch)
	defer results.Close()

	for range batch.Len() {
		if _, err := results.Exec(); err != nil {
			return err
		}
	}

	return nil
}
