package telemetry

import "time"

// The vibration sensor drops in and out while the air conditioner runs, so ON/OFF is what
// most samples in this window say. Switching is therefore seen about five minutes late.
const acWindow = 10 * time.Minute

type acSample struct {
	at      time.Time
	running bool
}

// voteLocked records one raw sample and returns the majority of the window. A tie keeps
// previous. s.mu must be held.
func (s *Store) voteLocked(nodeID string, now time.Time, running bool, previous *bool) bool {
	kept := s.acSamples[nodeID][:0]
	for _, sample := range s.acSamples[nodeID] {
		if now.Sub(sample.at) < acWindow {
			kept = append(kept, sample)
		}
	}
	kept = append(kept, acSample{at: now, running: running})
	s.acSamples[nodeID] = kept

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
