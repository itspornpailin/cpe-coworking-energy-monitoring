package telemetry

import (
	"context"
	"testing"
	"time"
)

// The vibration sensor drops in and out while the air conditioner runs.
func TestUpdateACStaysOnThroughShortDropouts(t *testing.T) {
	s := NewStore(nil, time.Minute)
	s.known["ac_01"] = true

	// ON while most recent samples are ON, a tie keeps the last answer.
	raw := []bool{true, true, false, true, false, false, true, true, true}
	for i, sample := range raw {
		if err := s.UpdateAC(context.Background(), "ac_01", nil, &sample, time.Now()); err != nil {
			t.Fatal(err)
		}
		if reading, _ := s.Get("ac_01"); !*reading.IsRunning {
			t.Fatalf("sample %d: shown OFF while running", i)
		}
	}

	for _, bucket := range s.buckets {
		if bucket.RunningSamples != bucket.ACSamples {
			t.Errorf("hourly log counts %d of %d ON", bucket.RunningSamples, bucket.ACSamples)
		}
	}
}

// The state is decided on the first message and then once every ten minutes, from what most
// messages of those ten minutes said.
func TestACStateIsDecidedEveryTenMinutes(t *testing.T) {
	s := NewStore(nil, time.Minute)
	start := time.Now()

	var state *bool
	var decidedAt time.Time
	send := func(minute int, running bool) {
		value := s.voteLocked("ac_01", start.Add(time.Duration(minute)*time.Minute), running, state)
		state, decidedAt = &value, s.acDecidedAt["ac_01"]
	}
	want := func(when string, running bool, minute int) {
		t.Helper()
		if *state != running || !decidedAt.Equal(start.Add(time.Duration(minute)*time.Minute)) {
			t.Errorf("%s: running %v decided at +%v", when, *state, decidedAt.Sub(start))
		}
	}

	send(0, true)
	want("first message", true, 0)

	for minute := 1; minute < 10; minute++ {
		send(minute, false)
	}
	want("switched off, before the next decision", true, 0)

	send(10, false)
	want("ten minutes on", false, 10)

	// Five ON and five OFF: the previous state stays.
	for minute := 11; minute <= 20; minute++ {
		send(minute, minute%2 == 0)
	}
	want("tie", false, 20)

	send(90, true)
	want("after a long silence", true, 90)
}
