package telemetry

import "time"

// The vibration sensor drops in and out while the air conditioner runs, so ON/OFF is what
// most samples of the last ten minutes say, decided once every ten minutes. A switch is
// therefore seen about 6 to 15 minutes late.
const acWindow = 10 * time.Minute

// Messages arrive about a minute apart, never exactly, so a decision is due a little early
// rather than a whole message late.
const acDecisionSlack = 30 * time.Second

type acSample struct {
	at      time.Time
	running bool
}

// voteLocked records one raw sample and returns the state to show: previous until the next
// decision is due, then the majority of the window. A tie keeps previous. s.mu must be held.
func (s *Store) voteLocked(nodeID string, now time.Time, running bool, previous *bool) bool {
	kept := s.acSamples[nodeID][:0]
	for _, sample := range s.acSamples[nodeID] {
		if now.Sub(sample.at) < acWindow {
			kept = append(kept, sample)
		}
	}
	kept = append(kept, acSample{at: now, running: running})
	s.acSamples[nodeID] = kept

	if previous != nil && now.Sub(s.acDecidedAt[nodeID]) < acWindow-acDecisionSlack {
		return *previous
	}
	s.acDecidedAt[nodeID] = now

	on := 0
	for _, sample := range kept {
		if sample.running {
			on++
		}
	}

	if on*2 == len(kept) && previous != nil {
		return *previous
	}
	return on*2 > len(kept)
}
