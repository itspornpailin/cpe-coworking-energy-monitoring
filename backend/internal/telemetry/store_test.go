package telemetry

import (
	"context"
	"testing"
	"time"
)

func TestRestoreKeepsSavedTimeAndSkipsLiveNodes(t *testing.T) {
	s := NewStore(nil, time.Minute)
	now := time.Now()
	temp := 27.5
	lux := 300.0

	s.live["already_live"] = LiveReading{NodeID: "already_live", ReceivedAt: now}

	got := s.restore([]savedReading{
		{nodeID: "desk_01", recordedAt: now.Add(-10 * time.Minute), temperatureC: &temp, lightLux: &lux},
		{nodeID: "desk_02", recordedAt: now.Add(-3 * time.Hour), temperatureC: &temp},
		{nodeID: "desk_03", recordedAt: now.Add(time.Hour), temperatureC: &temp},
		{nodeID: "already_live", recordedAt: now.Add(-10 * time.Minute), temperatureC: &temp},
	}, now)

	if got != 3 {
		t.Fatalf("restored %d nodes, want 3", got)
	}

	fresh, ok := s.Get("desk_01")
	if !ok || IsStale(fresh, now) || fresh.TemperatureC == nil || *fresh.TemperatureC != 27.5 {
		t.Errorf("a 10-minute-old reading must come back as fresh data: %+v", fresh)
	}

	if old, _ := s.Get("desk_02"); !IsStale(old, now) {
		t.Error("a 3-hour-old reading must stay stale after restore")
	}

	if future, _ := s.Get("desk_03"); future.ReceivedAt.After(now) {
		t.Error("a saved time in the future must be clamped to now")
	}

	if live, _ := s.Get("already_live"); live.TemperatureC != nil {
		t.Error("a node that already sent a message must not be overwritten")
	}
}

func TestSilenceLimits(t *testing.T) {
	now := time.Now()

	for _, c := range []struct {
		name  string
		isAC  bool
		quiet time.Duration
		stale bool
	}{
		{"desk node after 4 missed messages", false, 61 * time.Minute, false},
		{"desk node that stopped", false, 68 * time.Minute, true},
		{"air conditioner after a drop-out", true, 19 * time.Minute, false},
		{"air conditioner that stopped", true, 21 * time.Minute, true},
	} {
		if got := IsStale(LiveReading{IsAC: c.isAC, ReceivedAt: now.Add(-c.quiet)}, now); got != c.stale {
			t.Errorf("%s: stale %v, want %v", c.name, got, c.stale)
		}
	}
}

func TestIsStaleUsesArrivalTimeNotTheDeviceClock(t *testing.T) {
	now := time.Now()

	// The device clock says 1970, but we heard from it just now: not stale.
	fresh := LiveReading{
		UpdatedAt:  time.Unix(0, 0),
		ReceivedAt: now.Add(-5 * time.Second),
	}

	if IsStale(fresh, now) {
		t.Error("a node heard from 5s ago must not be stale")
	}
}

func TestUpdateACMarksTheNodeAsHeardFrom(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true // already registered, so no database is needed

	pulses := 1
	if err := s.UpdateAC(context.Background(), "ac_01", nil, &pulses, time.Now()); err != nil {
		t.Fatal(err)
	}

	reading, ok := s.Get("ac_01")
	if !ok || !reading.IsAC || IsStale(reading, time.Now()) {
		t.Fatalf("fresh AC reading is stale: ok=%v, received %v", ok, reading.ReceivedAt)
	}
}
