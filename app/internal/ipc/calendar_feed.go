package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// CalendarFeedService is the bound service for the calendarFeed namespace. Its one method is
// calendarFeed:preview.
type CalendarFeedService struct {
	preview func() (contract.CalendarFeedPreview, error)
}

// NewCalendarFeedService wires the preview use case to the profile repository, the injected
// clock, the HTTP gateway and the domain parser.
func NewCalendarFeedService(
	profiles usecase.CalendarFeedProfileReader,
	clock domain.Clock,
	feed usecase.CalendarFeedGateway,
	parse usecase.CalendarFeedParser,
) *CalendarFeedService {
	return &CalendarFeedService{
		preview: usecase.PreviewCalendarFeed(profiles, clock, feed, parse),
	}
}

// Preview answers calendarFeed:preview.
func (s *CalendarFeedService) Preview() (contract.CalendarFeedPreview, error) {
	return Execute("calendarFeed:preview", struct{}{}, nil, func(struct{}) (contract.CalendarFeedPreview, error) {
		return s.preview()
	})
}
