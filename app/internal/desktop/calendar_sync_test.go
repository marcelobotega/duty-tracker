package desktop

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

const (
	calendarSyncTestURL    = "https://app.incident.io/feed.ics"
	calendarSyncChangedURL = "https://app.incident.io/changed.ics"
)

type calendarSyncHarness struct {
	controller *CalendarSyncController
	ticker     *fakeTicker
	calls      chan struct{}
	finished   chan struct{}
	url        *string
	interval   time.Duration
	mu         sync.Mutex
	starts     int
}

func newCalendarSyncHarness(syncFeed func() (contract.CalendarFeedSyncResult, error)) *calendarSyncHarness {
	url := calendarSyncTestURL
	h := &calendarSyncHarness{
		ticker:   &fakeTicker{ch: make(chan time.Time, 1)},
		calls:    make(chan struct{}, 10),
		finished: make(chan struct{}, 10),
		url:      &url,
	}
	h.controller = NewCalendarSyncController(CalendarSyncOptions{
		Sync: func() (contract.CalendarFeedSyncResult, error) {
			h.calls <- struct{}{}
			result, err := syncFeed()
			h.finished <- struct{}{}
			return result, err
		},
		ReadURL: func() (*string, error) {
			return h.url, nil
		},
		NewTicker: func(interval time.Duration) TrayTicker {
			h.mu.Lock()
			h.interval = interval
			h.starts++
			h.mu.Unlock()
			return h.ticker
		},
	})
	return h
}

func calendarSyncOK() (contract.CalendarFeedSyncResult, error) {
	return contract.CalendarFeedSyncResult{}, nil
}

func waitCalendarSync(t *testing.T, calls <-chan struct{}) {
	t.Helper()
	select {
	case <-calls:
	case <-time.After(2 * time.Second):
		t.Fatal("sync did not start")
	}
}

func waitCalendarSyncDone(t *testing.T, finished <-chan struct{}) {
	t.Helper()
	select {
	case <-finished:
	case <-time.After(2 * time.Second):
		t.Fatal("sync did not finish")
	}
}

func TestCalendarSyncRequestsHourlyInterval(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)

	h.mu.Lock()
	interval := h.interval
	h.mu.Unlock()
	if interval != CalendarSyncInterval {
		t.Fatalf("ticker interval = %v, want %v", interval, CalendarSyncInterval)
	}
	h.controller.Stop()
}

func TestCalendarSyncSetupRunsOnceAndStartsTicker(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)

	h.mu.Lock()
	starts := h.starts
	h.mu.Unlock()
	if starts != 1 {
		t.Fatalf("ticker starts = %d, want 1", starts)
	}
	select {
	case <-h.calls:
		t.Fatal("setup completion started more than one sync")
	default:
	}
	h.controller.Stop()
}

func TestCalendarSyncTickRunsAgain(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)

	h.ticker.ch <- time.Now()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.Stop()
}

func TestCalendarSyncDropsTriggerWhileRunIsBlocked(t *testing.T) {
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	syncFeed := func() (contract.CalendarFeedSyncResult, error) {
		started <- struct{}{}
		<-release
		return contract.CalendarFeedSyncResult{}, nil
	}
	h := newCalendarSyncHarness(syncFeed)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, started)

	// Ticks and profile changes share this trigger; invoking it directly keeps the blocked run
	// deterministic without making the assertion depend on goroutine scheduling.
	h.controller.trigger()
	select {
	case <-started:
		t.Fatal("a second sync started while the first was blocked")
	default:
	}
	close(release)
	waitCalendarSyncDone(t, h.finished)
	h.controller.Stop()
}

func TestCalendarSyncChangedURLRunsOnce(t *testing.T) {
	changed := calendarSyncChangedURL
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.ProfileSaved(&changed)
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.ProfileSaved(&changed)
	select {
	case <-h.calls:
		t.Fatal("same URL started another sync")
	default:
	}
	h.controller.Stop()
}

func TestCalendarSyncClearingURLDoesNotRun(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	empty := "  "
	h.controller.ProfileSaved(nil)
	h.controller.ProfileSaved(&empty)
	select {
	case <-h.calls:
		t.Fatal("clearing the URL started a sync")
	default:
	}
	h.controller.Stop()
}

func TestCalendarSyncSavedURLBeforeSetupDoesNotRun(t *testing.T) {
	changed := calendarSyncChangedURL
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.ProfileSaved(&changed)
	select {
	case <-h.calls:
		t.Fatal("URL save before setup started a sync")
	default:
	}
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.Stop()
}

func TestCalendarSyncFailureOnlyLogs(t *testing.T) {
	logged := make(chan string, 1)
	h := newCalendarSyncHarness(func() (contract.CalendarFeedSyncResult, error) {
		return contract.CalendarFeedSyncResult{}, errors.New("feed unavailable")
	})
	h.controller.logf = func(format string, args ...any) {
		logged <- format
	}
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	select {
	case message := <-logged:
		if message != "[calendar-sync] sync failed: %v" {
			t.Fatalf("log format = %q", message)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("failed sync was not logged")
	}
	waitCalendarSyncDone(t, h.finished)
	h.controller.Stop()
}

func TestCalendarSyncStopEndsScheduleAndIgnoresTriggers(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.Stop()
	h.controller.Stop()
	h.controller.SetupCompleted()
	changed := calendarSyncChangedURL
	h.controller.ProfileSaved(&changed)
	h.controller.trigger()

	_, stopped := h.ticker.snapshot()
	if stopped != 1 {
		t.Fatalf("ticker stopped %d times, want 1", stopped)
	}
	select {
	case <-h.calls:
		t.Fatal("trigger ran after Stop")
	default:
	}
}

func TestCalendarSyncSetupResetAllowsAnotherCompletion(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.controller.Start()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)
	h.controller.SetupReset()
	h.controller.SetupCompleted()
	waitCalendarSync(t, h.calls)
	waitCalendarSyncDone(t, h.finished)

	h.mu.Lock()
	starts := h.starts
	h.mu.Unlock()
	if starts != 2 {
		t.Fatalf("ticker starts after reset = %d, want 2", starts)
	}
	h.controller.Stop()
}

func TestCalendarSyncStartSeedsURLWithoutRunning(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	url := calendarSyncTestURL
	h.controller.Start()
	h.controller.Start()
	h.controller.ProfileSaved(&url)
	if h.controller.lastURL != calendarSyncTestURL {
		t.Fatalf("remembered URL = %q, want %q", h.controller.lastURL, calendarSyncTestURL)
	}
	select {
	case <-h.calls:
		t.Fatal("Start or a same-URL save ran sync before setup")
	default:
	}
	h.controller.Stop()
}

func TestCalendarSyncStartLogsURLReadFailureWithoutStartingTicker(t *testing.T) {
	failure := errors.New("saved URL unavailable")
	ticker := &fakeTicker{ch: make(chan time.Time, 1)}
	tickerStarts := 0
	logged := false
	controller := NewCalendarSyncController(CalendarSyncOptions{
		ReadURL: func() (*string, error) { return nil, failure },
		Logf: func(format string, args ...any) {
			logged = format == "[calendar-sync] reading saved URL failed: %v" &&
				len(args) == 1 && args[0] == failure
		},
		NewTicker: func(time.Duration) TrayTicker {
			tickerStarts++
			return ticker
		},
	})

	controller.Start()
	if !logged || tickerStarts != 0 {
		t.Fatalf("logged=%v ticker starts=%d; want logged error and no ticker", logged, tickerStarts)
	}
	controller.Stop()
}

func TestCalendarSyncStartAcceptsNilURLWithoutTickerChange(t *testing.T) {
	h := newCalendarSyncHarness(calendarSyncOK)
	h.url = nil
	h.controller.Start()
	if h.controller.lastURL != "" || h.starts != 0 {
		t.Fatalf("remembered URL=%q ticker starts=%d; want empty and not ticking", h.controller.lastURL, h.starts)
	}
	select {
	case <-h.calls:
		t.Fatal("nil URL started a sync")
	default:
	}
	h.controller.Stop()
}

func TestCalendarSyncUsesAndStopsDefaultTicker(t *testing.T) {
	started := make(chan struct{}, 1)
	controller := NewCalendarSyncController(CalendarSyncOptions{
		Sync: func() (contract.CalendarFeedSyncResult, error) {
			started <- struct{}{}
			return contract.CalendarFeedSyncResult{}, nil
		},
	})
	controller.Start()
	controller.SetupCompleted()
	waitCalendarSync(t, started)

	controller.mu.Lock()
	created := controller.ticker != nil
	controller.mu.Unlock()
	if !created {
		t.Fatal("default ticker was not created")
	}
	controller.Stop()
}

func TestCalendarSyncLoopReturnsWhenTickerChannelCloses(t *testing.T) {
	ticker := &fakeTicker{ch: make(chan time.Time)}
	close(ticker.ch)
	controller := NewCalendarSyncController(CalendarSyncOptions{})
	controller.loop(ticker, make(chan struct{}))
}
