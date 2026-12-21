package ipc

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type fakeUpdateSettingsStore struct {
	automatic bool
}

func (s *fakeUpdateSettingsStore) WriteAutoUpdate(enabled bool) error {
	s.automatic = enabled

	return nil
}

func TestUpdatesOperations(t *testing.T) {
	status := contract.UpdateStatus{
		CurrentVersion: "1.0.0",
		State:          contract.UpdateStateIdle,
		Automatic:      true,
	}
	checked, applied := 0, 0
	settings := &fakeUpdateSettingsStore{automatic: true}
	policies := []bool{}
	service := NewUpdatesService(
		func() contract.UpdateStatus { return status },
		func() { checked++ },
		func() { applied++ },
		settings,
		func(enabled bool) { policies = append(policies, enabled) },
	)

	got, err := service.Status()
	if err != nil {
		t.Fatal(err)
	}
	if got != status {
		t.Errorf("status = %+v, want %+v", got, status)
	}

	if err := service.Check(); err != nil {
		t.Fatal(err)
	}
	if err := service.Apply(); err != nil {
		t.Fatal(err)
	}
	if checked != 1 || applied != 1 {
		t.Errorf("checked = %d applied = %d, want 1 and 1", checked, applied)
	}

	settingsOut, err := service.SetAutomatic(contract.UpdateSettings{Automatic: false})
	if err != nil {
		t.Fatal(err)
	}
	if settingsOut.Automatic || settings.automatic {
		t.Errorf("settings = %+v stored = %v, want false", settingsOut, settings.automatic)
	}
	if len(policies) != 1 || policies[0] {
		t.Errorf("policies = %v, want [false]", policies)
	}
}
