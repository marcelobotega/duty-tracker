package usecase

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// SyncCalendarFeed imports the upcoming feed events that can form non-overlapping on-call periods.
func SyncCalendarFeed(
	profiles CalendarFeedProfileReader,
	clock domain.Clock,
	feed CalendarFeedGateway,
	parse CalendarFeedParser,
	periods PeriodCreator,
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

		document, err := feed.Fetch(url)
		if err != nil {
			return contract.CalendarFeedSyncResult{}, err
		}

		events, err := parse(document, clock)
		if err != nil {
			return contract.CalendarFeedSyncResult{}, err
		}

		upcoming := UpcomingCalendarFeedEvents(events, domain.BusinessWallClockWithSeconds(clock.NowInstant()))
		var result contract.CalendarFeedSyncResult
		for _, event := range upcoming {
			start := minuteCut(event.StartDateTime)
			end := minuteCut(event.EndDateTime)
			startText := domain.FormatLocalDateTime(start)
			endText := domain.FormatLocalDateTime(end)
			if err := domain.ValidateOnCallPeriod(start, end); err != nil {
				result.Skipped++
				continue
			}

			overlapping, err := periods.ExistsOverlapping(startText, endText, nil)
			if err != nil {
				return contract.CalendarFeedSyncResult{}, err
			}
			if overlapping {
				result.Skipped++
				continue
			}

			created, err := periods.Create(PeriodColumns{
				StartDateTime:        startText,
				EndDateTime:          endText,
				CreatedAt:            domain.FormatLocalDateTime(clock.Now()),
				FeedKey:              event.FeedKey(),
				LastFedStartDateTime: startText,
				LastFedEndDateTime:   endText,
			})
			if err != nil {
				return contract.CalendarFeedSyncResult{}, err
			}
			if created == nil {
				return contract.CalendarFeedSyncResult{}, fmt.Errorf("created on-call period was not returned")
			}
			result.Imported++
		}

		return result, nil
	}
}

func minuteCut(value domain.LocalDateTime) domain.LocalDateTime {
	value.Time.Second = 0
	value.Time.Fraction = ""

	return value
}
