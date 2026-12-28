package telemetry

import (
	"context"
	"testing"
	"time"
)

// Any pulse is ON at once. OFF needs 5 zeros in a row; fewer keep the last state and the time
// it was decided.
func TestACStateFollowsPulseCount(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true

	steps := []struct {
		pulses  int
		state   string
		decided bool
	}{
		{0, "unknown", false}, // nothing known yet, one zero is not enough
		{1, "ON", true},
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{17, "ON", true}, // the zeros before this no longer count
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{1, "ON", true},
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{0, "OFF", true},
		{0, "OFF", true},
		{1, "ON", true},
	}

	noVibration := 0
	var last LiveReading
	for i, step := range steps {
		time.Sleep(time.Millisecond) // Windows clock ticks are coarse; times must differ
		if err := s.UpdateAC(context.Background(), "ac_01", &noVibration, &step.pulses, time.Now()); err != nil {
			t.Fatal(err)
		}
		got, _ := s.Get("ac_01")

		state := "unknown"
		if got.IsRunning != nil {
			state = map[bool]string{true: "ON", false: "OFF"}[*got.IsRunning]
		}
		if state != step.state {
			t.Errorf("step %d (%d pulses): %s, want %s", i, step.pulses, state, step.state)
		}
		if decided := !got.DecidedAt.Equal(last.DecidedAt); decided != step.decided {
			t.Errorf("step %d (%d pulses): decided %v, want %v", i, step.pulses, decided, step.decided)
		}
		if !got.ReceivedAt.After(last.ReceivedAt) {
			t.Errorf("step %d: received time did not move", i)
		}
		last = got
	}

	for _, bucket := range s.buckets {
		if bucket.SampleCount > len(steps)-1 {
			t.Errorf("the hourly log counts %d samples; the unknown one must be left out", bucket.SampleCount)
		}
	}
}

// Vibration alone does not tell ON from OFF: the sensor is heard from, but has no state.
func TestVibrationAloneGivesNoState(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true

	vibration, pulses := 1, 9
	send := func(pulseCount *int) LiveReading {
		if err := s.UpdateAC(context.Background(), "ac_01", &vibration, pulseCount, time.Now()); err != nil {
			t.Fatal(err)
		}
		reading, _ := s.Get("ac_01")
		return reading
	}

	if got := send(nil); got.IsRunning != nil || !got.DecidedAt.IsZero() || got.ReceivedAt.IsZero() {
		t.Errorf("vibration only: %+v", got)
	}
	if len(s.buckets) != 0 {
		t.Error("an unknown state was counted in the hourly log")
	}

	// A board that goes back to old firmware must not show its last state forever.
	send(&pulses)
	if got := send(nil); got.IsRunning != nil || !got.DecidedAt.IsZero() {
		t.Errorf("vibration only after pulses: %+v", got)
	}
}
