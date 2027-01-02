package telemetry

import (
	"context"
	"testing"
	"time"
)

// 5 pulses or more is ON at once. OFF needs 5 zeros in a row. Anything else keeps the last state
// and the time it was decided.
func TestACStateFollowsPulseCount(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true

	steps := []struct {
		pulses  int
		state   string
		decided bool
	}{
		{0, "unknown", false}, // nothing known yet, one zero is not enough
		{4, "unknown", false}, // too weak to say ON
		{5, "ON", true},
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{17, "ON", true}, // the zeros before this no longer count
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{1, "ON", false}, // weak: stays ON, and the zeros must start again
		{0, "ON", false}, {0, "ON", false}, {0, "ON", false}, {0, "ON", false},
		{0, "OFF", true},
		{0, "OFF", true},
		{1, "OFF", false}, {4, "OFF", false}, // a stray pulse does not turn it ON
		{5, "ON", true},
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
		if bucket.SampleCount > len(steps)-2 {
			t.Errorf("the hourly log counts %d samples; the unknown ones must be left out", bucket.SampleCount)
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

	// One message without pulse_count is not a reason to forget the state.
	send(&pulses)
	if got := send(nil); got.IsRunning == nil || !*got.IsRunning || got.DecidedAt.IsZero() {
		t.Errorf("one message without pulses: %+v", got)
	}

	// A board that goes back to old firmware must not show its last state forever.
	s.acPulseAt["ac_01"] = time.Now().Add(-acStaleAfter - time.Second)
	if got := send(nil); got.IsRunning != nil || !got.DecidedAt.IsZero() {
		t.Errorf("vibration only after pulses: %+v", got)
	}
}

// A restart must bring back the state, the count of zeros and the times, and count nothing twice.
func TestReplayRestoresACs(t *testing.T) {
	s := NewStore(nil, time.Minute)
	now := time.Now()

	var saved []savedMessage
	add := func(node, payload string) {
		at := now.Add(time.Duration(len(saved)-100) * time.Second)
		saved = append(saved, savedMessage{"vibration/" + node, at, payload})
	}

	add("ac1", `{"vibration":1,"pulse_count":40}`)
	add("ac1", `{"vibration":1,"pulse_count":7}`)
	add("ac2", `{"pulse_count":40}`)
	for range 4 {
		add("ac2", `{"pulse_count":0}`)
	}
	add("ac3", `{"vibration":1}`)
	for _, refused := range []string{`{"pulse_count":"x"}`, `{"pulse_count":-1}`, `{"vibration":2,"pulse_count":0}`, `{}`} {
		add("ac2", refused)
	}
	s.replayAC(saved)

	ac1, _ := s.Get("ac1")
	if ac1.IsRunning == nil || !*ac1.IsRunning || !ac1.DecidedAt.Equal(saved[1].receivedAt) ||
		!ac1.ReceivedAt.Equal(saved[1].receivedAt) || IsStale(ac1, now) {
		t.Errorf("weak vibration after ON: %+v", ac1)
	}
	if ac3, _ := s.Get("ac3"); ac3.IsRunning != nil {
		t.Errorf("no pulse_count, but a state: %+v", ac3)
	}
	if len(s.buckets) != 0 {
		t.Error("old messages were counted again in the hourly log")
	}

	// The 4 zeros still count, so the next one is OFF.
	if ac2, _ := s.Get("ac2"); ac2.IsRunning == nil || !*ac2.IsRunning {
		t.Errorf("4 zeros: %+v", ac2)
	}
	s.known["ac2"] = true
	zero := 0
	if err := s.UpdateAC(context.Background(), "ac2", nil, &zero, now); err != nil {
		t.Fatal(err)
	}
	if ac2, _ := s.Get("ac2"); ac2.IsRunning == nil || *ac2.IsRunning {
		t.Errorf("5 zeros: %+v", ac2)
	}
}
