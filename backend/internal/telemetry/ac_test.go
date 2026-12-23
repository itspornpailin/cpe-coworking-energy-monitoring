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

func TestACVoteUsesOnlyTheWindow(t *testing.T) {
	s := NewStore(nil, time.Minute)
	start := time.Now()

	on, off := true, false
	for i := range 5 {
		s.voteLocked("ac_01", start.Add(time.Duration(i)*time.Minute), true, &on)
	}

	// Switched off: OFF wins once it is more than half of the last ten minutes.
	got := on
	for i := 5; i < 11; i++ {
		got = s.voteLocked("ac_01", start.Add(time.Duration(i)*time.Minute), false, &got)
	}
	if got != off {
		t.Error("still ON after six OFF samples against four ON in the window")
	}

	if !s.voteLocked("ac_01", start.Add(time.Hour), true, &off) {
		t.Error("samples from an hour ago still counted")
	}
}
