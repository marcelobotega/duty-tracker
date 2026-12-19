package usecase

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

type syncProfileReader struct {
	row *ProfileRow
	err error
}

func (r syncProfileReader) Find() (*ProfileRow, error) { return r.row, r.err }

type syncPeriods struct {
	rows         map[int]PeriodRow
	nextID       int
	createErr    error
	createNil    bool
	overlapErr   error
	createCalls  int
	overlapCalls int
}

func newSyncPeriods() *syncPeriods {
	return &syncPeriods{rows: make(map[int]PeriodRow), nextID: 1}
}

func (p *syncPeriods) ExistsOverlapping(start, end string, _ *int) (bool, error) {
	p.overlapCalls++
	if p.overlapErr != nil {
		return false, p.overlapErr
	}
	for _, row := range p.rows {
		if row.StartDateTime < end && row.EndDateTime > start {
			return true, nil
		}
	}
	return false, nil
}

func (p *syncPeriods) Create(values PeriodColumns) (*PeriodRow, error) {
	p.createCalls++
	if p.createErr != nil {
		return nil, p.createErr
	}
	if p.createNil {
		return nil, nil
	}
	row := PeriodRow{
		ID: p.nextID, StartDateTime: values.StartDateTime, EndDateTime: values.EndDateTime,
		CreatedAt: values.CreatedAt, FeedKey: values.FeedKey,
		LastFedStartDateTime: values.LastFedStartDateTime, LastFedEndDateTime: values.LastFedEndDateTime,
	}
	p.nextID++
	p.rows[row.ID] = row
	return &row, nil
}

func syncEvent(t *testing.T, start, end, uid, recurrenceID string) domain.CalendarFeedEvent {
	t.Helper()
	startValue, err := domain.ParseLocalDateTime(start)
	if err != nil {
		t.Fatal(err)
	}
	endValue, err := domain.ParseLocalDateTime(end)
	if err != nil {
		t.Fatal(err)
	}
	return domain.CalendarFeedEvent{
		StartDateTime: startValue, EndDateTime: endValue, SeriesUID: uid, RecurrenceID: recurrenceID,
	}
}

func syncFixture(
	t *testing.T,
	profile syncProfileReader,
	events []domain.CalendarFeedEvent,
	periods *syncPeriods,
) (func() (contract.CalendarFeedSyncResult, error), *fakeCalendarFeedGateway) {
	t.Helper()
	clock := fixedClock(t, "2026-01-15T10:00:00Z")
	feed := &fakeCalendarFeedGateway{}
	parse := func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil }
	return SyncCalendarFeed(profile, clock, feed, parse, periods), feed
}

func TestSyncCalendarFeed(t *testing.T) {
	t.Run("quietly does nothing without a profile or feed URL", func(t *testing.T) {
		for _, profile := range []syncProfileReader{{}, {row: &ProfileRow{}}} {
			periods := newSyncPeriods()
			operation, gateway := syncFixture(t, profile, nil, periods)
			got, err := operation()
			if err != nil || got != (contract.CalendarFeedSyncResult{}) || len(gateway.fetches) != 0 {
				t.Errorf("sync = %+v, %v; fetches = %v", got, err, gateway.fetches)
			}
		}
	})

	t.Run("surfaces profile lookup errors", func(t *testing.T) {
		failure := errors.New("profile store failed")
		operation, _ := syncFixture(t, syncProfileReader{err: failure}, nil, newSyncPeriods())
		if _, err := operation(); err != failure {
			t.Errorf("err = %v, want %v", err, failure)
		}
	})

	t.Run("refuses an unsafe URL before fetching", func(t *testing.T) {
		operation, gateway := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL("http://example.test/feed.ics")}}, nil, newSyncPeriods())
		_, err := operation()
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "INVALID_CALENDAR_FEED_URL" || len(gateway.fetches) != 0 {
			t.Errorf("err = %v, fetches = %v", err, gateway.fetches)
		}
	})

	for _, tc := range []struct {
		name     string
		fetchErr error
		parseErr error
	}{
		{name: "fetch failure", fetchErr: domain.NewCalendarFeedFetchError("fetch failed")},
		{name: "parse failure", parseErr: domain.NewCalendarFeedParseError("parse failed")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			periods := newSyncPeriods()
			feed := &fakeCalendarFeedGateway{fetch: func(string) (string, error) { return "document", tc.fetchErr }}
			parse := func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, tc.parseErr }
			if tc.fetchErr == nil {
				feed.fetch = nil
			}
			operation := SyncCalendarFeed(
				syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}},
				fixedClock(t, "2026-01-15T10:00:00Z"), feed, parse, periods,
			)
			_, err := operation()
			want := tc.fetchErr
			if want == nil {
				want = tc.parseErr
			}
			if err != want || len(periods.rows) != 0 {
				t.Errorf("err = %v, want %v; rows = %v", err, want, periods.rows)
			}
		})
	}

	t.Run("imports future events in order and leaves past events untouched", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			syncEvent(t, "2026-01-15T10:59:00", "2026-01-15T13:00:00", "past", ""),
			syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "later", ""),
			syncEvent(t, "2026-01-18T12:00:00", "2026-01-18T14:00:00", "sooner", ""),
		}
		periods := newSyncPeriods()
		operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
		got, err := operation()
		if err != nil || got != (contract.CalendarFeedSyncResult{Imported: 2}) {
			t.Fatalf("sync = %+v, %v", got, err)
		}
		if len(periods.rows) != 2 || periods.rows[1].StartDateTime != "2026-01-18T12:00" || periods.rows[2].StartDateTime != "2026-01-20T12:00" {
			t.Errorf("rows = %+v, want upcoming events soonest first", periods.rows)
		}
	})

	t.Run("caps imports to the same hundred upcoming events as preview", func(t *testing.T) {
		events := make([]domain.CalendarFeedEvent, 101)
		for i := range events {
			date := time.Date(2026, time.February, 1, 12, 0, 0, 0, time.UTC).AddDate(0, 0, i*2)
			start := date.Format("2006-01-02T15:04:05")
			end := date.Add(time.Hour).Format("2006-01-02T15:04:05")
			events[i] = syncEvent(t, start, end, fmt.Sprintf("event-%d", i), "")
		}
		periods := newSyncPeriods()
		operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
		got, err := operation()
		if err != nil || got != (contract.CalendarFeedSyncResult{Imported: MaxPreviewEvents}) || len(periods.rows) != MaxPreviewEvents {
			t.Errorf("sync = %+v, %v; rows = %d", got, err, len(periods.rows))
		}
	})

	t.Run("cuts both ends to minutes, saves the fed range and feed identity", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			syncEvent(t, "2026-01-20T12:34:45", "2026-01-20T14:45:59", "plain", ""),
			syncEvent(t, "2026-01-22T12:34:45", "2026-01-22T14:45:59", "series", "2026-01-22T12:34"),
		}
		periods := newSyncPeriods()
		operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
		got, err := operation()
		if err != nil || got.Imported != 2 {
			t.Fatalf("sync = %+v, %v", got, err)
		}
		for id, want := range map[int]struct {
			start string
			end   string
			key   string
		}{
			1: {start: "2026-01-20T12:34", end: "2026-01-20T14:45", key: "plain|"},
			2: {start: "2026-01-22T12:34", end: "2026-01-22T14:45", key: "series|2026-01-22T12:34"},
		} {
			row := periods.rows[id]
			if row.StartDateTime != want.start || row.EndDateTime != want.end ||
				row.StartDateTime != row.LastFedStartDateTime || row.EndDateTime != row.LastFedEndDateTime || row.FeedKey != want.key {
				t.Errorf("row %d = %+v, want %+v and matching fed range", id, row, want)
			}
		}
		response, err := ToPeriodResponse(periods.rows[1], []HolidayRow{})
		if err != nil || !response.Imported {
			t.Errorf("response = %+v, %v, want Imported true", response, err)
		}
	})

	t.Run("counts overlap and invalid short or empty periods as skipped", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{
			syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "overlap", ""),
			syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T12:59:59", "short", ""),
			syncEvent(t, "2026-01-22T12:00:00", "2026-01-22T12:00:00", "empty", ""),
		}
		periods := newSyncPeriods()
		untouched := PeriodRow{ID: 10, StartDateTime: "2026-01-20T13:00", EndDateTime: "2026-01-20T15:00", CreatedAt: "old", FeedKey: "existing"}
		periods.rows[untouched.ID] = untouched
		operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
		got, err := operation()
		if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 3}) {
			t.Errorf("sync = %+v, %v, want three skips", got, err)
		}
		if periods.rows[10] != untouched || len(periods.rows) != 1 {
			t.Errorf("existing row changed or unexpected import: %+v", periods.rows)
		}
	})

	t.Run("second run does not change an already imported period", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "same", "")}
		periods := newSyncPeriods()
		operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
		first, err := operation()
		if err != nil || first.Imported != 1 {
			t.Fatalf("first sync = %+v, %v", first, err)
		}
		before := periods.rows[1]
		second, err := operation()
		if err != nil || second != (contract.CalendarFeedSyncResult{Skipped: 1}) || periods.rows[1] != before {
			t.Errorf("second sync = %+v, %v; row = %+v", second, err, periods.rows[1])
		}
	})

	t.Run("surfaces overlap and create errors and refuses a missing created row", func(t *testing.T) {
		events := []domain.CalendarFeedEvent{syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "same", "")}
		overlapFailure := errors.New("overlap failed")
		createFailure := errors.New("create failed")
		for _, tc := range []struct {
			name  string
			setup func(*syncPeriods)
			want  error
		}{
			{name: "overlap lookup", setup: func(p *syncPeriods) { p.overlapErr = overlapFailure }, want: overlapFailure},
			{name: "create", setup: func(p *syncPeriods) { p.createErr = createFailure }, want: createFailure},
			{name: "missing row", setup: func(p *syncPeriods) { p.createNil = true }},
		} {
			t.Run(tc.name, func(t *testing.T) {
				periods := newSyncPeriods()
				tc.setup(periods)
				operation, _ := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}, events, periods)
				_, err := operation()
				if err == nil || tc.want != nil && err != tc.want {
					t.Errorf("err = %v, want failure (exact %v)", err, tc.want)
				}
			})
		}
	})
}
