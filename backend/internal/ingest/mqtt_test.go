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
	retained    bool
}

func (m fakeMessage) Topic() string   { return m.topic }
func (m fakeMessage) Payload() []byte { return []byte(m.body) }
func (m fakeMessage) Retained() bool  { return m.retained }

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

	// Boards that do not send pulse_count yet are heard from, but have no ON/OFF.
	for _, want := range []int{1, 0} {
		got := ac(fmt.Sprintf(`{"node_id":"3c0f02a3f188","vibration":%d}`, want))
		if got.IsRunning != nil || got.ReceivedAt.IsZero() ||
			got.VibrationRaw == nil || *got.VibrationRaw != want {
			t.Errorf("after vibration %d: ac1 = %+v", want, got)
		}
	}

	// pulse_count decides, whatever vibration says.
	for i, want := range []bool{true, true, true, true, true, false} {
		pulses := 0
		if i == 0 {
			pulses = 1
		}
		got := ac(fmt.Sprintf(`{"node_id":"3c0f02a3f188","vibration":0,"pulse_count":%d}`, pulses))
		if got.IsRunning == nil || *got.IsRunning != want {
			t.Errorf("message %d with %d pulses: ac1 = %+v, want running %v", i, pulses, got, want)
		}
	}
	if got := ac(`{"pulse_count":2}`); got.IsRunning == nil || !*got.IsRunning {
		t.Error("pulse_count without vibration was not used")
	}

	before := ac(`{"node_id":"3c0f02a3f188","vibration":1}`)
	for _, bad := range []string{
		`{"vibration":2}`, `{"node_id":"3c0f02a3f188"}`, `{"vibration":0,"pulse_count":-1}`, `{"vibration":2,"pulse_count":5}`,
	} {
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

// Testing needs each raw 0/1 the sensor sent, not the ON/OFF state or the hourly average.
func TestEveryACMessageIsSaved(t *testing.T) {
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

	if _, err := db.Exec(ctx, `DELETE FROM ac_readings WHERE node_id = 'ac8'`); err != nil {
		t.Fatal(err)
	}

	s := &Subscriber{store: telemetry.NewStore(db, time.Minute)}
	now := time.Now().UTC().Truncate(time.Second)
	send := func(secondsAgo, vibration int, retained bool) {
		s.handleAC(nil, fakeMessage{
			topic:    "greenoffice/sensor/vibration/ac8",
			retained: retained,
			body: fmt.Sprintf(`{"vibration":%d,"timestamp":%q}`,
				vibration, now.Add(-time.Duration(secondsAgo)*time.Second).Format(time.RFC3339)),
		})
	}

	send(30, 1, false)
	send(20, 0, false)
	send(10, 0, false)
	send(10, 0, false) // same AC, same second: one row
	send(5, 1, true)   // a stored old message the broker resends is not a new reading

	var got []string
	if err := db.QueryRow(ctx, `
		SELECT array_agg(vibration::text || ' ' || EXTRACT(EPOCH FROM $1 - recorded_at)::int ORDER BY recorded_at)
		FROM ac_readings WHERE node_id = 'ac8'`, now).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if want := "1 30,0 20,0 10"; strings.Join(got, ",") != want {
		t.Errorf("saved %q, want %q", strings.Join(got, ","), want)
	}
}

// The Sensor live section shows messages as they were sent, including what the dashboard ignores.
func TestRawMessagesAreLogged(t *testing.T) {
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

	const mine = `sensor IN ('env/desk_98', 'vibration/ac98', 'vl53l5cx/node_98', 'env/stranger', 'vl53l5cx/stranger')`
	if _, err := db.Exec(ctx, `DELETE FROM sensor_messages WHERE `+mine); err != nil {
		t.Fatal(err)
	}

	s := &Subscriber{store: telemetry.NewStore(db, time.Minute)}
	message := func(name, body string, retained bool) fakeMessage {
		return fakeMessage{topic: "greenoffice/sensor/" + name, body: body, retained: retained}
	}

	env := `{"temperature_c":25.48,"humidity_percent":64.50,"light_lux":555.00}`
	ac := `{"vibration":1}`
	door := `{"event":"HEARTBEAT","in_count":0,"out_count":0,"occupancy":0}`

	// Not readings: an old stored message, unknown names, and bodies that are not a JSON object.
	s.handleCounter(nil, message("vl53l5cx/node_98", `{"event":"OLD"}`, true))
	s.handleCounter(nil, message("vl53l5cx/stranger", door, false))
	s.handleEnvironment(nil, message("env/stranger", env, false))
	for _, bad := range []string{"", "null", "=1+1", "[1]", "{\"event\":\"\xff\"}", `{"event":"` + strings.Repeat("x", 600) + `"}`} {
		s.handleCounter(nil, message("vl53l5cx/node_98", bad, false))
	}

	s.handleEnvironment(nil, message("env/desk_98", env, false))
	s.handleAC(nil, message("vibration/ac98", ac, false))
	s.handleCounter(nil, message("vl53l5cx/node_98", door, false))

	var got []string
	if err := db.QueryRow(ctx,
		`SELECT array_agg(sensor || ' ' || payload ORDER BY sensor) FROM sensor_messages WHERE `+mine,
	).Scan(&got); err != nil {
		t.Fatal(err)
	}

	want := []string{"env/desk_98 " + env, "vibration/ac98 " + ac, "vl53l5cx/node_98 " + door}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("logged %q, want %q", got, want)
	}
}
