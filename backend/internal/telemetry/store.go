package telemetry

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type LiveReading struct {
	NodeID string

	TemperatureC *float64
	LightLux     *float64

	VibrationRaw *int
	IsRunning    *bool

	// UpdatedAt is the time the node says it measured (shown to users).
	UpdatedAt time.Time

	// ReceivedAt is when this server last heard from the node. Staleness uses it,
	// so a node with a wrong clock is not mistaken for a silent one.
	ReceivedAt time.Time

	// Interval is a smoothed estimate of the time between this node's messages.
	Interval time.Duration

	// DecidedAt is when IsRunning was last decided. Zero for nodes that are not air conditioners,
	// and for an air conditioner whose state is unknown.
	DecidedAt time.Time
}

const (
	// A node counts as silent after 3 missed messages.
	missedMessagesBeforeStale = 3

	minStaleAfter = 30 * time.Second

	// Battery nodes report every 15 minutes, so the cap must sit well above that.
	maxStaleAfter = time.Hour

	// Used until two messages have been seen and the real interval is known:
	// 3 missed messages of a 15-minute node.
	defaultStaleAfter = 45 * time.Minute
)

// StaleAfter is how long a node may stay quiet before its reading is treated as old.
// It follows the node's own reporting rhythm instead of a fixed number.
func StaleAfter(reading LiveReading) time.Duration {
	if reading.Interval <= 0 {
		return defaultStaleAfter
	}

	return min(
		max(missedMessagesBeforeStale*reading.Interval, minStaleAfter),
		maxStaleAfter,
	)
}

// IsStale reports whether the node has been quiet for too long.
func IsStale(reading LiveReading, now time.Time) bool {
	return now.Sub(reading.ReceivedAt) > StaleAfter(reading)
}

// smoothInterval folds a new gap between messages into the running estimate.
// Gaps longer than maxStaleAfter mean the node was offline, so they are ignored.
func smoothInterval(previous, gap time.Duration) time.Duration {
	if gap <= 0 || gap > maxStaleAfter {
		return previous
	}

	if previous <= 0 {
		return gap
	}

	return (7*previous + 3*gap) / 10
}

type hourlyBucket struct {
	NodeID   string
	NodeType string
	Hour     time.Time

	TemperatureSum   float64
	TemperatureCount int

	LightSum   float64
	LightCount int

	VibrationSum   float64
	VibrationCount int

	ACSamples      int
	RunningSamples int
	LastRunning    *bool

	SampleCount int
}

type Store struct {
	db *pgxpool.Pool

	mu sync.RWMutex

	live    map[string]LiveReading
	buckets map[string]*hourlyBucket
	known   map[string]bool

	// Environment readings are saved to the database at most once per saveInterval per node.
	saveInterval time.Duration
	lastSaved    map[string]time.Time

	// When the ON/OFF state of each air conditioner was last decided.
	acDecidedAt map[string]time.Time

	// Messages in a row with 0 pulses from each air conditioner.
	acZeros map[string]int

	// The last message of each door counter. One lock for both, held while a crossing is saved.
	doorMu sync.Mutex
	doors  map[string]doorCounts
}

func NewStore(db *pgxpool.Pool, saveInterval time.Duration) *Store {
	return &Store{
		db:           db,
		live:         make(map[string]LiveReading),
		buckets:      make(map[string]*hourlyBucket),
		known:        make(map[string]bool),
		doors:        make(map[string]doorCounts),
		saveInterval: saveInterval,
		lastSaved:    make(map[string]time.Time),
		acDecidedAt:  make(map[string]time.Time),
		acZeros:      make(map[string]int),
	}
}

func (s *Store) Get(nodeID string) (LiveReading, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	value, ok := s.live[nodeID]
	return value, ok
}

// savedReading is the newest stored reading of one environment node.
type savedReading struct {
	nodeID       string
	recordedAt   time.Time
	temperatureC *float64
	lightLux     *float64
}

// RestoreLive refills the in-memory readings from the database after a restart, so
// the dashboard does not stay blank until every node sends its next message.
func (s *Store) RestoreLive(ctx context.Context) error {
	rows, err := s.db.Query(ctx, `
SELECT DISTINCT ON (node_id) node_id, recorded_at, temperature_c, light_lux
FROM environment_readings
ORDER BY node_id, recorded_at DESC;`)
	if err != nil {
		return fmt.Errorf("restore live readings: %w", err)
	}
	defer rows.Close()

	var saved []savedReading

	for rows.Next() {
		var r savedReading

		if err := rows.Scan(&r.nodeID, &r.recordedAt, &r.temperatureC, &r.lightLux); err != nil {
			return fmt.Errorf("restore live readings: %w", err)
		}

		saved = append(saved, r)
	}

	if err := rows.Err(); err != nil {
		return fmt.Errorf("restore live readings: %w", err)
	}

	log.Printf("restored live readings for %d nodes", s.restore(saved, time.Now()))

	return nil
}

// restore keeps the saved time as ReceivedAt, so a reading that was already old
// when the API stopped is still shown as silent. A node that has already sent a
// message since start-up is left alone.
func (s *Store) restore(saved []savedReading, now time.Time) int {
	s.mu.Lock()
	defer s.mu.Unlock()

	restored := 0

	for _, r := range saved {
		if _, exists := s.live[r.nodeID]; exists {
			continue
		}

		// A node with a wrong clock may have saved a time in the future.
		receivedAt := r.recordedAt
		if receivedAt.After(now) {
			receivedAt = now
		}

		s.live[r.nodeID] = LiveReading{
			NodeID:       r.nodeID,
			TemperatureC: r.temperatureC,
			LightLux:     r.lightLux,
			UpdatedAt:    r.recordedAt,
			ReceivedAt:   receivedAt,
		}
		restored++
	}

	return restored
}

func (s *Store) UpdateEnvironment(
	ctx context.Context,
	nodeID string,
	temperatureC *float64,
	lightLux *float64,
	measuredAt time.Time,
) error {
	if nodeID == "" {
		return fmt.Errorf("environment node_id is required")
	}

	if temperatureC == nil && lightLux == nil {
		return fmt.Errorf("environment reading contains no supported values")
	}

	if err := s.ensureNode(ctx, nodeID, "environment"); err != nil {
		return err
	}

	measuredAt = normalizeTime(measuredAt)
	now := time.Now()

	s.mu.Lock()

	live := s.live[nodeID]

	if !live.ReceivedAt.IsZero() {
		live.Interval = smoothInterval(live.Interval, now.Sub(live.ReceivedAt))
	}

	live.NodeID = nodeID
	live.UpdatedAt = measuredAt
	live.ReceivedAt = now

	if temperatureC != nil {
		value := *temperatureC
		live.TemperatureC = &value
	}

	if lightLux != nil {
		value := *lightLux
		live.LightLux = &value
	}

	s.live[nodeID] = live

	// Keep one saved reading per node per saveInterval. Averages over any longer
	// window (5 minutes, an hour, a day) are worked out later when asked for.
	save := now.Sub(s.lastSaved[nodeID]) >= s.saveInterval

	if save {
		s.lastSaved[nodeID] = now
	}

	s.mu.Unlock()

	if !save {
		return nil
	}

	if err := s.saveEnvironmentReading(ctx, nodeID, temperatureC, lightLux, measuredAt); err != nil {
		// Try again on the node's next message instead of waiting a full interval.
		s.mu.Lock()
		delete(s.lastSaved, nodeID)
		s.mu.Unlock()

		return err
	}

	return nil
}

// saveEnvironmentReading stores one raw reading. A repeated delivery of the same
// message (MQTT QoS 1 can do that) is ignored.
func (s *Store) saveEnvironmentReading(
	ctx context.Context,
	nodeID string,
	temperatureC *float64,
	lightLux *float64,
	measuredAt time.Time,
) error {
	_, err := s.db.Exec(ctx, `
INSERT INTO environment_readings (node_id, recorded_at, temperature_c, light_lux)
VALUES ($1, $2, $3, $4)
ON CONFLICT (node_id, recorded_at) DO NOTHING;`,
		nodeID, measuredAt, temperatureC, lightLux)
	if err != nil {
		return fmt.Errorf("save environment reading for %q: %w", nodeID, err)
	}

	return nil
}

// SaveACReading stores one raw sensor message. The node must already exist (UpdateAC creates it).
func (s *Store) SaveACReading(ctx context.Context, nodeID string, vibration int, measuredAt time.Time) error {
	_, err := s.db.Exec(ctx, `
INSERT INTO ac_readings (node_id, recorded_at, vibration)
VALUES ($1, $2, $3)
ON CONFLICT (node_id, recorded_at) DO NOTHING;`,
		nodeID, normalizeTime(measuredAt).Truncate(time.Second), vibration)
	if err != nil {
		return fmt.Errorf("save AC reading for %q: %w", nodeID, err)
	}

	return nil
}

// SaveMessage stores one message exactly as sent, for the Sensor live section.
func (s *Store) SaveMessage(ctx context.Context, sensor, payload string, receivedAt time.Time) error {
	_, err := s.db.Exec(ctx, `
INSERT INTO sensor_messages (sensor, received_at, payload)
VALUES ($1, $2, $3)
ON CONFLICT (sensor, received_at) DO NOTHING;`,
		sensor, receivedAt.Truncate(time.Second), payload)
	if err != nil {
		return fmt.Errorf("save message from %q: %w", sensor, err)
	}

	return nil
}

// UpdateAC takes one message. Only pulseCount tells ON from OFF; without it the state is unknown.
func (s *Store) UpdateAC(
	ctx context.Context,
	nodeID string,
	vibrationRaw *int,
	pulseCount *int,
	measuredAt time.Time,
) error {
	if nodeID == "" {
		return fmt.Errorf("AC node_id is required")
	}

	if vibrationRaw == nil && pulseCount == nil {
		return fmt.Errorf("AC reading contains no supported values")
	}

	if err := s.ensureNode(ctx, nodeID, "ac"); err != nil {
		return err
	}

	measuredAt = normalizeTime(measuredAt)
	now := time.Now()

	s.mu.Lock()
	defer s.mu.Unlock()

	live := s.live[nodeID]

	// Without these an air conditioner node always looks silent.
	if !live.ReceivedAt.IsZero() {
		live.Interval = smoothInterval(live.Interval, now.Sub(live.ReceivedAt))
	}

	live.ReceivedAt = now
	live.NodeID = nodeID
	live.UpdatedAt = measuredAt

	if vibrationRaw != nil {
		value := *vibrationRaw
		live.VibrationRaw = &value
	}

	// The dashboard and the hourly log see the decided state, not the raw pulses.
	if pulseCount != nil {
		live.IsRunning = s.pulseLocked(nodeID, now, *pulseCount, live.IsRunning)
		live.DecidedAt = s.acDecidedAt[nodeID]
	} else {
		live.IsRunning = nil
		live.DecidedAt = time.Time{}
		delete(s.acZeros, nodeID)
		delete(s.acDecidedAt, nodeID)
	}

	s.live[nodeID] = live

	// An unknown state must not count as OFF time in the hourly log.
	if live.IsRunning == nil {
		return nil
	}

	bucket := s.bucketLocked(nodeID, "ac", measuredAt)

	if vibrationRaw != nil {
		bucket.VibrationSum += float64(*vibrationRaw)
		bucket.VibrationCount++
	}

	bucket.ACSamples++

	if *live.IsRunning {
		bucket.RunningSamples++
	}

	bucket.LastRunning = live.IsRunning

	bucket.SampleCount++

	return nil
}

func (s *Store) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return

		case <-ticker.C:
			if err := s.FlushClosedHours(ctx); err != nil {
				log.Printf(
					"failed to save hourly telemetry: %v",
					err,
				)
			}

			if err := s.ResetOccupancyIfNewDay(ctx, time.Now()); err != nil {
				log.Printf("failed to reset the room count: %v", err)
			}
		}
	}
}

func (s *Store) FlushClosedHours(ctx context.Context) error {
	return s.flushBefore(ctx, time.Now().UTC().Truncate(time.Hour))
}

// FlushAll also saves the hour still running. Call it before shutting down.
func (s *Store) FlushAll(ctx context.Context) error {
	return s.flushBefore(ctx, time.Now().UTC().Add(time.Hour))
}

// flushBefore takes each bucket out before saving it, because persistBucket
// adds to the saved row: saving one bucket twice would count it twice.
func (s *Store) flushBefore(ctx context.Context, cutoff time.Time) error {
	s.mu.Lock()

	items := make(map[string]*hourlyBucket)

	for key, bucket := range s.buckets {
		if bucket.Hour.Before(cutoff) {
			items[key] = bucket
			delete(s.buckets, key)
		}
	}

	s.mu.Unlock()

	var failed error

	for key, bucket := range items {
		if err := s.persistBucket(ctx, bucket); err != nil {
			failed = err

			// Keep it for the next attempt.
			s.mu.Lock()
			s.buckets[key] = bucket
			s.mu.Unlock()
		}
	}

	return failed
}

func (s *Store) ensureNode(
	ctx context.Context,
	nodeID string,
	nodeType string,
) error {
	s.mu.RLock()
	known := s.known[nodeID]
	s.mu.RUnlock()

	if known {
		return nil
	}

	_, err := s.db.Exec(
		ctx,
		`
INSERT INTO sensor_nodes (
    node_id,
    node_type,
    name
)
VALUES ($1, $2, $1)
ON CONFLICT (node_id)
DO UPDATE SET
    node_type = EXCLUDED.node_type,
    is_active = TRUE,
    updated_at = NOW();
`,
		nodeID,
		nodeType,
	)

	if err != nil {
		return fmt.Errorf(
			"register sensor node %q: %w",
			nodeID,
			err,
		)
	}

	s.mu.Lock()
	s.known[nodeID] = true
	s.mu.Unlock()

	return nil
}

func (s *Store) bucketLocked(
	nodeID string,
	nodeType string,
	measuredAt time.Time,
) *hourlyBucket {
	hour := measuredAt.UTC().Truncate(time.Hour)
	key := bucketKey(nodeID, hour)

	if bucket, ok := s.buckets[key]; ok {
		return bucket
	}

	bucket := &hourlyBucket{
		NodeID:   nodeID,
		NodeType: nodeType,
		Hour:     hour,
	}

	s.buckets[key] = bucket

	return bucket
}

func (s *Store) persistBucket(
	ctx context.Context,
	bucket *hourlyBucket,
) error {
	var temperature any
	var light any
	var vibration any
	var running any
	var acOnMinutes any

	if bucket.TemperatureCount > 0 {
		temperature =
			bucket.TemperatureSum /
				float64(bucket.TemperatureCount)
	}

	if bucket.LightCount > 0 {
		light =
			bucket.LightSum /
				float64(bucket.LightCount)
	}

	if bucket.VibrationCount > 0 {
		vibration =
			bucket.VibrationSum /
				float64(bucket.VibrationCount)
	}

	if bucket.LastRunning != nil {
		running = *bucket.LastRunning
	}

	if bucket.ACSamples > 0 {
		acOnMinutes =
			60.0 *
				float64(bucket.RunningSamples) /
				float64(bucket.ACSamples)
	}

	_, err := s.db.Exec(
		ctx,
		`
INSERT INTO sensor_hourly_logs AS saved (
    node_id,
    temperature_c,
    light_lux,
    vibration_raw,
    is_running,
    ac_on_minutes,
    sample_count,
    recorded_at
)
VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8
)
ON CONFLICT (
    node_id,
    recorded_at
)
-- A restart splits an hour into two saves, so combine them by sample count.
DO UPDATE SET
    temperature_c = COALESCE((saved.temperature_c * saved.sample_count + EXCLUDED.temperature_c * EXCLUDED.sample_count)
        / NULLIF(saved.sample_count + EXCLUDED.sample_count, 0), EXCLUDED.temperature_c, saved.temperature_c),
    light_lux = COALESCE((saved.light_lux * saved.sample_count + EXCLUDED.light_lux * EXCLUDED.sample_count)
        / NULLIF(saved.sample_count + EXCLUDED.sample_count, 0), EXCLUDED.light_lux, saved.light_lux),
    vibration_raw = COALESCE((saved.vibration_raw * saved.sample_count + EXCLUDED.vibration_raw * EXCLUDED.sample_count)
        / NULLIF(saved.sample_count + EXCLUDED.sample_count, 0), EXCLUDED.vibration_raw, saved.vibration_raw),
    is_running = COALESCE(EXCLUDED.is_running, saved.is_running),
    ac_on_minutes = COALESCE((saved.ac_on_minutes * saved.sample_count + EXCLUDED.ac_on_minutes * EXCLUDED.sample_count)
        / NULLIF(saved.sample_count + EXCLUDED.sample_count, 0), EXCLUDED.ac_on_minutes, saved.ac_on_minutes),
    sample_count = saved.sample_count + EXCLUDED.sample_count;
`,
		bucket.NodeID,
		temperature,
		light,
		vibration,
		running,
		acOnMinutes,
		bucket.SampleCount,
		bucket.Hour,
	)

	return err
}

func bucketKey(
	nodeID string,
	hour time.Time,
) string {
	return fmt.Sprintf(
		"%s|%d",
		nodeID,
		hour.Unix(),
	)
}

func normalizeTime(value time.Time) time.Time {
	if value.IsZero() {
		return time.Now().UTC()
	}

	return value.UTC()
}
