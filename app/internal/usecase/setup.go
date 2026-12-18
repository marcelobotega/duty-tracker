package usecase

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// SetupRecord is what the store recorded about the first run.
type SetupRecord struct {
	CompletedAt *string
}

// SetupReader reads the first-run bookkeeping.
type SetupReader interface {
	Read() (SetupRecord, error)
}

// SetupCompleter records the minute the wizard was dealt with.
type SetupCompleter interface {
	SetupReader
	Complete(completedAt string) error
}

// SeedState reports whether the store holds only the migrations' seed.
type SeedState interface {
	HoldsOnlySeed() (bool, error)
}

// SeedRestore resets the store to the migrations' seed.
type SeedRestore interface {
	SeedState
	ResetToSeed() error
}

// ToStatus combines the recorded minute and the store's contents: both mean "setup is behind us".
func ToStatus(completedAt *string, holdsOnlySeed bool) contract.SetupStatus {
	return contract.SetupStatus{
		CompletedAt: completedAt,
		Completed:   completedAt != nil || !holdsOnlySeed,
	}
}

// CurrentStatus is the status the store answers right now.
func CurrentStatus(setup SetupReader, state SeedState) (contract.SetupStatus, error) {
	record, err := setup.Read()
	if err != nil {
		return contract.SetupStatus{}, err
	}
	seedOnly, err := state.HoldsOnlySeed()
	if err != nil {
		return contract.SetupStatus{}, err
	}

	return ToStatus(record.CompletedAt, seedOnly), nil
}

// SetupStatus answers whether the window should show the first-run wizard.
func SetupStatus(setup SetupReader, state SeedState) func() (contract.SetupStatus, error) {
	return func() (contract.SetupStatus, error) {
		return CurrentStatus(setup, state)
	}
}

// CompleteSetup records the wizard's last step with the business clock's minute and answers the
// new status. A skip records it too, so this takes no input.
func CompleteSetup(setup SetupCompleter, clock domain.Clock, state SeedState) func() (contract.SetupStatus, error) {
	return func() (contract.SetupStatus, error) {
		if err := setup.Complete(domain.FormatLocalDateTime(clock.Now())); err != nil {
			return contract.SetupStatus{}, err
		}

		return CurrentStatus(setup, state)
	}
}

// ResetSetup puts the store back to the first-run state and answers the status that leaves.
func ResetSetup(setup SetupReader, state SeedRestore) func() (contract.SetupStatus, error) {
	return func() (contract.SetupStatus, error) {
		if err := state.ResetToSeed(); err != nil {
			return contract.SetupStatus{}, err
		}

		return CurrentStatus(setup, state)
	}
}
