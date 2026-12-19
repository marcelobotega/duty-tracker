package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// CalendarFeedService is the bound service for the calendarFeed namespace.
type CalendarFeedService struct {
	preview func() (contract.CalendarFeedPreview, error)
	sync    func() (contract.CalendarFeedSyncResult, error)
	lastRun func() (contract.CalendarFeedLastRun, error)
}

// NewCalendarFeedService wires the preview and sync use cases to their ports.
func NewCalendarFeedService(
	profiles usecase.CalendarFeedProfileReader,
	clock domain.Clock,
	feed usecase.CalendarFeedGateway,
	parse usecase.CalendarFeedParser,
	periods usecase.SyncPeriods,
	dismissed usecase.DismissedOccurrences,
	runs usecase.CalendarSyncRunStore,
) *CalendarFeedService {
	return &CalendarFeedService{
		preview: usecase.PreviewCalendarFeed(profiles, clock, feed, parse),
		sync:    usecase.SyncCalendarFeed(profiles, clock, feed, parse, periods, dismissed, runs),
		lastRun: usecase.CalendarSyncLastRun(runs),
	}
}

// Sync answers calendarFeed:sync.
func (s *CalendarFeedService) Sync() (contract.CalendarFeedSyncResult, error) {
	return Execute("calendarFeed:sync", struct{}{}, nil, func(struct{}) (contract.CalendarFeedSyncResult, error) {
		return s.sync()
	})
}

// Preview answers calendarFeed:preview.
func (s *CalendarFeedService) Preview() (contract.CalendarFeedPreview, error) {
	return Execute("calendarFeed:preview", struct{}{}, nil, func(struct{}) (contract.CalendarFeedPreview, error) {
		return s.preview()
	})
}

// LastRun answers calendarFeed:lastRun.
func (s *CalendarFeedService) LastRun() (contract.CalendarFeedLastRun, error) {
	return Execute("calendarFeed:lastRun", struct{}{}, nil, func(struct{}) (contract.CalendarFeedLastRun, error) {
		return s.lastRun()
	})
}
