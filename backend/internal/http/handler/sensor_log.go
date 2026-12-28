package handler

import (
	"encoding/csv"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// SensorLogHandler serves the raw sensor messages for the Sensor live section. Admin only.
// Days and times are the room's (Thailand), whatever zone the server runs in.
type SensorLogHandler struct {
	db *pgxpool.Pool
}

func NewSensorLogHandler(db *pgxpool.Pool) *SensorLogHandler {
	return &SensorLogHandler{db: db}
}

const (
	sensorLogTime = `to_char(received_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI:SS')`

	// A normal day is about 13,000 messages; the broker is public, so a flood is cut off.
	maxSensorLogRows = 50_000

	// The server's usual 15 s write limit is too short for months of messages.
	sensorLogCSVTimeout = 10 * time.Minute
)

var roomZone = time.FixedZone("ICT", 7*60*60)

// sensorMessage is [time "YYYY-MM-DD HH:MM:SS", sensor, payload as sent].
type sensorMessage [3]string

type sensorDayCount struct {
	Day    string `json:"day"`
	Sensor string `json:"sensor"`
	Count  int    `json:"count"`
}

type sensorLogSummary struct {
	Counts []sensorDayCount `json:"counts"`
	Latest []sensorMessage  `json:"latest"`
}

// Summary returns the number of messages per day and sensor, and each sensor's newest message.
func (h *SensorLogHandler) Summary(w http.ResponseWriter, r *http.Request) {
	result := sensorLogSummary{Counts: []sensorDayCount{}}

	rows, err := h.db.Query(r.Context(), `
SELECT to_char(received_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day, sensor, COUNT(*)
FROM sensor_messages
GROUP BY 1, 2
ORDER BY 1 DESC, 2;`)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the sensor log")
		return
	}
	defer rows.Close()

	for rows.Next() {
		var c sensorDayCount
		if err := rows.Scan(&c.Day, &c.Sensor, &c.Count); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read the sensor log")
			return
		}
		result.Counts = append(result.Counts, c)
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read the sensor log")
		return
	}

	if result.Latest, err = h.messages(r, `
SELECT `+sensorLogTime+`, sensor, payload
FROM sensor_messages
JOIN (SELECT sensor, MAX(received_at) AS received_at FROM sensor_messages GROUP BY sensor) newest
USING (sensor, received_at)
ORDER BY sensor;`); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the latest messages")
		return
	}

	writeLightingJSON(w, http.StatusOK, result)
}

// Day returns one day's messages, newest first. ?after=HH:MM:SS leaves out everything
// before that time, so an open page only asks for what is new.
func (h *SensorLogHandler) Day(w http.ResponseWriter, r *http.Request) {
	day, err := time.ParseInLocation("2006-01-02", r.PathValue("day"), roomZone)
	if err != nil {
		writeLightingError(w, http.StatusBadRequest, "day must look like 2026-12-28")
		return
	}

	from := day

	if value := r.URL.Query().Get("after"); value != "" {
		if from, err = time.ParseInLocation("2006-01-02 15:04:05", day.Format("2006-01-02 ")+value, roomZone); err != nil {
			writeLightingError(w, http.StatusBadRequest, "after must look like 13:45:00")
			return
		}
	}

	messages, err := h.messages(r, `
SELECT `+sensorLogTime+`, sensor, payload
FROM sensor_messages
WHERE received_at >= $1 AND received_at < $2
ORDER BY received_at DESC, sensor
LIMIT $3;`, from, day.AddDate(0, 0, 1), maxSensorLogRows)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the sensor log")
		return
	}

	writeLightingJSON(w, http.StatusOK, messages)
}

func (h *SensorLogHandler) messages(r *http.Request, sql string, args ...any) ([]sensorMessage, error) {
	rows, err := h.db.Query(r.Context(), sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	messages := []sensorMessage{}

	for rows.Next() {
		var m sensorMessage
		if err := rows.Scan(&m[0], &m[1], &m[2]); err != nil {
			return nil, err
		}
		messages = append(messages, m)
	}

	return messages, rows.Err()
}

// The tabs of the section: which topics each one covers, and its own CSV columns.
var sensorKinds = map[string]struct {
	prefix string
	fields []string
}{
	"all":  {"", nil},
	"env":  {"env/", []string{"temperature_c", "humidity_percent", "light_lux"}},
	"ac":   {"vibration/", []string{"vibration", "pulse_count"}},
	"door": {"vl53l5cx/", []string{"event", "in_count", "out_count", "occupancy"}},
}

// CSV downloads every stored message of one tab (?kind=) or one sensor (?sensor=), newest first.
func (h *SensorLogHandler) CSV(w http.ResponseWriter, r *http.Request) {
	name, sensor := r.URL.Query().Get("kind"), r.URL.Query().Get("sensor")
	if name == "" {
		name = "all"
	}

	// One sensor gets its own kind's columns, even from the All tab.
	for key, kind := range sensorKinds {
		if sensor != "" && kind.prefix != "" && strings.HasPrefix(sensor, kind.prefix) {
			name = key
		}
	}

	kind, ok := sensorKinds[name]
	if !ok {
		writeLightingError(w, http.StatusBadRequest, "kind must be one of all, env, ac, door")
		return
	}

	rows, err := h.db.Query(r.Context(), `
SELECT `+sensorLogTime+`, sensor, payload
FROM sensor_messages
WHERE starts_with(sensor, $1) AND ($2 = '' OR sensor = $2)
ORDER BY received_at DESC, sensor;`, kind.prefix, sensor)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the sensor log")
		return
	}
	defer rows.Close()

	// Not every writer has a deadline to move; the usual one then stays.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(sensorLogCSVTimeout))

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="cpe_`+name+`_log_`+
		time.Now().In(roomZone).Format("2006-01-02_150405")+`.csv"`)

	_, _ = w.Write([]byte("\ufeff")) // so Excel reads it as UTF-8

	out := csv.NewWriter(w)
	out.UseCRLF = true
	_ = out.Write(append(append([]string{"time", "sensor"}, kind.fields...), "message"))

	for rows.Next() {
		var m sensorMessage
		if err := rows.Scan(&m[0], &m[1], &m[2]); err != nil {
			panic(http.ErrAbortHandler) // a broken download, not a short file that looks complete
		}

		var data map[string]json.RawMessage
		_ = json.Unmarshal([]byte(m[2]), &data)

		line := []string{m[0], m[1]}
		for _, field := range kind.fields {
			line = append(line, csvValue(data[field]))
		}

		if out.Write(append(line, spreadsheetSafe(m[2]))) != nil {
			return // the reader went away
		}
	}

	if rows.Err() != nil {
		panic(http.ErrAbortHandler)
	}

	out.Flush()
}

// csvValue keeps a number exactly as sent and makes anything else safe to open.
func csvValue(raw json.RawMessage) string {
	var number json.Number
	if json.Unmarshal(raw, &number) == nil && !strings.HasPrefix(string(raw), `"`) {
		return number.String()
	}

	var text string
	if json.Unmarshal(raw, &text) != nil {
		text = string(raw)
	}

	return spreadsheetSafe(text)
}

// spreadsheetSafe drops control characters and stops Excel from running text as a formula:
// the messages come from a public broker.
func spreadsheetSafe(text string) string {
	text = strings.Map(func(c rune) rune {
		if c < ' ' || c == 0x7f {
			return ' '
		}
		return c
	}, text)

	if text != "" && strings.ContainsRune("=+-@", rune(text[0])) {
		return "'" + text
	}

	return text
}
