package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// UpdatesService is the bound service for the updates namespace: status, check, apply and
// setAutomatic. The shell's controller owns the schedule and state; this is the wire door.
type UpdatesService struct {
	status       func() contract.UpdateStatus
	check        func()
	apply        func()
	setAutomatic func(contract.UpdateSettings) (contract.UpdateSettings, error)
}

// NewUpdatesService wires the updater status/check/apply seams and the persisted switch.
func NewUpdatesService(
	status func() contract.UpdateStatus,
	check, apply func(),
	settings usecase.UpdateSettingsWriter,
	applyPolicy usecase.UpdatePolicy,
) *UpdatesService {
	return &UpdatesService{
		status:       status,
		check:        check,
		apply:        apply,
		setAutomatic: usecase.SetUpdateSettings(settings, applyPolicy),
	}
}

// Status answers updates:status with the current snapshot.
func (s *UpdatesService) Status() (contract.UpdateStatus, error) {
	return Execute("updates:status", struct{}{}, nil, func(struct{}) (contract.UpdateStatus, error) {
		return s.status(), nil
	})
}

// Check answers updates:check by starting a manual check.
func (s *UpdatesService) Check() error {
	_, err := Execute("updates:check", struct{}{}, nil, func(struct{}) (struct{}, error) {
		s.check()

		return struct{}{}, nil
	})

	return err
}

// Apply answers updates:apply by restarting into the staged update.
func (s *UpdatesService) Apply() error {
	_, err := Execute("updates:apply", struct{}{}, nil, func(struct{}) (struct{}, error) {
		s.apply()

		return struct{}{}, nil
	})

	return err
}

// SetAutomatic answers updates:setAutomatic: persists the switch and applies it.
func (s *UpdatesService) SetAutomatic(input contract.UpdateSettings) (contract.UpdateSettings, error) {
	return Execute("updates:setAutomatic", input, nil, func(input contract.UpdateSettings) (contract.UpdateSettings, error) {
		return s.setAutomatic(input)
	})
}
