package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// SetupService is the bound service for the setup namespace: setup:status, complete and reset.
type SetupService struct {
	status     func() (contract.SetupStatus, error)
	complete   func() (contract.SetupStatus, error)
	reset      func() (contract.SetupStatus, error)
	settings   usecase.ThemeReader
	applyTheme usecase.ThemeApplier
}

// NewSetupService wires the first-run use cases. Reset re-applies the stored theme preference
// because the seed restores the recorded settings.
func NewSetupService(
	setup usecase.SetupCompleter,
	state usecase.SeedRestore,
	clock domain.Clock,
	settings usecase.ThemeReader,
	applyTheme usecase.ThemeApplier,
) *SetupService {
	return &SetupService{
		status:     usecase.SetupStatus(setup, state),
		complete:   usecase.CompleteSetup(setup, clock, state),
		reset:      usecase.ResetSetup(setup, state),
		settings:   settings,
		applyTheme: applyTheme,
	}
}

// Status answers setup:status.
func (s *SetupService) Status() (contract.SetupStatus, error) {
	return Execute("setup:status", struct{}{}, nil, func(struct{}) (contract.SetupStatus, error) {
		return s.status()
	})
}

// Complete answers setup:complete.
func (s *SetupService) Complete() (contract.SetupStatus, error) {
	return Execute("setup:complete", struct{}{}, nil, func(struct{}) (contract.SetupStatus, error) {
		return s.complete()
	})
}

// Reset answers setup:reset.
func (s *SetupService) Reset() (contract.SetupStatus, error) {
	return Execute("setup:reset", struct{}{}, nil, func(struct{}) (contract.SetupStatus, error) {
		status, err := s.reset()
		if err != nil {
			return contract.SetupStatus{}, err
		}

		theme, err := usecase.GetTheme(s.settings)()
		if err != nil {
			return contract.SetupStatus{}, err
		}
		if s.applyTheme != nil {
			s.applyTheme(domain.ThemePreference(theme.Preference))
		}

		return status, nil
	})
}
