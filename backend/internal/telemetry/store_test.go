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

func TestSmoothInterval(t *testing.T) {
	if got := smoothInterval(0, 10*time.Second); got != 10*time.Second {
		t.Errorf("first gap should be used as is, got %v", got)
	}

	if got := smoothInterval(10*time.Second, 20*time.Second); got != 13*time.Second {
		t.Errorf("0.7*10s + 0.3*20s = 13s, got %v", got)
	}

	// A node that was offline for hours must not inflate its normal interval.
	if got := smoothInterval(10*time.Second, 3*time.Hour); got != 10*time.Second {
		t.Errorf("long gap should be ignored, got %v", got)
	}

	// A 15-minute node with a few seconds of jitter must still teach its interval.
	if got := smoothInterval(0, 15*time.Minute+10*time.Second); got != 15*time.Minute+10*time.Second {
		t.Errorf("15-minute gap should be learned, got %v", got)
	}

	if got := smoothInterval(10*time.Second, 0); got != 10*time.Second {
		t.Errorf("zero gap should be ignored, got %v", got)
	}
}

func TestStaleAfterFollowsTheNodesOwnRhythm(t *testing.T) {
	cases := []struct {
		name     string
		interval time.Duration
		want     time.Duration
	}{
		{"unknown interval uses the default", 0, defaultStaleAfter},
		{"3 missed messages", 20 * time.Second, 60 * time.Second},
		{"very chatty node still gets the minimum", time.Second, minStaleAfter},
		{"15-minute battery node gets 45 minutes", 15 * time.Minute, 45 * time.Minute},
		{"very slow node is capped", time.Hour, maxStaleAfter},
	}

	for _, c := range cases {
		if got := StaleAfter(LiveReading{Interval: c.interval}); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestIsStaleUsesArrivalTimeNotTheDeviceClock(t *testing.T) {
	now := time.Now()

	// The device clock says 1970, but we heard from it just now: not stale.
	fresh := LiveReading{
		UpdatedAt:  time.Unix(0, 0),
		ReceivedAt: now.Add(-5 * time.Second),
		Interval:   10 * time.Second,
	}

	if IsStale(fresh, now) {
		t.Error("a node heard from 5s ago must not be stale")
	}

	silent := LiveReading{
		ReceivedAt: now.Add(-2 * time.Minute),
		Interval:   10 * time.Second,
	}

	if !IsStale(silent, now) {
		t.Error("a 10s node silent for 2 minutes must be stale")
	}
}

func TestUpdateACMarksTheNodeAsHeardFrom(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true // already registered, so no database is needed

	running := true
	if err := s.UpdateAC(context.Background(), "ac_01", nil, &running, time.Now()); err != nil {
		t.Fatal(err)
	}

	reading, ok := s.Get("ac_01")
	if !ok || IsStale(reading, time.Now()) {
		t.Fatalf("fresh AC reading is stale: ok=%v, received %v", ok, reading.ReceivedAt)
	}
}
