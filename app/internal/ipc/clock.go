package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// ClockService is the bound service for the clock namespace. Its one method is clock:now.
type ClockService struct {
	clock domain.Clock
}

// NewClockService binds the app clock; tests inject a fixed clock.
func NewClockService(clock domain.Clock) *ClockService {
	return &ClockService{clock: clock}
}

// Now answers the business wall clock to the minute in Amsterdam, the same text a stored
// timestamp carries (#500).
func (s *ClockService) Now() (contract.ClockNowResponse, error) {
	return Execute("clock:now", struct{}{}, nil, func(struct{}) (contract.ClockNowResponse, error) {
		return contract.ClockNowResponse{Now: domain.FormatLocalDateTime(s.clock.Now())}, nil
	})
}
