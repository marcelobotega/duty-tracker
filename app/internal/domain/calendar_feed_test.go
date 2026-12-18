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
// renderer fixtures where a reader can diff it against a real one; the files are unchanged from the
// Electron app's suite. The clock is 2026-01-15T10:00:00Z, whose Europe/Amsterdam wall clock is
// 11:00.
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

func TestParseCalendarFeed(t *testing.T) {
	t.Run("reads a UTC event into the business wall clock", func(t *testing.T) {
		got := parseFeedFixture(t, "utc-event", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "On-call", "2026-01-10T09:00:00", "2026-01-17T09:00:00"),
		})
	})

	t.Run("reads a floating event as the wall clock it names", func(t *testing.T) {
		got := parseFeedFixture(t, "floating-event", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "Floating", "2026-01-10T09:00:00", "2026-01-10T17:00:00"),
		})
	})

	t.Run("keeps the seconds an occurrence carries for a floating event", func(t *testing.T) {
		got := parseFeedFixture(t, "floating-with-seconds", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "Floating with seconds", "2026-01-10T09:00:45", "2026-01-10T17:00:45"),
		})
	})

	t.Run("converts a TZID event through its own zone and daylight saving", func(t *testing.T) {
		got := parseFeedFixture(t, "zoned-event-with-tzid", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "NY On-call", "2026-07-01T15:00:00", "2026-07-01T23:00:00"),
		})
	})

	t.Run("expands a daily recurrence, keeping the duration of each occurrence", func(t *testing.T) {
		got := parseFeedFixture(t, "daily-recurrence", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "Recurring", "2026-01-10T09:00:00", "2026-01-11T09:00:00"),
			feedOccurrence(t, "Recurring", "2026-01-11T09:00:00", "2026-01-12T09:00:00"),
			feedOccurrence(t, "Recurring", "2026-01-12T09:00:00", "2026-01-13T09:00:00"),
		})
	})

	t.Run("expands a floating recurrence on the wall clock, not through daylight saving", func(t *testing.T) {
		got := parseFeedFixture(t, "floating-daily-recurrence", calendarFeedClock)

		if starts := feedStarts(got); len(starts) != 3 ||
			starts[0] != "2026-01-10T08:00:00" ||
			starts[1] != "2026-01-11T08:00:00" ||
			starts[2] != "2026-01-12T08:00:00" {
			t.Errorf("starts = %v", starts)
		}
	})

	t.Run("refuses a body that is not a calendar", func(t *testing.T) {
		assertFeedParseRefused(t, "invalid")
	})

	t.Run("answers an empty list for a calendar with no VEVENT", func(t *testing.T) {
		if got := parseFeedFixture(t, "empty-calendar", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})

	t.Run("caps the parsed occurrences at a thousand, keeping the first ones in order", func(t *testing.T) {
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
	})

	for _, name := range []string{"minutely-recurrence", "secondly-recurrence", "hourly-recurrence"} {
		t.Run("drops the "+name+" event before expanding it", func(t *testing.T) {
			if got := parseFeedFixture(t, name, calendarFeedClock); len(got) != 0 {
				t.Errorf("events = %v, want none", got)
			}
		})
	}

	t.Run("drops an all-day event", func(t *testing.T) {
		if got := parseFeedFixture(t, "all-day-event", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})

	t.Run("keeps an event whose DTSTART names VALUE=DATE-TIME", func(t *testing.T) {
		got := parseFeedFixture(t, "value-date-time", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "Value date-time", "2026-01-10T08:00:00", "2026-01-10T16:00:00"),
		})
	})

	t.Run("drops a VEVENT with no DTSTART", func(t *testing.T) {
		if got := parseFeedFixture(t, "no-dtstart", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})

	t.Run("applies a same-series override and ignores an unrelated series", func(t *testing.T) {
		got := parseFeedFixture(t, "recurrence-override", calendarFeedClock)

		assertFeedEvents(t, got, []CalendarFeedEvent{
			feedOccurrence(t, "Master", "2026-01-01T09:00:00", "2026-01-01T17:00:00"),
			feedOccurrence(t, "Moved", "2026-01-02T14:00:00", "2026-01-02T18:00:00"),
			feedOccurrence(t, "Master", "2026-01-03T09:00:00", "2026-01-03T17:00:00"),
		})
	})

	t.Run("refuses a calendar whose recurrence rule is malformed", func(t *testing.T) {
		assertFeedParseRefused(t, "malformed-recurrence")
	})

	t.Run("answers nothing for an event before the window", func(t *testing.T) {
		if got := parseFeedFixture(t, "event-before-window", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})

	t.Run("answers nothing for an event after the window", func(t *testing.T) {
		if got := parseFeedFixture(t, "event-after-window", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})

	t.Run("bounds the window on the seconds the clock carries", func(t *testing.T) {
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
	})

	t.Run("skips a whole series that ends before the window", func(t *testing.T) {
		if got := parseFeedFixture(t, "recurrence-before-window", calendarFeedClock); len(got) != 0 {
			t.Errorf("events = %v, want none", got)
		}
	})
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
