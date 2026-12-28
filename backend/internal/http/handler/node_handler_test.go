package handler

import (
	"math"
	"strings"
	"testing"
	"time"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"
)

func ptr(v float64) *float64 { return &v }

func TestValidPosition(t *testing.T) {
	cases := []struct {
		name string
		x, y *float64
		want bool
	}{
		{"both null removes the node", nil, nil, true},
		{"inside", ptr(90.5), ptr(172), true},
		{"corners are inside", ptr(0), ptr(planHeight), true},
		{"only x", ptr(10), nil, false},
		{"only y", nil, ptr(10), false},
		{"x too large", ptr(planWidth + 1), ptr(10), false},
		{"y negative", ptr(10), ptr(-0.1), false},
		{"NaN", ptr(math.NaN()), ptr(10), false},
	}

	for _, c := range cases {
		if got := validPosition(c.x, c.y); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestNodeLabel(t *testing.T) {
	if name, ok := nodeLabel("  Window desk "); !ok || name != "Window desk" {
		t.Errorf("trim failed: %q %v", name, ok)
	}

	if name, ok := nodeLabel("   "); !ok || name != "" {
		t.Errorf("blank must mean remove the label: %q %v", name, ok)
	}

	if _, ok := nodeLabel(strings.Repeat("a", 61)); ok {
		t.Error("61 characters must be rejected")
	}
}

func TestCleanZoneName(t *testing.T) {
	if name, ok := cleanZoneName("  Eating area "); !ok || name != "Eating area" {
		t.Errorf("trim failed: %q %v", name, ok)
	}

	if _, ok := cleanZoneName("   "); ok {
		t.Error("blank name must be rejected")
	}

	if _, ok := cleanZoneName(strings.Repeat("ก", 61)); ok {
		t.Error("61 characters must be rejected (counted as characters, not bytes)")
	}

	if _, ok := cleanZoneName(strings.Repeat("ก", 60)); !ok {
		t.Error("60 Thai characters must be accepted")
	}
}

func TestUpdatedTime(t *testing.T) {
	received := time.Date(2026, 12, 28, 10, 5, 0, 0, time.UTC)
	decided := received.Add(-3 * time.Minute)

	if got := updatedTime(telemetry.LiveReading{ReceivedAt: received}, "environment"); got == nil || !got.Equal(received) {
		t.Errorf("room sensor: %v, want the received time", got)
	}
	if got := updatedTime(telemetry.LiveReading{ReceivedAt: received, DecidedAt: decided}, "ac"); got == nil || !got.Equal(decided) {
		t.Errorf("AC: %v, want the decision time", got)
	}
	if got := updatedTime(telemetry.LiveReading{ReceivedAt: received}, "ac"); got != nil {
		t.Errorf("AC without a decision yet: %v, want none", got)
	}
}
