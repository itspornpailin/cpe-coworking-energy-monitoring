package mocksensors

import (
	"math/rand/v2"
	"testing"
	"time"
)

func at(hour, minute int) time.Time {
	return time.Date(2026, 11, 25, hour, minute, 0, 0, time.Local)
}

func TestSampleStaysInRange(t *testing.T) {
	for _, n := range nodes {
		for h := 0; h < 24; h++ {
			lux, temp := Sample(n, at(h, 0))

			if lux < 0 {
				t.Errorf("%s at %02d:00: negative lux %v", n.ID, h, lux)
			}

			if temp < 20 || temp > 32 {
				t.Errorf("%s at %02d:00: implausible temperature %v", n.ID, h, temp)
			}
		}
	}
}

func TestLampsFollowOfficeHours(t *testing.T) {
	n := nodes[0]

	night, _ := Sample(n, at(2, 0))
	if night != 0 {
		t.Errorf("night lux should be 0, got %v", night)
	}

	before, _ := Sample(n, at(8, 0))
	after, _ := Sample(n, at(9, 0))
	if after-before < n.Lamp {
		t.Errorf("lamps should add at least %v lux after 08:30 (before %v, after %v)", n.Lamp, before, after)
	}
}

func TestNodesAreInsideTheDrawing(t *testing.T) {
	for _, n := range nodes {
		if n.X < 0 || n.X > 870 || n.Y < 0 || n.Y > 496 {
			t.Errorf("%s is outside the 870x496 drawing: (%v, %v)", n.ID, n.X, n.Y)
		}
	}
}

func TestACsShowBothStatesDuringTheDay(t *testing.T) {
	on := 0
	for i := range acCount {
		if ACRunning(i, at(14, 0)) {
			on++
		}
	}

	if on == 0 || on == acCount {
		t.Errorf("at 14:00 %d of %d ACs are ON; the map needs both ON and OFF", on, acCount)
	}

	for i := range acCount {
		if ACRunning(i, at(20, 0)) {
			t.Errorf("AC %d is ON at 20:00, after office hours", i+1)
		}
	}
}

func TestDoorTargetFollowsTheDay(t *testing.T) {
	if got := DoorTarget(at(3, 0)); got != 0 {
		t.Errorf("03:00 target %d, want an empty room", got)
	}

	for h := 0; h < 24; h++ {
		for m := 0; m < 60; m += 5 {
			if got := DoorTarget(at(h, m)); got < 0 || got > 30 {
				t.Errorf("%02d:%02d target %d, want 0-30", h, m, got)
			}
		}
	}

	if DoorTarget(at(14, 0)) <= DoorTarget(at(12, 0)) {
		t.Error("the afternoon should be busier than the lunch dip")
	}
}

func TestCrossingsMoveTowardTheTargetAndNeverGoNegative(t *testing.T) {
	moved := false

	for range 500 {
		count, target := rand.IntN(30), rand.IntN(30)

		for _, step := range crossings(count, target) {
			if step != 1 && step != -1 {
				t.Fatalf("step %d", step)
			}

			if count != target && (step > 0) != (target > count) {
				t.Fatalf("count %d, target %d: stepped the wrong way", count, target)
			}

			count += step
			moved = true

			if count < 0 {
				t.Fatalf("negative count")
			}
		}
	}

	if !moved {
		t.Error("nobody ever walked through a door")
	}

	if len(crossings(0, 0)) != 0 {
		t.Error("an empty room with an empty target must stay empty")
	}
}

func TestACOnMinutesStaysInAnHour(t *testing.T) {
	for i := range acCount {
		for h := range 24 {
			if m := acOnMinutes(i, at(h, 0)); m < 0 || m > 60 {
				t.Errorf("AC %d at %02d:00: %v minutes", i, h, m)
			}
		}
	}

	if acOnMinutes(acCount-1, at(14, 0)) != 0 {
		t.Error("the last demo AC is always OFF")
	}
}
