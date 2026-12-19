package domain

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

// The parser's cases, one .ics file per case. The feed is the input, so it lives beside the
// renderer fixtures where a reader can diff it against a real one. The clock is
// 2026-01-15T10:00:00Z, whose Europe/Amsterdam wall clock is 11:00.
const calendarFeedFixtureDir = "../../frontend/test/fixtures/calendar-feed"

var calendarFeedClock = mustFixedClock("2026-01-15T10:00:00Z")

func mustFixedClock(instant string) Clock {
	clock, err := FixedClockFromString(instant)
	if err != nil {
		panic(err)
	}

	return clock
}

func readFeedFixture(t *testing.T, name string) string {
	t.Helper()

	contents, err := os.ReadFile(filepath.Join(calendarFeedFixtureDir, name+".ics"))
	if err != nil {
		t.Fatalf("read fixture %s: %v", name, err)
	}

	return string(contents)
}

func parseFeedFixture(t *testing.T, name string, clock Clock) []CalendarFeedEvent {
	t.Helper()

	events, err := ParseCalendarFeed(readFeedFixture(t, name), clock)
	if err != nil {
		t.Fatalf("ParseCalendarFeed(%s): %v", name, err)
	}

	return events
}

func dateTime(t *testing.T, text string) LocalDateTime {
	t.Helper()

	value, err := ParseLocalDateTime(text)
	if err != nil {
		t.Fatalf("ParseLocalDateTime(%q): %v", text, err)
	}

	return value
}

func feedOccurrence(t *testing.T, summary, start, end string) CalendarFeedEvent {
	t.Helper()

	return CalendarFeedEvent{
		Summary:       summary,
		StartDateTime: dateTime(t, start),
		EndDateTime:   dateTime(t, end),
	}
}

func feedStarts(events []CalendarFeedEvent) []string {
	starts := make([]string, len(events))
	for i, event := range events {
		starts[i] = FormatAPITimestampOf(event.StartDateTime)
	}

	return starts
}

func assertFeedEvents(t *testing.T, got, want []CalendarFeedEvent) {
	t.Helper()

	for i := range got {
		got[i].SeriesUID = ""
		got[i].RecurrenceID = ""
	}

	if len(got) != len(want) {
		t.Fatalf("got %d events (%v), want %d (%v)", len(got), got, len(want), want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("event[%d] = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func assertFeedParseRefused(t *testing.T, name string) {
	t.Helper()

	_, err := ParseCalendarFeed(readFeedFixture(t, name), calendarFeedClock)
	if err == nil {
		t.Fatalf("ParseCalendarFeed(%s) accepted the feed", name)
	}
	var appErr *AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *AppError", err, err)
	}
	if appErr.Code != "CALENDAR_FEED_PARSE" {
		t.Errorf("code = %q, want CALENDAR_FEED_PARSE", appErr.Code)
	}
	if !strings.HasPrefix(appErr.Message, "Failed to parse calendar feed") {
		t.Errorf("message = %q, want prefix 'Failed to parse calendar feed'", appErr.Message)
	}
}

func assertFeedFixtureEvents(t *testing.T, name string, want ...CalendarFeedEvent) {
	t.Helper()

	assertFeedEvents(t, parseFeedFixture(t, name, calendarFeedClock), want)
}

func assertFeedFixtureEmpty(t *testing.T, name string) {
	t.Helper()

	if got := parseFeedFixture(t, name, calendarFeedClock); len(got) != 0 {
		t.Errorf("events = %v, want none", got)
	}
}

func assertFeedStarts(t *testing.T, name string, want ...string) {
	t.Helper()

	got := feedStarts(parseFeedFixture(t, name, calendarFeedClock))
	if len(got) != len(want) {
		t.Fatalf("starts = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("starts[%d] = %s, want %s", i, got[i], want[i])
		}
	}
}

func TestParseCalendarFeed(t *testing.T) {
	t.Run("reads a UTC event into the business wall clock", func(t *testing.T) {
		assertFeedFixtureEvents(t, "utc-event",
			feedOccurrence(t, "On-call", "2026-01-10T09:00:00", "2026-01-17T09:00:00"))
	})

	t.Run("reads a floating event as the wall clock it names", func(t *testing.T) {
		assertFeedFixtureEvents(t, "floating-event",
			feedOccurrence(t, "Floating", "2026-01-10T09:00:00", "2026-01-10T17:00:00"))
	})

	t.Run("keeps the seconds an occurrence carries for a floating event", func(t *testing.T) {
		assertFeedFixtureEvents(t, "floating-with-seconds",
			feedOccurrence(t, "Floating with seconds", "2026-01-10T09:00:45", "2026-01-10T17:00:45"))
	})

	t.Run("converts a TZID event through its own zone and daylight saving", func(t *testing.T) {
		assertFeedFixtureEvents(t, "zoned-event-with-tzid",
			feedOccurrence(t, "NY On-call", "2026-07-01T15:00:00", "2026-07-01T23:00:00"))
	})

	t.Run("expands a daily recurrence, keeping the duration of each occurrence", func(t *testing.T) {
		assertFeedFixtureEvents(t, "daily-recurrence",
			feedOccurrence(t, "Recurring", "2026-01-10T09:00:00", "2026-01-11T09:00:00"),
			feedOccurrence(t, "Recurring", "2026-01-11T09:00:00", "2026-01-12T09:00:00"),
			feedOccurrence(t, "Recurring", "2026-01-12T09:00:00", "2026-01-13T09:00:00"))
	})

	t.Run("expands a floating recurrence on the wall clock, not through daylight saving", func(t *testing.T) {
		assertFeedStarts(t, "floating-daily-recurrence",
			"2026-01-10T08:00:00",
			"2026-01-11T08:00:00",
			"2026-01-12T08:00:00")
	})

	t.Run("refuses a body that is not a calendar", func(t *testing.T) {
		assertFeedParseRefused(t, "invalid")
	})

	t.Run("answers an empty list for a calendar with no VEVENT", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "empty-calendar")
	})

	t.Run("caps the parsed occurrences at a thousand, keeping the first ones in order", assertRecurrenceCap)

	for _, name := range []string{"minutely-recurrence", "secondly-recurrence", "hourly-recurrence"} {
		t.Run("drops the "+name+" event before expanding it", func(t *testing.T) {
			assertFeedFixtureEmpty(t, name)
		})
	}

	t.Run("drops an all-day event", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "all-day-event")
	})

	t.Run("keeps an event whose DTSTART names VALUE=DATE-TIME", func(t *testing.T) {
		assertFeedFixtureEvents(t, "value-date-time",
			feedOccurrence(t, "Value date-time", "2026-01-10T08:00:00", "2026-01-10T16:00:00"))
	})

	t.Run("drops a VEVENT with no DTSTART", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "no-dtstart")
	})

	t.Run("applies a same-series override and ignores an unrelated series", func(t *testing.T) {
		assertFeedFixtureEvents(t, "recurrence-override",
			feedOccurrence(t, "Master", "2026-01-01T09:00:00", "2026-01-01T17:00:00"),
			feedOccurrence(t, "Moved", "2026-01-02T14:00:00", "2026-01-02T18:00:00"),
			feedOccurrence(t, "Master", "2026-01-03T09:00:00", "2026-01-03T17:00:00"))
	})

	t.Run("refuses a calendar whose recurrence rule is malformed", func(t *testing.T) {
		assertFeedParseRefused(t, "malformed-recurrence")
	})

	t.Run("answers nothing for an event before the window", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "event-before-window")
	})

	t.Run("answers nothing for an event after the window", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "event-after-window")
	})

	t.Run("bounds the window on the seconds the clock carries", assertWindowBoundary)

	t.Run("skips a whole series that ends before the window", func(t *testing.T) {
		assertFeedFixtureEmpty(t, "recurrence-before-window")
	})
}

func parseFeedComponents(t *testing.T, components string) []CalendarFeedEvent {
	t.Helper()

	feed := "BEGIN:VCALENDAR\nVERSION:2.0\n" + components + "END:VCALENDAR\n"
	events, err := ParseCalendarFeed(feed, calendarFeedClock)
	if err != nil {
		t.Fatalf("ParseCalendarFeed: %v", err)
	}
	return events
}

func TestParseCalendarFeedPlainEventIdentity(t *testing.T) {
	events := parseFeedComponents(t, "BEGIN:VEVENT\nUID:plain\nDTSTART:20260110T080000Z\nDTEND:20260110T090000Z\nEND:VEVENT\n")
	if len(events) != 1 || events[0].SeriesUID != "plain" || events[0].RecurrenceID != "" {
		t.Fatalf("events = %+v, want one plain event with UID and no recurrence ID", events)
	}
}

func TestParseCalendarFeedExpandedOccurrenceRecurrenceIDs(t *testing.T) {
	events := parseFeedComponents(t, "BEGIN:VEVENT\nUID:series\nDTSTART:20260110T080045Z\nDURATION:PT1H\nRRULE:FREQ=DAILY;COUNT=2\nEND:VEVENT\n")
	if len(events) != 2 {
		t.Fatalf("got %d events, want 2: %+v", len(events), events)
	}
	for i, wantID := range []string{"2026-01-10T09:00", "2026-01-11T09:00"} {
		if events[i].SeriesUID != "series" || events[i].RecurrenceID != wantID {
			t.Errorf("event[%d] identity = (%q, %q), want (%q, %q)", i, events[i].SeriesUID, events[i].RecurrenceID, "series", wantID)
		}
	}
}

func TestParseCalendarFeedOverrideIdentity(t *testing.T) {
	events := parseFeedComponents(t, "BEGIN:VEVENT\nUID:series\nDTSTART:20260110T080000Z\nDURATION:PT1H\nRRULE:FREQ=DAILY;COUNT=2\nEND:VEVENT\n"+
		"BEGIN:VEVENT\nUID:series\nRECURRENCE-ID:20260111T080000Z\nDTSTART:20260112T120000Z\nDTEND:20260112T130000Z\nEND:VEVENT\n")
	if len(events) != 2 {
		t.Fatalf("got %d events, want 2: %+v", len(events), events)
	}
	if events[1].StartDateTime != dateTime(t, "2026-01-12T13:00:00") || events[1].SeriesUID != "series" || events[1].RecurrenceID != "2026-01-11T09:00" {
		t.Errorf("override = %+v, want moved start with master UID and original recurrence ID", events[1])
	}
}

func TestCalendarFeedEventFeedKey(t *testing.T) {
	cases := []struct {
		name         string
		seriesUID    string
		recurrenceID string
		want         string
	}{
		{name: "plain event", seriesUID: "plain", want: "plain|"},
		{name: "expanded occurrence", seriesUID: "series", recurrenceID: "2026-01-10T09:00", want: "series|2026-01-10T09:00"},
		{name: "override", seriesUID: "series", recurrenceID: "2026-01-11T09:00", want: "series|2026-01-11T09:00"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			event := CalendarFeedEvent{SeriesUID: tc.seriesUID, RecurrenceID: tc.recurrenceID}
			if got := event.FeedKey(); got != tc.want {
				t.Errorf("FeedKey() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestParseCalendarFeedCancelledMaster(t *testing.T) {
	events := parseFeedComponents(t, "BEGIN:VEVENT\nUID:series\nDTSTART:20260110T080000Z\nDURATION:PT1H\nRRULE:FREQ=DAILY;COUNT=2\nSTATUS: cancelled \nEND:VEVENT\n"+
		"BEGIN:VEVENT\nUID:series\nRECURRENCE-ID:20260111T080000Z\nDTSTART:20260112T120000Z\nDTEND:20260112T130000Z\nEND:VEVENT\n")
	if len(events) != 0 {
		t.Errorf("events = %+v, want none", events)
	}
}

func TestParseCalendarFeedCancelledOverride(t *testing.T) {
	events := parseFeedComponents(t, "BEGIN:VEVENT\nUID:series\nDTSTART:20260110T080000Z\nDURATION:PT1H\nRRULE:FREQ=DAILY;COUNT=2\nEND:VEVENT\n"+
		"BEGIN:VEVENT\nUID:series\nRECURRENCE-ID:20260111T080000Z\nDTSTART:20260112T120000Z\nDTEND:20260112T130000Z\nSTATUS: cAnCeLLeD \nEND:VEVENT\n")
	if len(events) != 2 {
		t.Fatalf("got %d events, want 2: %+v", len(events), events)
	}
	if events[1].StartDateTime != dateTime(t, "2026-01-11T09:00:00") || events[1].RecurrenceID != "2026-01-11T09:00" {
		t.Errorf("event = %+v, want master's original occurrence", events[1])
	}
}

func assertRecurrenceCap(t *testing.T) {
	t.Helper()

	events := parseFeedFixture(t, "recurrence-cap", calendarFeedClock)
	if len(events) != 1000 {
		t.Fatalf("len(events) = %d, want 1000", len(events))
	}
	starts := feedStarts(events)
	if starts[0] != "2026-01-01T09:00:00" {
		t.Errorf("first start = %s, want 2026-01-01T09:00:00", starts[0])
	}
	if starts[len(starts)-1] != "2028-09-26T10:00:00" {
		t.Errorf("last start = %s, want 2028-09-26T10:00:00", starts[len(starts)-1])
	}
	sorted := append([]string(nil), starts...)
	sort.Strings(sorted)
	for i := range starts {
		if starts[i] != sorted[i] {
			t.Fatalf("starts are not in ascending order at %d: %s vs %s", i, starts[i], sorted[i])
		}
	}
}

func assertWindowBoundary(t *testing.T) {
	t.Helper()

	events, err := ParseCalendarFeed(
		readFeedFixture(t, "window-boundary"),
		mustFixedClock("2026-01-15T10:00:30Z"),
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].Summary != "One year ago, fifteen seconds after" {
		t.Errorf("events = %+v", events)
	}
}

func TestAddWallClockYears(t *testing.T) {
	t.Run("clamps 29 February to the shorter month", func(t *testing.T) {
		leap := dateTime(t, "2028-02-29T10:00:00")
		got := AddWallClockYears(leap, -1)
		want := dateTime(t, "2027-02-28T10:00:00")
		if got != want {
			t.Errorf("AddWallClockYears = %+v, want %+v", got, want)
		}
	})

	t.Run("keeps the time and adds calendar years", func(t *testing.T) {
		value := dateTime(t, "2026-01-15T11:00:30")
		if got := AddWallClockYears(value, 10); got != dateTime(t, "2036-01-15T11:00:30") {
			t.Errorf("AddWallClockYears(+10) = %+v", got)
		}
	})
}
