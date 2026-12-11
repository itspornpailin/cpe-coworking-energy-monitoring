package auth

import (
	"strconv"
	"testing"
	"time"
)

func TestFailureLimiterBlocksAfterLimitAndUnblocksAfterWindow(t *testing.T) {
	now := time.Unix(1000, 0)
	l := NewFailureLimiter(3, time.Minute)
	l.now = func() time.Time { return now }

	for i := 0; i < 2; i++ {
		l.Fail("a")
	}
	if l.RetryAfter("a") != 0 {
		t.Fatal("blocked before the limit was reached")
	}

	l.Fail("a")
	if got := l.RetryAfter("a"); got != time.Minute {
		t.Fatalf("RetryAfter = %v, want 1m", got)
	}
	if l.RetryAfter("b") != 0 {
		t.Fatal("another key must not be blocked")
	}

	now = now.Add(time.Minute + time.Second)
	if l.RetryAfter("a") != 0 {
		t.Fatal("still blocked after the window")
	}
}

func TestFailureLimiterResetClearsKey(t *testing.T) {
	l := NewFailureLimiter(1, time.Minute)
	l.Fail("a")
	l.Reset("a")
	if l.RetryAfter("a") != 0 {
		t.Fatal("Reset did not clear the key")
	}
}

func TestFailureLimiterKeepsMemoryBounded(t *testing.T) {
	l := NewFailureLimiter(1, time.Hour)
	for i := 0; i < maxLimiterKeys+500; i++ {
		l.Fail("key" + strconv.Itoa(i))
	}
	if len(l.entries) > maxLimiterKeys {
		t.Fatalf("entries = %d, want at most %d", len(l.entries), maxLimiterKeys)
	}
}
