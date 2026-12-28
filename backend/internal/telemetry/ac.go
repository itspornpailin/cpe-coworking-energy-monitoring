package telemetry

import "time"

// The hardware team's rule: any pulse is ON, and OFF needs this many messages in a row with
// 0 pulses. Messages come about a minute apart, so a switch-off shows about 5 minutes late.
const acOffZeros = 5

// pulseLocked applies that rule to one message and returns the state to show. previous is nil
// until something was decided. s.mu must be held.
func (s *Store) pulseLocked(nodeID string, now time.Time, pulses int, previous *bool) *bool {
	if pulses == 0 {
		s.acZeros[nodeID]++
	} else {
		s.acZeros[nodeID] = 0
	}

	running := pulses > 0
	if !running && s.acZeros[nodeID] < acOffZeros {
		return previous
	}

	s.acDecidedAt[nodeID] = now
	return &running
}
