package ipc

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

const feedOperationURL = "https://app.incident.io/feed.ics"

var dailyRecurrenceICS = mustReadFeedFixture("daily-recurrence.ics")

func mustReadFeedFixture(name string) string {
	contents, err := os.ReadFile(filepath.Join("..", "..", "frontend", "test", "fixtures", "calendar-feed", name))
	if err != nil {
		panic(err)
	}

	return string(contents)
}

func setProfileFeedURL(repo *fakeProfileRepository, url *string) {
	row := repo.rows[1]
	row.CalendarFeedURL = url
	repo.rows[1] = row
}

type fakeFeedGateway struct {
	fetched []string
	fetch   func(string) (string, error)
}

type fakeDismissedOccurrences struct {
	keys map[string]bool
}

type fakeCalendarSyncRunStore struct {
	run usecase.CalendarSyncRun
	err error
}

func (s fakeCalendarSyncRunStore) ReadCalendarSyncRun() (usecase.CalendarSyncRun, error) {
	return s.run, s.err
}

func (fakeCalendarSyncRunStore) WriteCalendarSyncRun(usecase.CalendarSyncRun) error { return nil }

func newFakeDismissedOccurrences() *fakeDismissedOccurrences {
	return &fakeDismissedOccurrences{keys: make(map[string]bool)}
}

func (d *fakeDismissedOccurrences) Dismiss(feedKey, _ string) error {
	d.keys[feedKey] = true
	return nil
}

func (d *fakeDismissedOccurrences) IsDismissed(feedKey string) (bool, error) {
	return d.keys[feedKey], nil
}

func (g *fakeFeedGateway) Fetch(url string) (string, error) {
	g.fetched = append(g.fetched, url)
	if g.fetch != nil {
		return g.fetch(url)
	}

	return dailyRecurrenceICS, nil
}

func TestCalendarFeedPreviewOperation(t *testing.T) {
	newFixture := func(t *testing.T, clockInstant string) (*CalendarFeedService, *fakeProfileRepository, *fakeFeedGateway) {
		t.Helper()
		repo := newFakeProfileRepository()
		gateway := &fakeFeedGateway{}
		service := NewCalendarFeedService(
			repo,
			fixedClockAt(t, clockInstant),
			gateway,
			domain.ParseCalendarFeed,
			newFakeOnCallPeriods(nil),
			newFakeDismissedOccurrences(),
			fakeCalendarSyncRunStore{},
		)

		return service, repo, gateway
	}

	t.Run("answers CALENDAR_FEED_NOT_CONFIGURED for the seeded profile, which has no feed URL", func(t *testing.T) {
		service, _, gateway := newFixture(t, "2025-12-01T10:00:00Z")

		_, err := service.Preview()
		refusal := appError(t, err)
		if refusal.Code != "CALENDAR_FEED_NOT_CONFIGURED" ||
			refusal.Message != "No calendar feed URL is configured in the engineer profile" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(gateway.fetched) != 0 {
			t.Errorf("fetched = %v, want none", gateway.fetched)
		}
	})

	t.Run("fetches the profile URL and answers both lists the parser produced", func(t *testing.T) {
		service, repo, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef(feedOperationURL))

		got, err := service.Preview()
		if err != nil {
			t.Fatal(err)
		}

		want := contract.CalendarFeedPreview{
			Upcoming: []contract.CalendarFeedEvent{
				{
					StartDateTime: "2026-01-10T09:00:00",
					EndDateTime:   "2026-01-11T09:00:00",
					Summary:       "Recurring",
				},
				{
					StartDateTime: "2026-01-11T09:00:00",
					EndDateTime:   "2026-01-12T09:00:00",
					Summary:       "Recurring",
				},
				{
					StartDateTime: "2026-01-12T09:00:00",
					EndDateTime:   "2026-01-13T09:00:00",
					Summary:       "Recurring",
				},
			},
			Past: []contract.CalendarFeedEvent{},
		}
		assertProfile(t, got, want)
		assertProfile(t, gateway.fetched, []string{feedOperationURL})
	})

	t.Run("carries the two feed failures as their own codes, never INTERNAL", func(t *testing.T) {
		service, repo, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef(feedOperationURL))

		gateway.fetch = func(string) (string, error) {
			return "", domain.NewCalendarFeedAuthenticationError()
		}
		_, err := service.Preview()
		refusal := appError(t, err)
		if refusal.Code != "CALENDAR_FEED_AUTHENTICATION" ||
			refusal.Message != "The calendar feed URL was rejected by the upstream server. Please check the URL in your profile." {
			t.Errorf("auth refusal = %+v", refusal)
		}

		gateway.fetch = func(string) (string, error) {
			return "", domain.NewCalendarFeedFetchError("Failed to fetch calendar feed")
		}
		_, err = service.Preview()
		refusal = appError(t, err)
		if refusal.Code != "CALENDAR_FEED_FETCH" || refusal.Message != "Failed to fetch calendar feed" {
			t.Errorf("fetch refusal = %+v", refusal)
		}
	})

	t.Run("reports an unparsable feed as CALENDAR_FEED_PARSE", func(t *testing.T) {
		service, repo, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef(feedOperationURL))
		gateway.fetch = func(string) (string, error) { return "not a calendar", nil }

		_, err := service.Preview()
		refusal := appError(t, err)
		if refusal.Code != "CALENDAR_FEED_PARSE" {
			t.Errorf("code = %q, want CALENDAR_FEED_PARSE", refusal.Code)
		}
	})

	t.Run("refuses an invalid stored URL before the gateway runs", func(t *testing.T) {
		service, repo, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef("http://app.incident.io/feed.ics"))

		_, err := service.Preview()
		refusal := appError(t, err)
		if refusal.Code != "INVALID_CALENDAR_FEED_URL" || refusal.Message != "Calendar feed URL must use HTTPS" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(gateway.fetched) != 0 {
			t.Errorf("fetched = %v, want none", gateway.fetched)
		}
	})
}

func TestCalendarFeedSyncOperation(t *testing.T) {
	newFixture := func(t *testing.T, clockInstant string) (*CalendarFeedService, *fakeProfileRepository, *fakeFeedGateway) {
		t.Helper()
		repo := newFakeProfileRepository()
		gateway := &fakeFeedGateway{}
		service := NewCalendarFeedService(
			repo,
			fixedClockAt(t, clockInstant),
			gateway,
			domain.ParseCalendarFeed,
			newFakeOnCallPeriods(nil),
			newFakeDismissedOccurrences(),
			fakeCalendarSyncRunStore{},
		)
		return service, repo, gateway
	}

	t.Run("answers the imported and skipped report", func(t *testing.T) {
		service, repo, _ := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef(feedOperationURL))

		got, err := service.Sync()
		if err != nil {
			t.Fatal(err)
		}
		if got != (contract.CalendarFeedSyncResult{Imported: 3}) {
			t.Errorf("sync = %+v, want three imported events", got)
		}
	})

	t.Run("preserves a feed AppError code", func(t *testing.T) {
		service, repo, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		setProfileFeedURL(repo, stringRef(feedOperationURL))
		gateway.fetch = func(string) (string, error) { return "", domain.NewCalendarFeedAuthenticationError() }

		_, err := service.Sync()
		if refusal := appError(t, err); refusal.Code != "CALENDAR_FEED_AUTHENTICATION" {
			t.Errorf("code = %q, want CALENDAR_FEED_AUTHENTICATION", refusal.Code)
		}
	})

	t.Run("does not reject an unconfigured profile", func(t *testing.T) {
		service, _, gateway := newFixture(t, "2025-12-01T10:00:00Z")
		got, err := service.Sync()
		if err != nil || got != (contract.CalendarFeedSyncResult{}) || len(gateway.fetched) != 0 {
			t.Errorf("sync = %+v, %v; fetched = %v", got, err, gateway.fetched)
		}
	})
}

func TestCalendarFeedLastRunMapsPersistedSummary(t *testing.T) {
	want := usecase.CalendarSyncRun{RanAt: "2026-01-15T11:00", Imported: 2, Updated: 3, Skipped: 4}
	service := NewCalendarFeedService(
		newFakeProfileRepository(), fixedClockAt(t, "2025-12-01T10:00:00Z"), &fakeFeedGateway{},
		domain.ParseCalendarFeed, newFakeOnCallPeriods(nil), newFakeDismissedOccurrences(),
		fakeCalendarSyncRunStore{run: want},
	)

	got, err := service.LastRun()
	if err != nil {
		t.Fatal(err)
	}
	if got != (contract.CalendarFeedLastRun{RanAt: want.RanAt, Imported: want.Imported, Updated: want.Updated, Skipped: want.Skipped}) {
		t.Errorf("last run = %+v, want summary %+v", got, want)
	}
}

func TestCalendarFeedLastRunPreservesAppErrorCode(t *testing.T) {
	failure := domain.NewCalendarFeedFetchError("fetch failed")
	service := NewCalendarFeedService(
		newFakeProfileRepository(), fixedClockAt(t, "2025-12-01T10:00:00Z"), &fakeFeedGateway{},
		domain.ParseCalendarFeed, newFakeOnCallPeriods(nil), newFakeDismissedOccurrences(),
		fakeCalendarSyncRunStore{err: failure},
	)

	_, err := service.LastRun()
	if got := appError(t, err); got.Code != "CALENDAR_FEED_FETCH" {
		t.Errorf("error code = %q, want CALENDAR_FEED_FETCH", got.Code)
	}
}

var _ usecase.CalendarFeedParser = domain.ParseCalendarFeed
