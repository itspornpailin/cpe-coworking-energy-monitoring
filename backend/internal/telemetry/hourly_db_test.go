package telemetry

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// A restart in the middle of an hour must keep the samples saved before it.
// Runs only against a throwaway database that has the migrations applied:
// TEST_DATABASE_URL=postgres://... go test ./internal/telemetry
func TestHourSplitByRestartIsCombined(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	run := func(pulseCounts ...int) {
		store := NewStore(db, time.Minute) // a new store is what a restart leaves
		for _, pulses := range pulseCounts {
			vibration := min(pulses, 1)
			if err := store.UpdateAC(ctx, "ac9", &vibration, &pulses, time.Now()); err != nil {
				t.Fatal(err)
			}
		}
		if err := store.FlushAll(ctx); err != nil {
			t.Fatal(err)
		}
		if len(store.buckets) != 0 {
			t.Fatalf("%d buckets left after FlushAll", len(store.buckets))
		}
	}

	if _, err := db.Exec(ctx, `DELETE FROM sensor_hourly_logs WHERE node_id = 'ac9'`); err != nil {
		t.Fatal(err)
	}

	run(1, 1, 1)
	run(0, 0, 0, 0, 0) // the first four settle nothing after a restart, so they are not counted

	var samples int
	var onMinutes, raw float64
	var running bool
	if err := db.QueryRow(ctx, `SELECT sample_count, ac_on_minutes, vibration_raw, is_running
		FROM sensor_hourly_logs WHERE node_id = 'ac9'`).Scan(&samples, &onMinutes, &raw, &running); err != nil {
		t.Fatal(err)
	}
	if samples != 4 || onMinutes != 45 || raw != 0.75 || running {
		t.Errorf("samples %d, on minutes %v, raw %v, running %v; want 4, 45, 0.75, false",
			samples, onMinutes, raw, running)
	}
}

// Runs the real restore query, on the same throwaway database.
func TestRestoreLiveBringsBackACState(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	if _, err := db.Exec(ctx, `DELETE FROM sensor_messages WHERE sensor IN ('vibration/ac95', 'vibration/ac96')`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO sensor_messages (sensor, received_at, payload) VALUES
('vibration/ac95', NOW() - INTERVAL '1 minute', '{"pulse_count":7}'),
('vibration/ac95', NOW() - INTERVAL '2 minutes', '{"pulse_count":40}'),
('vibration/ac96', NOW() - INTERVAL '2 days', '{"pulse_count":40}')`); err != nil {
		t.Fatal(err)
	}

	store := NewStore(db, time.Minute)
	if err := store.RestoreLive(ctx); err != nil {
		t.Fatal(err)
	}

	if got, _ := store.Get("ac95"); got.IsRunning == nil || !*got.IsRunning || IsStale(got, time.Now()) {
		t.Errorf("ac95 = %+v, want ON", got)
	}
	if _, ok := store.Get("ac96"); ok {
		t.Error("a message from 2 days ago was restored")
	}
}
