package handler

import (
	"net/http"
	"time"
)

type energyPoint struct {
	At  time.Time `json:"at"`
	KWh float64   `json:"kwh"`
}

type energyHistoryResponse struct {
	Hours int `json:"hours"`

	// "hour" or "day": what each point adds up.
	Bucket string        `json:"bucket"`
	Points []energyPoint `json:"points"`
}

// energySample is the energy one air conditioner used in one closed hour.
type energySample struct {
	At  time.Time
	KWh float64
}

// sumEnergy adds samples into hourly or daily buckets from `from` to `to`, with 0 for
// buckets that have no data, so the graph has no gaps.
func sumEnergy(samples []energySample, from, to time.Time, daily bool) []energyPoint {
	loc := to.Location()

	bucketStart := func(t time.Time) time.Time {
		t = t.In(loc)
		if daily {
			return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc)
		}

		return t.Truncate(time.Hour)
	}

	sums := map[time.Time]float64{}
	for _, s := range samples {
		sums[bucketStart(s.At)] += s.KWh
	}

	points := []energyPoint{}

	for t := bucketStart(from); t.Before(to); {
		points = append(points, energyPoint{At: t, KWh: sums[t]})

		if daily {
			t = t.AddDate(0, 0, 1)
		} else {
			t = t.Add(time.Hour)
		}
	}

	return points
}

// History returns the estimated energy of all air conditioners that have a rating:
// kWh per hour for up to 2 days, kWh per day for longer. Admin only, like Energy.
func (h *ACEnergyHandler) History(w http.ResponseWriter, r *http.Request) {
	hours, ok := parseHours(r.URL.Query().Get("hours"))
	if !ok {
		writeLightingError(w, http.StatusBadRequest, "hours must be a whole number from 1 to 2232")
		return
	}

	now := time.Now()

	// Only closed hours are saved, so the open hour is left out (see Energy).
	to := now.Truncate(time.Hour)
	from := to.Add(-time.Duration(hours) * time.Hour)

	rows, err := h.db.Query(r.Context(), `
SELECT l.recorded_at, l.ac_on_minutes,
       s.capacity_btu_h, s.seer, s.installed_year, s.serviced_yearly
FROM sensor_hourly_logs l
JOIN sensor_nodes n ON n.node_id = l.node_id AND n.node_type = 'ac' AND n.is_active
JOIN ac_specs s ON s.node_id = l.node_id
WHERE l.recorded_at >= $1 AND l.recorded_at < $2 AND l.ac_on_minutes IS NOT NULL;`, from, to)
	if err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to load the energy history")
		return
	}
	defer rows.Close()

	samples := []energySample{}

	for rows.Next() {
		var (
			at        time.Time
			onMinutes float64
			capacity  int
			seer      float64
			unit      acUnitEnergy
		)

		if err := rows.Scan(&at, &onMinutes, &capacity, &seer, &unit.InstalledYear, &unit.ServicedYearly); err != nil {
			writeLightingError(w, http.StatusInternalServerError, "unable to read the energy history")
			return
		}

		unit.CapacityBtuH = &capacity
		unit.SEER = &seer

		estimate(&unit, onMinutes, now.Year())

		samples = append(samples, energySample{At: at, KWh: *unit.KWh})
	}

	if err := rows.Err(); err != nil {
		writeLightingError(w, http.StatusInternalServerError, "unable to read the energy history")
		return
	}

	daily := hours > 48

	bucket := "hour"
	if daily {
		bucket = "day"
	}

	writeLightingJSON(w, http.StatusOK, energyHistoryResponse{
		Hours:  hours,
		Bucket: bucket,
		Points: sumEnergy(samples, from, to, daily),
	})
}
