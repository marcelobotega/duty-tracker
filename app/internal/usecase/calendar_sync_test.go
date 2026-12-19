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
	rows                map[int]PeriodRow
	nextID              int
	createErr           error
	createNil           bool
	findErr             error
	overlapErr          error
	followErr           error
	followFalse         bool
	createCalls         int
	createImportedCalls int
	importDismissed     bool
	findCalls           int
	findErrAfter        int
	overlapCalls        int
	followCalls         int
}

type syncDismissed struct {
	keys  map[string]bool
	err   error
	reads []string
}

type syncRunStore struct {
	run    CalendarSyncRun
	err    error
	writes []CalendarSyncRun
}

func (s *syncRunStore) ReadCalendarSyncRun() (CalendarSyncRun, error) { return s.run, s.err }

func (s *syncRunStore) WriteCalendarSyncRun(run CalendarSyncRun) error {
	s.writes = append(s.writes, run)
	if s.err != nil {
		return s.err
	}
	s.run = run
	return nil
}

func TestCalendarSyncLastRunAnswersStoredSummary(t *testing.T) {
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00", Imported: 2, Updated: 3, Skipped: 4}
	got, err := CalendarSyncLastRun(&syncRunStore{run: want})()
	if err != nil || got != (contract.CalendarFeedLastRun{
		RanAt: want.RanAt, Imported: want.Imported, Updated: want.Updated, Skipped: want.Skipped,
	}) {
		t.Fatalf("last run = %+v, %v; want persisted summary", got, err)
	}
}

func TestCalendarSyncLastRunReturnsReadError(t *testing.T) {
	failure := errors.New("last-run read failed")
	if _, err := CalendarSyncLastRun(&syncRunStore{err: failure})(); err != failure {
		t.Fatalf("last-run read error = %v, want %v", err, failure)
	}
}

func (d *syncDismissed) Dismiss(feedKey, _ string) error {
	d.keys[feedKey] = true
	return nil
}

func (d *syncDismissed) IsDismissed(feedKey string) (bool, error) {
	d.reads = append(d.reads, feedKey)
	if d.err != nil {
		return false, d.err
	}
	return d.keys[feedKey], nil
}

func newSyncDismissed() *syncDismissed {
	return &syncDismissed{keys: make(map[string]bool)}
}

func newSyncPeriods() *syncPeriods {
	return &syncPeriods{rows: make(map[int]PeriodRow), nextID: 1}
}

func (p *syncPeriods) FindByFeedKey(feedKey string) (*PeriodRow, error) {
	p.findCalls++
	if p.findErr != nil && (p.findErrAfter == 0 || p.findCalls > p.findErrAfter) {
		return nil, p.findErr
	}
	if feedKey == "" {
		return nil, nil
	}
	for _, row := range p.rows {
		if row.FeedKey == feedKey {
			copied := row
			return &copied, nil
		}
	}
	return nil, nil
}

func (p *syncPeriods) ExistsOverlapping(start, end string, excludeID *int) (bool, error) {
	p.overlapCalls++
	if p.overlapErr != nil {
		return false, p.overlapErr
	}
	for id, row := range p.rows {
		if excludeID != nil && id == *excludeID {
			continue
		}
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

func (p *syncPeriods) CreateImported(values PeriodColumns) (*PeriodRow, bool, error) {
	p.createImportedCalls++
	if p.importDismissed {
		return nil, false, nil
	}
	created, err := p.Create(values)
	return created, err == nil, err
}

func (p *syncPeriods) FollowFeedRange(id int, start, end string) (bool, error) {
	p.followCalls++
	if p.followErr != nil {
		return false, p.followErr
	}
	if p.followFalse {
		return false, nil
	}
	row, ok := p.rows[id]
	if !ok {
		return false, nil
	}
	row.StartDateTime = start
	row.EndDateTime = end
	row.LastFedStartDateTime = start
	row.LastFedEndDateTime = end
	p.rows[id] = row
	return true, nil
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
	dismissed ...DismissedOccurrences,
) (func() (contract.CalendarFeedSyncResult, error), *fakeCalendarFeedGateway) {
	t.Helper()
	var dismissalPort DismissedOccurrences = newSyncDismissed()
	if len(dismissed) > 0 {
		dismissalPort = dismissed[0]
	}
	clock := fixedClock(t, "2026-01-15T10:00:00Z")
	feed := &fakeCalendarFeedGateway{}
	parse := func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil }
	return SyncCalendarFeed(profile, clock, feed, parse, periods, dismissalPort, &syncRunStore{}), feed
}

func TestSyncCalendarFeedPersistsSuccessfulRunSummary(t *testing.T) {
	events := []domain.CalendarFeedEvent{
		syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "success", ""),
	}
	periods := newSyncPeriods()
	runs := &syncRunStore{}
	profile := configuredSyncProfile()
	clock := fixedClock(t, "2026-01-15T10:00:59Z")
	operation := SyncCalendarFeed(profile, clock, &fakeCalendarFeedGateway{}, func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) {
		return events, nil
	}, periods, newSyncDismissed(), runs)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Imported: 1}) {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00", Imported: 1}
	if len(runs.writes) != 1 || runs.writes[0] != want {
		t.Errorf("writes = %+v, want %+v", runs.writes, want)
	}
}

func TestSyncCalendarFeedPersistsFailedAttemptWithZeroCounts(t *testing.T) {
	failure := domain.NewCalendarFeedFetchError("fetch failed")
	runs := &syncRunStore{}
	feed := &fakeCalendarFeedGateway{fetch: func(string) (string, error) { return "", failure }}
	operation := SyncCalendarFeed(
		configuredSyncProfile(), fixedClock(t, "2026-01-15T10:00:59Z"), feed,
		func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil },
		newSyncPeriods(), newSyncDismissed(), runs,
	)

	if _, err := operation(); err != failure {
		t.Fatalf("sync error = %v, want %v", err, failure)
	}
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00"}
	if len(runs.writes) != 1 || runs.writes[0] != want {
		t.Errorf("writes = %+v, want %+v", runs.writes, want)
	}
}

func TestSyncCalendarFeedPersistsParseFailureWithZeroCounts(t *testing.T) {
	failure := domain.NewCalendarFeedParseError("parse failed")
	runs := &syncRunStore{}
	operation := SyncCalendarFeed(
		configuredSyncProfile(), fixedClock(t, "2026-01-15T10:00:59Z"), &fakeCalendarFeedGateway{},
		func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, failure },
		newSyncPeriods(), newSyncDismissed(), runs,
	)

	if _, err := operation(); err != failure {
		t.Fatalf("sync error = %v, want %v", err, failure)
	}
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00"}
	if len(runs.writes) != 1 || runs.writes[0] != want {
		t.Errorf("writes = %+v, want %+v", runs.writes, want)
	}
}

func TestSyncCalendarFeedPersistsCountsReachedBeforeEventStoreError(t *testing.T) {
	events := []domain.CalendarFeedEvent{
		syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "first", ""),
		syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "second", ""),
	}
	failure := errors.New("event lookup failed")
	periods := newSyncPeriods()
	periods.findErr = failure
	periods.findErrAfter = 1
	runs := &syncRunStore{}
	operation := SyncCalendarFeed(configuredSyncProfile(), fixedClock(t, "2026-01-15T10:00:00Z"),
		&fakeCalendarFeedGateway{}, func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return events, nil },
		periods, newSyncDismissed(), runs)

	if _, err := operation(); err != failure {
		t.Fatalf("sync error = %v, want %v", err, failure)
	}
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00", Imported: 1}
	if len(runs.writes) != 1 || runs.writes[0] != want {
		t.Errorf("writes = %+v, want %+v", runs.writes, want)
	}
}

func TestSyncCalendarFeedDoesNotPersistQuietNoOp(t *testing.T) {
	runs := &syncRunStore{}
	profiles := []syncProfileReader{{}, {row: &ProfileRow{}}}
	for _, profile := range profiles {
		operation := SyncCalendarFeed(profile, fixedClock(t, "2026-01-15T10:00:00Z"), &fakeCalendarFeedGateway{},
			func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil },
			newSyncPeriods(), newSyncDismissed(), runs)
		if got, err := operation(); err != nil || got != (contract.CalendarFeedSyncResult{}) {
			t.Errorf("sync = %+v, %v; want quiet zero report", got, err)
		}
	}
	if len(runs.writes) != 0 {
		t.Errorf("writes = %+v, want none", runs.writes)
	}
}

func TestSyncCalendarFeedSummaryWriteFailureReplacesRunAnswer(t *testing.T) {
	failure := errors.New("summary write failed")
	runs := &syncRunStore{err: failure}
	operation := SyncCalendarFeed(configuredSyncProfile(), fixedClock(t, "2026-01-15T10:00:00Z"),
		&fakeCalendarFeedGateway{fetch: func(string) (string, error) { return "", domain.NewCalendarFeedFetchError("fetch failed") }},
		func(string, domain.Clock) ([]domain.CalendarFeedEvent, error) { return nil, nil },
		newSyncPeriods(), newSyncDismissed(), runs)

	got, err := operation()
	if err != failure || got != (contract.CalendarFeedSyncResult{}) {
		t.Errorf("sync = %+v, %v; want zero result and summary write error", got, err)
	}
}

func configuredSyncProfile() syncProfileReader {
	return syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL(calendarFeedURL)}}
}

func TestSyncCalendarFeedQuietlyDoesNothingWithoutProfileOrURL(t *testing.T) {
	for _, profile := range []syncProfileReader{{}, {row: &ProfileRow{}}} {
		periods := newSyncPeriods()
		operation, gateway := syncFixture(t, profile, nil, periods)
		got, err := operation()
		if err != nil || got != (contract.CalendarFeedSyncResult{}) || len(gateway.fetches) != 0 {
			t.Errorf("sync = %+v, %v; fetches = %v", got, err, gateway.fetches)
		}
	}
}

func TestSyncCalendarFeedSurfacesProfileLookupErrors(t *testing.T) {
	failure := errors.New("profile store failed")
	operation, _ := syncFixture(t, syncProfileReader{err: failure}, nil, newSyncPeriods())
	if _, err := operation(); err != failure {
		t.Errorf("err = %v, want %v", err, failure)
	}
}

func TestSyncCalendarFeedRefusesUnsafeURLBeforeFetching(t *testing.T) {
	operation, gateway := syncFixture(t, syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL("http://example.test/feed.ics")}}, nil, newSyncPeriods())
	_, err := operation()
	var appErr *domain.AppError
	if !errors.As(err, &appErr) || appErr.Code != "INVALID_CALENDAR_FEED_URL" || len(gateway.fetches) != 0 {
		t.Errorf("err = %v, fetches = %v", err, gateway.fetches)
	}
}

func TestSyncCalendarFeedFetchAndParseFailures(t *testing.T) {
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
				fixedClock(t, "2026-01-15T10:00:00Z"), feed, parse, periods, newSyncDismissed(), &syncRunStore{},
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
}

func TestSyncCalendarFeedSkipsDismissedOccurrence(t *testing.T) {
	event := syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "rotation", "2026-01-20T12:00")
	dismissed := newSyncDismissed()
	dismissed.keys[event.FeedKey()] = true
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods, dismissed)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1}) {
		t.Fatalf("sync = %+v, %v; want one skipped occurrence", got, err)
	}
	if len(periods.rows) != 0 || periods.findCalls != 0 || len(dismissed.reads) != 1 || dismissed.reads[0] != event.FeedKey() {
		t.Errorf("period reads=%d rows=%+v dismissal reads=%v; want dismissal before period lookup and no creation", periods.findCalls, periods.rows, dismissed.reads)
	}
}

func TestSyncCalendarFeedAbortsOnDismissalLookupError(t *testing.T) {
	event := syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "rotation", "2026-01-20T12:00")
	failure := errors.New("dismissal lookup failed")
	dismissed := newSyncDismissed()
	dismissed.err = failure
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods, dismissed)

	if _, err := operation(); err != failure || periods.findCalls != 0 {
		t.Errorf("sync err = %v, period lookups = %d; want exact error and no period lookup", err, periods.findCalls)
	}
}

func TestSyncCalendarFeedOtherOccurrencesInDismissedSeriesStillSync(t *testing.T) {
	dismissedEvent := syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "rotation", "2026-01-20T12:00")
	newEvent := syncEvent(t, "2026-01-27T12:00:00", "2026-01-27T14:00:00", "rotation", "2026-01-27T12:00")
	movedEvent := syncEvent(t, "2026-02-03T13:00:00", "2026-02-03T15:00:00", "rotation", "2026-02-03T12:00")
	dismissed := newSyncDismissed()
	dismissed.keys[dismissedEvent.FeedKey()] = true
	periods := newSyncPeriods()
	existing := importedSyncPeriod(8, "2026-02-03T12:00", "2026-02-03T14:00", movedEvent.FeedKey())
	periods.rows[existing.ID] = existing
	operation, _ := syncFixture(
		t, configuredSyncProfile(), []domain.CalendarFeedEvent{dismissedEvent, newEvent, movedEvent}, periods, dismissed,
	)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1, Imported: 1, Updated: 1}) {
		t.Fatalf("sync = %+v, %v; want skipped, imported and updated", got, err)
	}
	if len(periods.rows) != 2 || periods.rows[1].FeedKey != newEvent.FeedKey() ||
		periods.rows[existing.ID].StartDateTime != "2026-02-03T13:00" {
		t.Errorf("rows = %+v; want remaining same-series occurrence imported and moved occurrence updated", periods.rows)
	}
}

func TestSyncCalendarFeedDismissalSurvivesFeedURLChange(t *testing.T) {
	event := syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "rotation", "2026-01-20T12:00")
	dismissed := newSyncDismissed()
	dismissed.keys[event.FeedKey()] = true
	periods := newSyncPeriods()
	profile := syncProfileReader{row: &ProfileRow{CalendarFeedURL: feedURL("https://app.incident.io/changed.ics")}}
	operation, gateway := syncFixture(t, profile, []domain.CalendarFeedEvent{event}, periods, dismissed)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1}) {
		t.Fatalf("sync = %+v, %v; want one skipped occurrence", got, err)
	}
	if len(gateway.fetches) != 1 || gateway.fetches[0] != "https://app.incident.io/changed.ics" || len(periods.rows) != 0 {
		t.Errorf("fetches = %v, rows = %+v; URL change must not restore dismissed occurrence", gateway.fetches, periods.rows)
	}
}

func TestSyncCalendarFeedImportsFutureEventsInOrder(t *testing.T) {
	events := []domain.CalendarFeedEvent{
		syncEvent(t, "2026-01-15T10:59:00", "2026-01-15T13:00:00", "past", ""),
		syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "later", ""),
		syncEvent(t, "2026-01-18T12:00:00", "2026-01-18T14:00:00", "sooner", ""),
	}
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), events, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Imported: 2}) {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	if len(periods.rows) != 2 || periods.rows[1].StartDateTime != "2026-01-18T12:00" || periods.rows[2].StartDateTime != "2026-01-20T12:00" {
		t.Errorf("rows = %+v, want upcoming events soonest first", periods.rows)
	}
}

func TestSyncCalendarFeedCapsToHundredUpcomingEvents(t *testing.T) {
	events := make([]domain.CalendarFeedEvent, 101)
	for i := range events {
		date := time.Date(2026, time.February, 1, 12, 0, 0, 0, time.UTC).AddDate(0, 0, i*2)
		start := date.Format("2006-01-02T15:04:05")
		end := date.Add(time.Hour).Format("2006-01-02T15:04:05")
		events[i] = syncEvent(t, start, end, fmt.Sprintf("event-%d", i), "")
	}
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), events, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Imported: MaxPreviewEvents}) || len(periods.rows) != MaxPreviewEvents {
		t.Errorf("sync = %+v, %v; rows = %d", got, err, len(periods.rows))
	}
}

func TestSyncCalendarFeedDismissedEventsDoNotTakeTheCap(t *testing.T) {
	events := make([]domain.CalendarFeedEvent, MaxPreviewEvents+1)
	for i := range events {
		start := time.Date(2026, time.February, 1, 12, 0, 0, 0, time.UTC).AddDate(0, 0, i*7)
		end := start.Add(time.Hour)
		events[i] = syncEvent(t,
			start.Format("2006-01-02T15:04:05"), end.Format("2006-01-02T15:04:05"), fmt.Sprintf("event-%d", i), "",
		)
	}
	dismissed := newSyncDismissed()
	dismissed.keys[events[0].FeedKey()] = true
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), events, periods, dismissed)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Imported: MaxPreviewEvents, Skipped: 1}) || len(periods.rows) != MaxPreviewEvents {
		t.Errorf("sync = %+v, %v; rows = %d, want all live occurrences up to the cap", got, err, len(periods.rows))
	}
}

func TestSyncCalendarFeedSkipsWhenAtomicImportSeesDismissal(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "rotation", "2026-01-21T12:00")
	periods := newSyncPeriods()
	periods.importDismissed = true
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)

	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1}) || len(periods.rows) != 0 || periods.createImportedCalls != 1 {
		t.Errorf("sync = %+v, %v; rows = %+v, imported calls = %d; want one skip and no inserted period", got, err, periods.rows, periods.createImportedCalls)
	}
}

func TestSyncCalendarFeedCutsMinutesAndSavesFedRangeAndIdentity(t *testing.T) {
	events := []domain.CalendarFeedEvent{
		syncEvent(t, "2026-01-20T12:34:45", "2026-01-20T14:45:59", "plain", ""),
		syncEvent(t, "2026-01-22T12:34:45", "2026-01-22T14:45:59", "series", "2026-01-22T12:34"),
	}
	periods := newSyncPeriods()
	operation, _ := syncFixture(t, configuredSyncProfile(), events, periods)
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
}

func TestSyncCalendarFeedCountsOverlapAndInvalidPeriodsAsSkipped(t *testing.T) {
	events := []domain.CalendarFeedEvent{
		syncEvent(t, "2026-01-20T12:00:00", "2026-01-20T14:00:00", "overlap", ""),
		syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T12:59:59", "short", ""),
		syncEvent(t, "2026-01-22T12:00:00", "2026-01-22T12:00:00", "empty", ""),
	}
	periods := newSyncPeriods()
	untouched := PeriodRow{ID: 10, StartDateTime: "2026-01-20T13:00", EndDateTime: "2026-01-20T15:00", CreatedAt: "old", FeedKey: "existing"}
	periods.rows[untouched.ID] = untouched
	operation, _ := syncFixture(t, configuredSyncProfile(), events, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 3}) {
		t.Errorf("sync = %+v, %v, want three skips", got, err)
	}
	if periods.rows[10] != untouched || len(periods.rows) != 1 {
		t.Errorf("existing row changed or unexpected import: %+v", periods.rows)
	}
}

func TestSyncCalendarFeedSecondRunIsSilentNoOp(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "same", "")
	periods := newSyncPeriods()
	previous := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
	periods.rows[previous.ID] = previous
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
	first, err := operation()
	if err != nil || first != (contract.CalendarFeedSyncResult{Updated: 1}) {
		t.Fatalf("first sync = %+v, %v", first, err)
	}
	before := periods.rows[1]
	second, err := operation()
	if err != nil || second != (contract.CalendarFeedSyncResult{}) || periods.rows[1] != before || periods.followCalls != 1 {
		t.Errorf("second sync = %+v, %v; row = %+v", second, err, periods.rows[1])
	}
}

func importedSyncPeriod(id int, start, end, key string) PeriodRow {
	return PeriodRow{
		ID: id, StartDateTime: start, EndDateTime: end, CreatedAt: "2026-01-01T10:00",
		FeedKey: key, LastFedStartDateTime: start, LastFedEndDateTime: end,
	}
}

func TestSyncCalendarFeedFollowsUntouchedMovedEvent(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:34:45", "2026-01-21T14:45:59", "series", "occurrence")
	periods := newSyncPeriods()
	before := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
	periods.rows[before.ID] = before
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Updated: 1}) {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	row := periods.rows[before.ID]
	if row.StartDateTime != "2026-01-21T12:34" || row.EndDateTime != "2026-01-21T14:45" || row.FeedKey != before.FeedKey {
		t.Errorf("row = %+v, want moved range and original feed key", row)
	}
	response, err := ToPeriodResponse(row, []HolidayRow{})
	if err != nil || !response.Imported {
		t.Errorf("response = %+v, %v, want Imported true", response, err)
	}
}

func TestSyncCalendarFeedLeavesLocallyEditedPeriodAlone(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "series", "occurrence")
	periods := newSyncPeriods()
	edited := importedSyncPeriod(1, "2026-01-20T13:00", "2026-01-20T15:00", event.FeedKey())
	edited.LastFedStartDateTime = "2026-01-20T12:00"
	edited.LastFedEndDateTime = "2026-01-20T14:00"
	periods.rows[edited.ID] = edited
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1}) {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	if periods.rows[edited.ID] != edited {
		t.Errorf("edited row changed: got %+v, want %+v", periods.rows[edited.ID], edited)
	}
	response, err := ToPeriodResponse(periods.rows[edited.ID], []HolidayRow{})
	if err != nil || !response.Imported {
		t.Errorf("response = %+v, %v, want Imported true", response, err)
	}
}

func TestSyncCalendarFeedSkipsOverlappingMovedEventWithoutChangingEitherPeriod(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "series", "occurrence")
	periods := newSyncPeriods()
	imported := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
	other := PeriodRow{ID: 2, StartDateTime: "2026-01-21T13:00", EndDateTime: "2026-01-21T15:00", CreatedAt: "other"}
	periods.rows[imported.ID] = imported
	periods.rows[other.ID] = other
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
	got, err := operation()
	if err != nil || got != (contract.CalendarFeedSyncResult{Skipped: 1}) {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	if periods.rows[imported.ID] != imported || periods.rows[other.ID] != other {
		t.Errorf("overlapping move changed a row: %+v", periods.rows)
	}
}

func TestSyncCalendarFeedUpdatesLastFedRangeToNewMinuteCut(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:34:45", "2026-01-21T14:45:59", "series", "occurrence")
	periods := newSyncPeriods()
	before := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
	periods.rows[before.ID] = before
	operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
	got, err := operation()
	if err != nil || got.Updated != 1 {
		t.Fatalf("sync = %+v, %v", got, err)
	}
	row := periods.rows[before.ID]
	if row.LastFedStartDateTime != "2026-01-21T12:34" || row.LastFedEndDateTime != "2026-01-21T14:45" {
		t.Errorf("last-fed range = (%q, %q), want new minute-cut range", row.LastFedStartDateTime, row.LastFedEndDateTime)
	}
}

func TestSyncCalendarFeedAbortsOnStoreErrors(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "series", "occurrence")
	failure := errors.New("store failed")
	for _, tc := range []struct {
		name  string
		setup func(*syncPeriods)
	}{
		{name: "feed-key lookup", setup: func(p *syncPeriods) { p.findErr = failure }},
		{name: "overlap lookup", setup: func(p *syncPeriods) { p.overlapErr = failure }},
		{name: "follow range", setup: func(p *syncPeriods) { p.followErr = failure }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			periods := newSyncPeriods()
			if tc.name != "feed-key lookup" {
				row := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
				periods.rows[row.ID] = row
			}
			tc.setup(periods)
			operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
			_, err := operation()
			if err != failure {
				t.Errorf("err = %v, want %v", err, failure)
			}
		})
	}

	t.Run("refuses a missing row right after follow", func(t *testing.T) {
		periods := newSyncPeriods()
		row := importedSyncPeriod(1, "2026-01-20T12:00", "2026-01-20T14:00", event.FeedKey())
		periods.rows[row.ID] = row
		periods.followFalse = true
		operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
		_, err := operation()
		if err == nil {
			t.Error("err = nil, want missing-after-move failure")
		}
	})
}

func TestSyncCalendarFeedCreateErrors(t *testing.T) {
	event := syncEvent(t, "2026-01-21T12:00:00", "2026-01-21T14:00:00", "same", "")
	createFailure := errors.New("create failed")
	for _, tc := range []struct {
		name  string
		setup func(*syncPeriods)
		want  error
	}{
		{name: "create", setup: func(p *syncPeriods) { p.createErr = createFailure }, want: createFailure},
		{name: "missing row", setup: func(p *syncPeriods) { p.createNil = true }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			periods := newSyncPeriods()
			tc.setup(periods)
			operation, _ := syncFixture(t, configuredSyncProfile(), []domain.CalendarFeedEvent{event}, periods)
			_, err := operation()
			if err == nil || tc.want != nil && err != tc.want {
				t.Errorf("err = %v, want failure (exact %v)", err, tc.want)
			}
		})
	}
}
