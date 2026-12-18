package usecase

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// fakeSetupStore is the store as the first-run rule needs it.
type fakeSetupStore struct {
	completedAt *string
	seeded      bool
	reset       bool
}

func newFakeSetupStore() *fakeSetupStore {
	return &fakeSetupStore{seeded: true}
}

func (s *fakeSetupStore) Read() (SetupRecord, error) {
	return SetupRecord{CompletedAt: s.completedAt}, nil
}

func (s *fakeSetupStore) Complete(completedAt string) error {
	s.completedAt = &completedAt

	return nil
}

func (s *fakeSetupStore) HoldsOnlySeed() (bool, error) {
	return s.seeded, nil
}

func (s *fakeSetupStore) ResetToSeed() error {
	s.reset = true
	s.completedAt = nil
	s.seeded = true

	return nil
}

func fixedClock(t *testing.T, instant string) domain.Clock {
	t.Helper()

	clock, err := domain.FixedClockFromString(instant)
	if err != nil {
		t.Fatalf("FixedClockFromString(%q): %v", instant, err)
	}

	return clock
}

func TestFirstRunRule(t *testing.T) {
	t.Run("is due on a store that holds nothing but the migrations' seed", func(t *testing.T) {
		store := newFakeSetupStore()

		status, err := SetupStatus(store, store)()
		if err != nil {
			t.Fatal(err)
		}
		if status != (contract.SetupStatus{Completed: false, CompletedAt: nil}) {
			t.Errorf("status = %+v", status)
		}
	})

	t.Run("is due no longer once a minute is recorded, and says which", func(t *testing.T) {
		store := newFakeSetupStore()
		completedAt := "2026-01-05T14:00"
		store.completedAt = &completedAt

		status, err := SetupStatus(store, store)()
		if err != nil {
			t.Fatal(err)
		}
		if !status.Completed || status.CompletedAt == nil || *status.CompletedAt != completedAt {
			t.Errorf("status = %+v", status)
		}
	})

	t.Run("does not ask an app that already holds history to set itself up again", func(t *testing.T) {
		store := newFakeSetupStore()
		store.seeded = false

		status, err := SetupStatus(store, store)()
		if err != nil {
			t.Fatal(err)
		}
		if !status.Completed || status.CompletedAt != nil {
			t.Errorf("status = %+v", status)
		}
	})

	t.Run("records the business clock's minute, not the machine's", func(t *testing.T) {
		store := newFakeSetupStore()

		// 13:00Z is 14:00 in Amsterdam, the minute every row this app writes is stamped with.
		status, err := CompleteSetup(store, fixedClock(t, "2026-01-05T13:00:00Z"), store)()
		if err != nil {
			t.Fatal(err)
		}
		if store.completedAt == nil || *store.completedAt != "2026-01-05T14:00" {
			t.Errorf("completedAt = %v, want 2026-01-05T14:00", store.completedAt)
		}
		if !status.Completed || status.CompletedAt == nil || *status.CompletedAt != "2026-01-05T14:00" {
			t.Errorf("status = %+v", status)
		}
	})

	t.Run("takes the record back when the store is reset, so the wizard is due again", func(t *testing.T) {
		store := newFakeSetupStore()
		completedAt := "2026-01-05T14:00"
		store.completedAt = &completedAt
		store.seeded = false

		status, err := ResetSetup(store, store)()
		if err != nil {
			t.Fatal(err)
		}
		if status != (contract.SetupStatus{Completed: false, CompletedAt: nil}) {
			t.Errorf("status = %+v", status)
		}
		if !store.reset {
			t.Error("resetToSeed was not called")
		}
	})
}
