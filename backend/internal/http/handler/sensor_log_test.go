package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSpreadsheetSafe(t *testing.T) {
	for in, want := range map[string]string{
		"HEARTBEAT": "HEARTBEAT", "=1+1": "'=1+1", "-2": "'-2", "@x": "'@x", "a\r\nb": "a  b", "": "",
	} {
		if got := spreadsheetSafe(in); got != want {
			t.Errorf("spreadsheetSafe(%q) = %q, want %q", in, got, want)
		}
	}
}

// Runs only against a throwaway database that has the migrations applied:
// TEST_DATABASE_URL=postgres://... go test ./internal/http/handler
func TestSensorLog(t *testing.T) {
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

	// Sensor numbers no other test uses. 17:00 UTC is midnight in Thailand.
	if _, err := db.Exec(ctx, `DELETE FROM sensor_messages WHERE sensor LIKE '%97'`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `
INSERT INTO sensor_messages (sensor, received_at, payload) VALUES
('env/desk_97',      '2001-05-01 16:59:59+00', '{"temperature_c":25.5,"humidity_percent":64.5,"light_lux":7}'),
('vibration/ac97',   '2001-05-01 17:00:00+00', '{"vibration":0}'),
('vibration/ac97',   '2001-05-01 18:00:00+00', '{"vibration":1,"pulse_count":9}'),
('vl53l5cx/node_97', '2001-05-01 18:00:01+00', '{"event":"=1+1","in_count":2}');`); err != nil {
		t.Fatal(err)
	}

	h := NewSensorLogHandler(db)
	router := chi.NewRouter()
	router.Get("/log", h.Summary)
	router.Get("/log/{day}", h.Day)
	router.Get("/log.csv", h.CSV)

	get := func(path string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		return rec
	}

	var summary sensorLogSummary
	if err := json.Unmarshal(get("/log").Body.Bytes(), &summary); err != nil {
		t.Fatal(err)
	}
	counts := map[string]int{}
	for _, c := range summary.Counts {
		if c.Day < "2002" {
			counts[c.Day+" "+c.Sensor] = c.Count
		}
	}
	if want := map[string]int{
		"2001-05-01 env/desk_97": 1, "2001-05-02 vibration/ac97": 2, "2001-05-02 vl53l5cx/node_97": 1,
	}; !reflect.DeepEqual(counts, want) {
		t.Errorf("counts %v, want %v", counts, want)
	}
	latest := map[string]sensorMessage{}
	for _, m := range summary.Latest {
		latest[m[1]] = m
	}
	if want := (sensorMessage{"2001-05-02 01:00:00", "vibration/ac97", `{"vibration":1,"pulse_count":9}`}); latest["vibration/ac97"] != want {
		t.Errorf("latest AC %v, want %v", latest["vibration/ac97"], want)
	}

	day := func(path string) []string {
		var rows []sensorMessage
		if err := json.Unmarshal(get(path).Body.Bytes(), &rows); err != nil {
			t.Fatal(err)
		}
		times := []string{}
		for _, m := range rows {
			times = append(times, m[0][11:]+" "+m[1])
		}
		return times
	}
	if got, want := day("/log/2001-05-02"), []string{
		"01:00:01 vl53l5cx/node_97", "01:00:00 vibration/ac97", "00:00:00 vibration/ac97",
	}; !reflect.DeepEqual(got, want) {
		t.Errorf("day %v, want %v", got, want)
	}
	if got, want := day("/log/2001-05-02?after=01:00:00"), []string{
		"01:00:01 vl53l5cx/node_97", "01:00:00 vibration/ac97",
	}; !reflect.DeepEqual(got, want) {
		t.Errorf("after 01:00:00 %v, want %v", got, want)
	}
	if got := day("/log/2001-05-09"); len(got) != 0 {
		t.Errorf("an empty day returned %v", got)
	}

	for path, want := range map[string]string{
		"/log.csv?sensor=vibration/ac97": "\ufefftime,sensor,vibration,pulse_count,message\r\n" +
			"2001-05-02 01:00:00,vibration/ac97,1,9,\"{\"\"vibration\"\":1,\"\"pulse_count\"\":9}\"\r\n" +
			"2001-05-02 00:00:00,vibration/ac97,0,,\"{\"\"vibration\"\":0}\"\r\n",
		"/log.csv?sensor=env/desk_97": "\ufefftime,sensor,temperature_c,humidity_percent,light_lux,message\r\n" +
			"2001-05-01 23:59:59,env/desk_97,25.5,64.5,7,\"{\"\"temperature_c\"\":25.5,\"\"humidity_percent\"\":64.5,\"\"light_lux\"\":7}\"\r\n",
		"/log.csv?sensor=vl53l5cx/node_97": "\ufefftime,sensor,event,in_count,out_count,occupancy,message\r\n" +
			"2001-05-02 01:00:01,vl53l5cx/node_97,'=1+1,2,,,\"{\"\"event\"\":\"\"=1+1\"\",\"\"in_count\"\":2}\"\r\n",
	} {
		if got := get(path).Body.String(); got != want {
			t.Errorf("%s\n got %q\nwant %q", path, got, want)
		}
	}

	for _, bad := range []string{"/log/yesterday", "/log/2001-05-02?after=1am", "/log.csv?kind=nope"} {
		if code := get(bad).Code; code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", bad, code)
		}
	}
}
