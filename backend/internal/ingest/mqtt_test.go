package ingest

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"
)

// fakeMessage carries only what the handlers read.
type fakeMessage struct {
	mqtt.Message
	topic, body string
}

func (m fakeMessage) Topic() string   { return m.topic }
func (m fakeMessage) Payload() []byte { return []byte(m.body) }

// A broker drops the older client when two connect with the same ID.
func TestClientIDIsUnique(t *testing.T) {
	a, b := uniqueClientID("cpe-web-backend"), uniqueClientID("cpe-web-backend")
	if a == b || !strings.HasPrefix(a, "cpe-web-backend-") {
		t.Errorf("client IDs %q and %q", a, b)
	}
}

func TestChooseTimestamp(t *testing.T) {
	now := time.Now()
	near := now.Add(-time.Minute)

	if got := chooseTimestamp(&near); !got.Equal(near) {
		t.Errorf("a time one minute old became %v", got)
	}

	for _, bad := range []time.Time{{}, now.Add(-time.Hour), now.Add(24 * time.Hour)} {
		if got := chooseTimestamp(&bad); got.Sub(now).Abs() > time.Second {
			t.Errorf("%v was accepted as %v", bad, got)
		}
	}
}

// The payloads are the ones in the hardware team's mapping sheet.
// Runs only against a throwaway database that has the migrations applied:
// TEST_DATABASE_URL=postgres://... go test ./internal/ingest
func TestHardwareMessages(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	db, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	store := telemetry.NewStore(db, time.Minute)
	s := &Subscriber{store: store}

	s.handleEnvironment(nil, fakeMessage{
		topic: "greenoffice/sensor/env/desk_01",
		body:  `{"node_id":"3c0f02a5fab0","temperature_c":26.45,"humidity_percent":54.80,"light_lux":312.50}`,
	})

	desk, ok := store.Get("desk_01")
	if !ok || desk.TemperatureC == nil || *desk.TemperatureC != 26.45 ||
		desk.LightLux == nil || *desk.LightLux != 312.5 {
		t.Errorf("desk_01 = %+v, found %v", desk, ok)
	}

	ac := func(body string) telemetry.LiveReading {
		s.handleAC(nil, fakeMessage{topic: "greenoffice/sensor/vibration/ac1", body: body})
		reading, _ := store.Get("ac1")
		return reading
	}

	for _, want := range []int{1, 0} {
		got := ac(fmt.Sprintf(`{"node_id":"3c0f02a3f188","vibration":%d}`, want))
		if got.IsRunning == nil || !*got.IsRunning || // one OFF after one ON is a tie, so it stays ON
			got.VibrationRaw == nil || *got.VibrationRaw != want {
			t.Errorf("after vibration %d: ac1 = %+v", want, got)
		}
	}

	before := ac(`{"node_id":"3c0f02a3f188","vibration":1}`)
	for _, bad := range []string{`{"vibration":2}`, `{"node_id":"3c0f02a3f188"}`} {
		if got := ac(bad); got.ReceivedAt != before.ReceivedAt {
			t.Errorf("accepted bad AC payload %s", bad)
		}
	}

	// A public broker lets anyone publish; names outside the mapping must not become nodes.
	s.handleEnvironment(nil, fakeMessage{
		topic: "greenoffice/sensor/env/stranger",
		body:  `{"node_id":"abc","temperature_c":20}`,
	})
	s.handleAC(nil, fakeMessage{topic: "greenoffice/sensor/vibration/stranger", body: `{"vibration":1}`})

	for _, id := range []string{"stranger", "abc", "3c0f02a5fab0", "3c0f02a3f188"} {
		if _, ok := store.Get(id); ok {
			t.Errorf("unexpected node %q", id)
		}
	}
}
