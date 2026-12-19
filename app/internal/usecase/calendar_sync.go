package usecase

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// SyncPeriods is the period store calendar sync needs: create a new import, find one by feed key,
// and follow a moved event on an untouched one.
type SyncPeriods interface {
	PeriodCreator
	FindByFeedKey(feedKey string) (*PeriodRow, error)
	FollowFeedRange(id int, start, end string) (bool, error)
	// CreateImported inserts an imported period unless its feed key has been dismissed since the run
	// started, which is why the dismissal check lives in the same transaction as the insert.
	CreateImported(values PeriodColumns) (created *PeriodRow, inserted bool, err error)
}

// CalendarSyncRun is the last sync attempt's wall-clock minute and counts; RanAt is empty before
// the first attempt.
type CalendarSyncRun struct {
	RanAt    string
	Imported int
	Updated  int
	Skipped  int
}

// CalendarSyncRunStore persists that summary in app_setting so it survives a restart.
type CalendarSyncRunStore interface {
	ReadCalendarSyncRun() (CalendarSyncRun, error)
	WriteCalendarSyncRun(run CalendarSyncRun) error
}

// SyncCalendarFeed imports the upcoming feed events that can form non-overlapping on-call periods.
func SyncCalendarFeed(
	profiles CalendarFeedProfileReader,
	clock domain.Clock,
	feed CalendarFeedGateway,
	parse CalendarFeedParser,
	periods SyncPeriods,
	dismissed DismissedOccurrences,
	runs CalendarSyncRunStore,
) func() (contract.CalendarFeedSyncResult, error) {
	return func() (contract.CalendarFeedSyncResult, error) {
		profile, err := profiles.Find()
		if err != nil {
			return contract.CalendarFeedSyncResult{}, err
		}
		if profile == nil || profile.CalendarFeedURL == nil {
			return contract.CalendarFeedSyncResult{}, nil
		}

		url := *profile.CalendarFeedURL
		if err := domain.ValidateCalendarFeedURL(url); err != nil {
			return contract.CalendarFeedSyncResult{}, err
		}

		ranAt := domain.FormatLocalDateTime(clock.Now())
		result, runErr := runCalendarFeedSync(url, clock, feed, parse, periods, dismissed)
		run := CalendarSyncRun{
			RanAt: ranAt, Imported: result.Imported,
			Updated: result.Updated, Skipped: result.Skipped,
		}
		if err := runs.WriteCalendarSyncRun(run); err != nil {
			return contract.CalendarFeedSyncResult{}, err
		}
		if runErr != nil {
			return contract.CalendarFeedSyncResult{}, runErr
		}

		return result, nil
	}
}

func runCalendarFeedSync(
	url string,
	clock domain.Clock,
	feed CalendarFeedGateway,
	parse CalendarFeedParser,
	periods SyncPeriods,
	dismissed DismissedOccurrences,
) (contract.CalendarFeedSyncResult, error) {
	document, err := feed.Fetch(url)
	if err != nil {
		return contract.CalendarFeedSyncResult{}, err
	}
	events, err := parse(document, clock)
	if err != nil {
		return contract.CalendarFeedSyncResult{}, err
	}

	upcoming := upcomingCalendarFeedEvents(events, domain.BusinessWallClockWithSeconds(clock.NowInstant()))
	upcoming, dismissedCount, err := excludeDismissedCalendarFeedEvents(upcoming, dismissed)
	if err != nil {
		return contract.CalendarFeedSyncResult{}, err
	}
	if len(upcoming) > MaxPreviewEvents {
		upcoming = upcoming[:MaxPreviewEvents]
	}
	return syncCalendarFeedEvents(periods, upcoming, dismissedCount, clock)
}

func syncCalendarFeedEvents(
	periods SyncPeriods,
	events []domain.CalendarFeedEvent,
	dismissedCount int,
	clock domain.Clock,
) (contract.CalendarFeedSyncResult, error) {
	result := contract.CalendarFeedSyncResult{Skipped: dismissedCount}
	for _, event := range events {
		outcome, err := syncFeedEvent(periods, event, clock)
		if err != nil {
			return result, err
		}
		switch outcome {
		case syncSkipped:
			result.Skipped++
		case syncImported:
			result.Imported++
		case syncUpdated:
			result.Updated++
		}
	}

	return result, nil
}

// CalendarSyncLastRun answers calendarFeed:lastRun from the persisted summary.
func CalendarSyncLastRun(runs CalendarSyncRunStore) func() (contract.CalendarFeedLastRun, error) {
	return func() (contract.CalendarFeedLastRun, error) {
		run, err := runs.ReadCalendarSyncRun()
		if err != nil {
			return contract.CalendarFeedLastRun{}, err
		}

		return contract.CalendarFeedLastRun{
			RanAt: run.RanAt, Imported: run.Imported, Updated: run.Updated, Skipped: run.Skipped,
		}, nil
	}
}

func excludeDismissedCalendarFeedEvents(
	events []domain.CalendarFeedEvent,
	dismissed DismissedOccurrences,
) ([]domain.CalendarFeedEvent, int, error) {
	remaining := make([]domain.CalendarFeedEvent, 0, len(events))
	dismissedCount := 0
	for _, event := range events {
		isDismissed, err := dismissed.IsDismissed(event.FeedKey())
		if err != nil {
			return nil, 0, err
		}
		if isDismissed {
			dismissedCount++
			continue
		}
		remaining = append(remaining, event)
	}

	return remaining, dismissedCount, nil
}

type syncOutcome uint8

const (
	syncUnchanged syncOutcome = iota
	syncSkipped
	syncImported
	syncUpdated
)

func syncFeedEvent(periods SyncPeriods, event domain.CalendarFeedEvent, clock domain.Clock) (syncOutcome, error) {
	start := minuteCut(event.StartDateTime)
	end := minuteCut(event.EndDateTime)
	startText := domain.FormatLocalDateTime(start)
	endText := domain.FormatLocalDateTime(end)
	if err := domain.ValidateOnCallPeriod(start, end); err != nil {
		return syncSkipped, nil
	}
	existing, err := periods.FindByFeedKey(event.FeedKey())
	if err != nil {
		return syncUnchanged, err
	}
	if existing == nil {
		return createFeedPeriod(periods, event, startText, endText, domain.FormatLocalDateTime(clock.Now()))
	}
	if existing.StartDateTime == startText && existing.EndDateTime == endText {
		return syncUnchanged, nil
	}
	if existing.StartDateTime != existing.LastFedStartDateTime || existing.EndDateTime != existing.LastFedEndDateTime {
		return syncSkipped, nil
	}

	return followFeedPeriod(periods, existing, startText, endText)
}

func createFeedPeriod(
	periods SyncPeriods,
	event domain.CalendarFeedEvent,
	start, end, createdAt string,
) (syncOutcome, error) {
	overlapping, err := periods.ExistsOverlapping(start, end, nil)
	if err != nil {
		return syncUnchanged, err
	}
	if overlapping {
		return syncSkipped, nil
	}

	created, inserted, err := periods.CreateImported(PeriodColumns{
		StartDateTime:        start,
		EndDateTime:          end,
		CreatedAt:            createdAt,
		FeedKey:              event.FeedKey(),
		LastFedStartDateTime: start,
		LastFedEndDateTime:   end,
	})
	if err != nil {
		return syncUnchanged, err
	}
	if !inserted {
		return syncSkipped, nil
	}
	if created == nil {
		return syncUnchanged, fmt.Errorf("created on-call period was not returned")
	}

	return syncImported, nil
}

func followFeedPeriod(periods SyncPeriods, existing *PeriodRow, start, end string) (syncOutcome, error) {
	overlapping, err := periods.ExistsOverlapping(start, end, &existing.ID)
	if err != nil {
		return syncUnchanged, err
	}
	if overlapping {
		return syncSkipped, nil
	}

	followed, err := periods.FollowFeedRange(existing.ID, start, end)
	if err != nil {
		return syncUnchanged, err
	}
	if !followed {
		return syncUnchanged, fmt.Errorf("on-call period %d is missing right after it was moved", existing.ID)
	}

	return syncUpdated, nil
}

func minuteCut(value domain.LocalDateTime) domain.LocalDateTime {
	value.Time.Second = 0
	value.Time.Fraction = ""

	return value
}
