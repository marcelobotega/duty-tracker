package usecase

import (
	"errors"
	"fmt"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

const calendarFeedURL = "https://app.incident.io/feed.ics"

type fakeCalendarFeedProfiles struct {
	row *ProfileRow
}

func (p fakeCalendarFeedProfiles) Find() (*ProfileRow, error) {
	if p.row == nil {
		return nil, nil
	}
	copied := *p.row

	return &copied, nil
}

func profilesWithFeedURL(url *string) fakeCalendarFeedProfiles {
	if url == nil {
		return fakeCalendarFeedProfiles{}
	}

	return fakeCalendarFeedProfiles{row: &ProfileRow{CalendarFeedURL: url}}
}

func feedURL(value string) *string { return &value }

type fakeCalendarFeedGateway struct {
	fetches []string
	fetch   func(url string) (string, error)
}

func (g *fakeCalendarFeedGateway) Fetch(url string) (string, error) {
	g.fetches = append(g.fetches, url)
	if g.fetch != nil {
		return g.fetch(url)
	}

	return "ICS-DATA", nil
}

func feedEvent(t *testing.T, startDateTime string, summary ...string) domain.CalendarFeedEvent {
	t.Helper()

	value, err := domain.ParseLocalDateTime(startDateTime)
	if err != nil {
		t.Fatalf("ParseLocalDateTime(%q): %v", startDateTime, err)
	}
	name := startDateTime
	if len(summary) > 0 {
		name = summary[0]
	}

	return domain.CalendarFeedEvent{
		Summary:       name,
		StartDateTime: value,
		EndDateTime:   value,
	}
}

func feedSummaries(events []contract.CalendarFeedEvent) []string {
	summaries := make([]string, len(events))
	for i, event := range events {
		summaries[i] = event.Summary
	}

	return summaries
}

func assertStrings(t *testing.T, got, want []string) {
	t.Helper()

	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
}

func TestCalendarFeedPreviewUseCase(t *testing.T) {
	clock := fixedClock(t, "2026-01-15T10:00:00Z")

	t.Run("refuses a store with no profile before it validates or fetches anything", func(t *testing.T) {
		feed := &fakeCalendarFeedGateway{}
		parseCalls := 0
		parse := func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) {
			parseCalls++

			return nil, nil
		}

		_, err := PreviewCalendarFeed(profilesWithFeedURL(nil), clock, feed, parse)()
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "CALENDAR_FEED_NOT_CONFIGURED" {
			t.Fatalf("err = %v, want CALENDAR_FEED_NOT_CONFIGURED", err)
		}
		if len(feed.fetches) != 0 || parseCalls != 0 {
			t.Errorf("fetches = %v, parseCalls = %d, want none", feed.fetches, parseCalls)
		}
	})

	t.Run("refuses a profile with no feed URL, as for an absent one", func(t *testing.T) {
		feed := &fakeCalendarFeedGateway{}

		_, err := PreviewCalendarFeed(profilesWithFeedURL(nil), clock, feed,
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil })()

		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "CALENDAR_FEED_NOT_CONFIGURED" {
			t.Fatalf("err = %v, want CALENDAR_FEED_NOT_CONFIGURED", err)
		}
		if len(feed.fetches) != 0 {
			t.Errorf("fetches = %v, want none", feed.fetches)
		}
	})

	t.Run("refuses an invalid URL before the request leaves", func(t *testing.T) {
		feed := &fakeCalendarFeedGateway{}
		profiles := profilesWithFeedURL(feedURL("http://app.incident.io/feed.ics"))

		_, err := PreviewCalendarFeed(profiles, clock, feed,
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil })()

		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "INVALID_CALENDAR_FEED_URL" {
			t.Fatalf("err = %v, want INVALID_CALENDAR_FEED_URL", err)
		}
		if len(feed.fetches) != 0 {
			t.Errorf("fetches = %v, want none", feed.fetches)
		}
	})

	t.Run("fetches the stored URL once and hands the document to the parser with the clock", func(t *testing.T) {
		feed := &fakeCalendarFeedGateway{}
		parseCalls := 0
		var parsedICS string
		var parsedClock domain.Clock
		parse := func(ics string, gotClock domain.Clock) ([]domain.CalendarFeedEvent, error) {
			parseCalls++
			parsedICS = ics
			parsedClock = gotClock

			return nil, nil
		}

		if _, err := PreviewCalendarFeed(profilesWithFeedURL(feedURL(calendarFeedURL)), clock, feed, parse)(); err != nil {
			t.Fatal(err)
		}

		assertStrings(t, feed.fetches, []string{calendarFeedURL})
		if parseCalls != 1 || parsedICS != "ICS-DATA" || parsedClock != clock {
			t.Errorf("parse calls = %d, ics = %q, clock matches = %v", parseCalls, parsedICS, parsedClock == clock)
		}
	})

	t.Run("surfaces gateway and parser failures as their own codes", func(t *testing.T) {
		failures := []error{
			domain.NewCalendarFeedAuthenticationError(),
			domain.NewCalendarFeedFetchError("Calendar feed upstream returned HTTP 500"),
			domain.NewCalendarFeedParseError("Failed to parse calendar feed: broken"),
		}
		for _, failure := range failures {
			feed := &fakeCalendarFeedGateway{fetch: func(string) (string, error) {
				return "", failure
			}}
			_, err := PreviewCalendarFeed(profilesWithFeedURL(feedURL(calendarFeedURL)), clock, feed,
				func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil })()
			if err != failure {
				t.Errorf("err = %v, want exact failure %v", err, failure)
			}
		}

		parseFailure := domain.NewCalendarFeedParseError("Failed to parse calendar feed: broken")
		feed := &fakeCalendarFeedGateway{}
		_, err := PreviewCalendarFeed(profilesWithFeedURL(feedURL(calendarFeedURL)), clock, feed,
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, parseFailure })()
		if err != parseFailure {
			t.Errorf("parse err = %v, want exact failure %v", err, parseFailure)
		}
	})

	t.Run("splits the events into what is ahead and the past year, dropping the rest", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			feedEvent(t, "2026-01-10T09:00:00", "Past"),
			feedEvent(t, "2026-01-20T09:00:00", "Upcoming"),
			feedEvent(t, "2024-12-01T09:00:00", "Too old"),
			feedEvent(t, "2026-01-15T11:00:00", "Now"),
			feedEvent(t, "2026-01-15T10:59:59", "Just before"),
		}

		preview, err := PreviewCalendarFeed(
			profilesWithFeedURL(feedURL(calendarFeedURL)),
			clock,
			&fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil },
		)()
		if err != nil {
			t.Fatal(err)
		}

		assertStrings(t, feedSummaries(preview.Upcoming), []string{"Now", "Upcoming"})
		assertStrings(t, feedSummaries(preview.Past), []string{"Just before", "Past"})
	})

	t.Run("keeps the seconds of the clock on the split boundary", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			feedEvent(t, "2026-01-15T11:00:45", "Later this minute"),
			feedEvent(t, "2026-01-15T11:00:15", "Earlier this minute"),
		}

		preview, err := PreviewCalendarFeed(
			profilesWithFeedURL(feedURL(calendarFeedURL)),
			fixedClock(t, "2026-01-15T10:00:30Z"),
			&fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil },
		)()
		if err != nil {
			t.Fatal(err)
		}

		assertStrings(t, feedSummaries(preview.Upcoming), []string{"Later this minute"})
		assertStrings(t, feedSummaries(preview.Past), []string{"Earlier this minute"})
	})

	t.Run("answers each list in its own order: soonest first, most recent first", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			feedEvent(t, "2026-03-01T09:00:00", "March"),
			feedEvent(t, "2026-02-01T09:00:00", "February"),
			feedEvent(t, "2025-12-01T09:00:00", "December"),
			feedEvent(t, "2025-06-01T09:00:00", "June"),
		}

		preview, err := PreviewCalendarFeed(
			profilesWithFeedURL(feedURL(calendarFeedURL)),
			clock,
			&fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil },
		)()
		if err != nil {
			t.Fatal(err)
		}

		assertStrings(t, feedSummaries(preview.Upcoming), []string{"February", "March"})
		assertStrings(t, feedSummaries(preview.Past), []string{"December", "June"})
	})

	t.Run("keeps a hundred events per list", func(t *testing.T) {
		events := make([]domain.CalendarFeedEvent, 0, 300)
		for index := 0; index < 300; index++ {
			day := index%28 + 1
			month := index/28 + 2
			if index%2 == 0 {
				events = append(events, feedEvent(
					t,
					fmt.Sprintf("2026-%02d-%02dT09:00:00", month, day),
					fmt.Sprintf("upcoming-%d", index),
				))
			} else {
				events = append(events, feedEvent(
					t,
					fmt.Sprintf("2025-%02d-%02dT09:00:00", month, day),
					fmt.Sprintf("past-%d", index),
				))
			}
		}

		preview, err := PreviewCalendarFeed(
			profilesWithFeedURL(feedURL(calendarFeedURL)),
			clock,
			&fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil },
		)()
		if err != nil {
			t.Fatal(err)
		}

		if len(preview.Upcoming) != MaxPreviewEvents || len(preview.Past) != MaxPreviewEvents {
			t.Errorf("upcoming = %d, past = %d, want %d each",
				len(preview.Upcoming), len(preview.Past), MaxPreviewEvents)
		}
	})

	t.Run("answers the event as the response shape, field for field", func(t *testing.T) {
		parsed := feedEvent(t, "2026-02-01T09:00:00", "On-call")

		preview, err := PreviewCalendarFeed(
			profilesWithFeedURL(feedURL(calendarFeedURL)),
			clock,
			&fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) {
				return []domain.CalendarFeedEvent{parsed}, nil
			},
		)()
		if err != nil {
			t.Fatal(err)
		}

		if len(preview.Upcoming) != 1 || len(preview.Past) != 0 {
			t.Fatalf("preview = %+v", preview)
		}
		want := contract.CalendarFeedEvent{
			StartDateTime: "2026-02-01T09:00:00",
			EndDateTime:   "2026-02-01T09:00:00",
			Summary:       "On-call",
		}
		if preview.Upcoming[0] != want {
			t.Errorf("event = %+v, want %+v", preview.Upcoming[0], want)
		}
		if preview.Past == nil {
			t.Error("past = nil, want an empty list")
		}
	})
}
