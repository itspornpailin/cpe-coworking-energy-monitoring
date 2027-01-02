package telemetry

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"
)

// The hardware team's rule: this many pulses in one message is ON, and OFF needs this many
// messages in a row with 0 pulses. 1 to 4 pulses keep the last state: a running unit can shake
// that little, and a stray pulse reaches a stopped one. Messages come about a minute apart, so
// a switch-off shows about 5 minutes late.
const (
	acOnPulses = 5
	acOffZeros = 5
)

// pulseLocked applies that rule to one message and returns the state to show. previous is nil
// until something was decided. s.mu must be held.
func (s *Store) pulseLocked(nodeID string, now time.Time, pulses int, previous *bool) *bool {
	if pulses == 0 {
		s.acZeros[nodeID]++
	} else {
		s.acZeros[nodeID] = 0
	}

	running := pulses >= acOnPulses
	if !running && s.acZeros[nodeID] < acOffZeros {
		return previous
	}

	s.acDecidedAt[nodeID] = now
	return &running
}

// receiveACLocked puts one message into the live readings. s.mu must be held.
func (s *Store) receiveACLocked(nodeID string, vibration, pulses *int, measuredAt, now time.Time) LiveReading {
	live := s.live[nodeID]
	live.NodeID = nodeID
	live.IsAC = true
	live.UpdatedAt = measuredAt
	live.ReceivedAt = now

	if vibration != nil {
		value := *vibration
		live.VibrationRaw = &value
	}

	// The dashboard and the hourly log see the decided state, not the raw pulses.
	if pulses != nil {
		s.acPulseAt[nodeID] = now
		live.IsRunning = s.pulseLocked(nodeID, now, *pulses, live.IsRunning)
		live.DecidedAt = s.acDecidedAt[nodeID]
	} else if now.Sub(s.acPulseAt[nodeID]) > acStaleAfter {
		// One message without pulse_count keeps the state; a board that stopped sending it loses it.
		live.IsRunning = nil
		live.DecidedAt = time.Time{}
		delete(s.acZeros, nodeID)
		delete(s.acDecidedAt, nodeID)
	}

	s.live[nodeID] = live

	return live
}

// savedMessage is one row of the raw message log.
type savedMessage struct {
	sensor     string
	receivedAt time.Time
	payload    string
}

// restoreACs works out the ON/OFF states again after a restart from the last day of raw messages.
// Without it a unit that is off would have no state until its fifth message.
func (s *Store) restoreACs(ctx context.Context) error {
	rows, err := s.db.Query(ctx, `
SELECT sensor, received_at, payload
FROM sensor_messages
WHERE sensor LIKE 'vibration/%' AND received_at > NOW() - INTERVAL '1 day'
ORDER BY received_at;`)
	if err != nil {
		return fmt.Errorf("restore air conditioners: %w", err)
	}
	defer rows.Close()

	var saved []savedMessage

	for rows.Next() {
		var m savedMessage

		if err := rows.Scan(&m.sensor, &m.receivedAt, &m.payload); err != nil {
			return fmt.Errorf("restore air conditioners: %w", err)
		}

		saved = append(saved, m)
	}

	if err := rows.Err(); err != nil {
		return fmt.Errorf("restore air conditioners: %w", err)
	}

	s.replayAC(saved)
	log.Printf("restored air conditioners from %d messages", len(saved))

	return nil
}

// replayAC leaves the hourly log alone: these messages were counted when they arrived.
func (s *Store) replayAC(saved []savedMessage) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for _, m := range saved {
		var body struct {
			Vibration  *int `json:"vibration"`
			PulseCount *int `json:"pulse_count"`
		}

		// The log also keeps messages that were refused as readings.
		if json.Unmarshal([]byte(m.payload), &body) != nil ||
			body.Vibration == nil && body.PulseCount == nil ||
			body.Vibration != nil && *body.Vibration != 0 && *body.Vibration != 1 ||
			body.PulseCount != nil && *body.PulseCount < 0 {
			continue
		}

		nodeID := strings.TrimPrefix(m.sensor, "vibration/")
		s.receiveACLocked(nodeID, body.Vibration, body.PulseCount, m.receivedAt, m.receivedAt)
	}
}
