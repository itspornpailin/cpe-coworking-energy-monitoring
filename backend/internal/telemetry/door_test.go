package telemetry

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCrossedSince(t *testing.T) {
	morning := time.Date(2026, 12, 29, 9, 0, 0, 0, time.Local)
	previous := doorCounts{board: "a", in: 10, out: 8, at: morning}

	for name, tc := range map[string]struct {
		previous, now doorCounts
		in, out       int
	}{
		"first message":              {doorCounts{}, doorCounts{"a", 10, 8, morning}, 0, 0},
		"repeated message":           {previous, doorCounts{"a", 10, 8, morning}, 0, 0},
		"one in":                     {previous, doorCounts{"a", 11, 8, morning}, 1, 0},
		"two out":                    {previous, doorCounts{"a", 10, 10, morning}, 0, 2},
		"both ways in one message":   {previous, doorCounts{"a", 11, 9, morning}, 1, 1},
		"back after hours offline":   {previous, doorCounts{"a", 14, 11, morning.Add(8 * time.Hour)}, 4, 3},
		"board restarted":            {previous, doorCounts{"a", 0, 0, morning}, 0, 0},
		"restarted, only in is less": {previous, doorCounts{"a", 2, 9, morning}, 0, 0},
		"board replaced":             {previous, doorCounts{"b", 12, 9, morning}, 0, 0},
		"after midnight, same count": {previous, doorCounts{"a", 12, 9, morning.Add(15 * time.Hour)}, 2, 1},
		"just before the reset":      {previous, doorCounts{"a", 12, 9, morning.Add(21*time.Hour - time.Second)}, 2, 1},
		"at the reset":               {previous, doorCounts{"a", 12, 9, morning.Add(21 * time.Hour)}, 0, 0},
		"largest believable rise":    {previous, doorCounts{"a", 60, 58, morning}, 50, 50},
		"unbelievable rise":          {previous, doorCounts{"a", 61, 8, morning}, 0, 0},
	} {
		if in, out := crossedSince(tc.previous, tc.now); in != tc.in || out != tc.out {
			t.Errorf("%s: %d in, %d out; want %d in, %d out", name, in, out, tc.in, tc.out)
		}
	}
}

// Runs only against a throwaway database that has the migrations applied:
// TEST_DATABASE_URL=postgres://... go test ./internal/telemetry
func TestRecordDoorKeepsTheRoomCount(t *testing.T) {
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

	// Tests of other packages run at the same time and change the same room count.
	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock(1)"); err != nil {
		t.Fatal(err)
	}

	if _, err := db.Exec(ctx, "UPDATE room_occupancy SET current_count = 0"); err != nil {
		t.Fatal(err)
	}

	s := NewStore(db, time.Minute)

	// Leaving an empty room must not give a negative count.
	for _, step := range []struct {
		node    string
		in, out int
		want    int
	}{
		{"door_left", 0, 1, 0},
		{"door_left", 1, 0, 1},
		{"door_right", 2, 1, 2},
		{"door_right", 0, 1, 1},
	} {
		if err := s.RecordDoor(ctx, step.node, step.in, step.out, time.Now()); err != nil {
			t.Fatal(err)
		}

		var count int
		if err := db.QueryRow(ctx, "SELECT current_count FROM room_occupancy").Scan(&count); err != nil {
			t.Fatal(err)
		}

		if count != step.want {
			t.Fatalf("after %+v: count %d, want %d", step, count, step.want)
		}
	}

	if err := s.RecordDoor(ctx, "door_unknown", 1, 0, time.Now()); err == nil {
		t.Error("unregistered door accepted")
	}

	var lastAfter int
	if err := db.QueryRow(ctx,
		"SELECT count_after FROM occupancy_events ORDER BY id DESC LIMIT 1").Scan(&lastAfter); err != nil {
		t.Fatal(err)
	}
	if lastAfter != 1 {
		t.Errorf("last event count_after %d, want 1", lastAfter)
	}

	resetEvents := func() int {
		var n int
		if err := db.QueryRow(ctx, `
SELECT COUNT(*) FROM occupancy_events
WHERE event_type = 'manual_adjustment' AND node_id IS NULL AND count_after = 0`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := resetEvents()

	// Someone still counted from yesterday: the next day starts at 0.
	if _, err := db.Exec(ctx,
		"UPDATE room_occupancy SET updated_at = NOW() - INTERVAL '1 day'"); err != nil {
		t.Fatal(err)
	}

	if err := s.ResetOccupancyIfNewDay(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}

	var count int
	if err := db.QueryRow(ctx, "SELECT current_count FROM room_occupancy").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Errorf("count after the new-day reset %d, want 0", count)
	}

	// Running it again the same day changes nothing.
	if err := s.ResetOccupancyIfNewDay(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}

	if added := resetEvents() - before; added != 1 {
		t.Errorf("%d reset events stored, want 1", added)
	}
}

// A save that fails must not lose the crossing: the next message has to count it.
func TestCountDoorRetriesAfterAFailedSave(t *testing.T) {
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

	// Tests of other packages run at the same time and change the same room count.
	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock(1)"); err != nil {
		t.Fatal(err)
	}

	if _, err := db.Exec(ctx, "UPDATE room_occupancy SET current_count = 0, updated_at = NOW()"); err != nil {
		t.Fatal(err)
	}

	s := NewStore(db, time.Minute)
	now := time.Now()

	if err := s.CountDoor(ctx, "door_left", "a", 5, 5, now); err != nil {
		t.Fatal(err)
	}

	cancelled, cancel := context.WithCancel(ctx)
	cancel()

	if err := s.CountDoor(cancelled, "door_left", "a", 6, 5, now); err == nil {
		t.Fatal("the save did not fail")
	}

	if err := s.CountDoor(ctx, "door_left", "a", 6, 5, now); err != nil {
		t.Fatal(err)
	}

	var count int
	if err := db.QueryRow(ctx, "SELECT current_count FROM room_occupancy").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Errorf("count %d, want 1", count)
	}
}
