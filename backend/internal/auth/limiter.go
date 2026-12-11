package auth

import (
	"sync"
	"time"
)

const (
	// Caps memory: an attacker can invent unlimited usernames, so the map must not grow without limit.
	maxLimiterKeys = 10000
	maxKeyLength   = 64
)

type failureEntry struct {
	count   int
	resetAt time.Time
}

// FailureLimiter counts failed logins per key (a username or an IP address).
// After `limit` failures the key is blocked until `window` has passed since its first failure.
// State is in memory: it resets on restart and is not shared between several API processes.
type FailureLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]*failureEntry
	now     func() time.Time
}

func NewFailureLimiter(limit int, window time.Duration) *FailureLimiter {
	return &FailureLimiter{
		limit:   limit,
		window:  window,
		entries: make(map[string]*failureEntry),
		now:     time.Now,
	}
}

// RetryAfter returns how long the key is blocked, or 0 when it may try.
func (l *FailureLimiter) RetryAfter(key string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()

	key = clipKey(key)
	entry := l.entries[key]
	if entry == nil {
		return 0
	}

	now := l.now()
	if !now.Before(entry.resetAt) {
		delete(l.entries, key)
		return 0
	}

	if entry.count < l.limit {
		return 0
	}

	return entry.resetAt.Sub(now)
}

// Fail records one failed attempt.
func (l *FailureLimiter) Fail(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()

	key = clipKey(key)
	now := l.now()

	if entry := l.entries[key]; entry != nil && now.Before(entry.resetAt) {
		entry.count++
		return
	}

	if len(l.entries) >= maxLimiterKeys {
		for k, e := range l.entries {
			if !now.Before(e.resetAt) {
				delete(l.entries, k)
			}
		}

		// Still full of live entries: skip this key rather than grow without limit.
		if len(l.entries) >= maxLimiterKeys {
			return
		}
	}

	l.entries[key] = &failureEntry{count: 1, resetAt: now.Add(l.window)}
}

// Reset forgets the key, for example after a successful login.
func (l *FailureLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()

	delete(l.entries, clipKey(key))
}

func clipKey(key string) string {
	if len(key) > maxKeyLength {
		return key[:maxKeyLength]
	}

	return key
}
