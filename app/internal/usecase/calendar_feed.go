package usecase

import (
	"sort"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// MaxPreviewEvents is the maximum number of events in each of the two preview lists.
const MaxPreviewEvents = 100

// PastYears is the past window: subtracting twelve months clamps 29 February to the 28th.
const PastYears = 1

// CalendarFeedProfileReader is the one profile field calendar-feed operations read.
type CalendarFeedProfileReader interface {
	Find() (*ProfileRow, error)
}

// CalendarFeedGateway is the network port calendar-feed operations need; tests hand over a fake.
type CalendarFeedGateway interface {
	Fetch(url string) (string, error)
}

// CalendarFeedParser parses the fetched document with the injected clock, so a use-case test can
// return events instead of an ICS document.
type CalendarFeedParser func(ics string, clock domain.Clock) ([]domain.CalendarFeedEvent, error)

// PreviewCalendarFeed answers calendarFeed:preview: the profile's feed URL, fetched, parsed and
// split into the events still to come and the ones of the past year.
//
// The refusal order is deliberate. A store with no profile, or a profile with no URL, is
// CALENDAR_FEED_NOT_CONFIGURED before anything is validated or fetched when the URL is absent;
// then the URL rule runs (the gateway runs it again before its request); then the feed's own
// failures surface with the code the gateway or the parser raised. An event that starts exactly
// now is upcoming, and "now" keeps the seconds from the injected clock.
func PreviewCalendarFeed(
	profiles CalendarFeedProfileReader,
	clock domain.Clock,
	feed CalendarFeedGateway,
	parse CalendarFeedParser,
) func() (contract.CalendarFeedPreview, error) {
	return func() (contract.CalendarFeedPreview, error) {
		profile, err := profiles.Find()
		if err != nil {
			return contract.CalendarFeedPreview{}, err
		}
		if profile == nil || profile.CalendarFeedURL == nil {
			return contract.CalendarFeedPreview{}, domain.NewCalendarFeedNotConfiguredError()
		}

		url := *profile.CalendarFeedURL
		if err := domain.ValidateCalendarFeedURL(url); err != nil {
			return contract.CalendarFeedPreview{}, err
		}

		document, err := feed.Fetch(url)
		if err != nil {
			return contract.CalendarFeedPreview{}, err
		}

		events, err := parse(document, clock)
		if err != nil {
			return contract.CalendarFeedPreview{}, err
		}

		now := domain.BusinessWallClockWithSeconds(clock.NowInstant())
		pastCutoff := domain.AddWallClockYears(now, -PastYears)

		upcoming := UpcomingCalendarFeedEvents(events, now)
		past := make([]domain.CalendarFeedEvent, 0)
		for _, event := range events {
			comparison := domain.CompareLocalDateTimes(event.StartDateTime, now)
			if comparison < 0 && domain.CompareLocalDateTimes(event.StartDateTime, pastCutoff) >= 0 {
				past = append(past, event)
			}
		}

		sort.SliceStable(past, func(i, j int) bool {
			return domain.CompareLocalDateTimes(past[i].StartDateTime, past[j].StartDateTime) > 0
		})

		return contract.CalendarFeedPreview{
			Upcoming: toFeedEventResponses(upcoming),
			Past:     toFeedEventResponses(past),
		}, nil
	}
}

// UpcomingCalendarFeedEvents selects events starting at or after now, soonest first, up to the
// same limit the preview presents.
func UpcomingCalendarFeedEvents(events []domain.CalendarFeedEvent, now domain.LocalDateTime) []domain.CalendarFeedEvent {
	upcoming := upcomingCalendarFeedEvents(events, now)
	if len(upcoming) > MaxPreviewEvents {
		upcoming = upcoming[:MaxPreviewEvents]
	}

	return upcoming
}

func upcomingCalendarFeedEvents(events []domain.CalendarFeedEvent, now domain.LocalDateTime) []domain.CalendarFeedEvent {
	upcoming := make([]domain.CalendarFeedEvent, 0)
	for _, event := range events {
		if domain.CompareLocalDateTimes(event.StartDateTime, now) >= 0 {
			upcoming = append(upcoming, event)
		}
	}

	sort.SliceStable(upcoming, func(i, j int) bool {
		return domain.CompareLocalDateTimes(upcoming[i].StartDateTime, upcoming[j].StartDateTime) < 0
	})

	return upcoming
}

func toFeedEventResponses(events []domain.CalendarFeedEvent) []contract.CalendarFeedEvent {
	if len(events) > MaxPreviewEvents {
		events = events[:MaxPreviewEvents]
	}

	responses := make([]contract.CalendarFeedEvent, len(events))
	for i, event := range events {
		responses[i] = contract.CalendarFeedEvent{
			StartDateTime: domain.FormatAPITimestampOf(event.StartDateTime),
			EndDateTime:   domain.FormatAPITimestampOf(event.EndDateTime),
			Summary:       event.Summary,
		}
	}

	return responses
}
