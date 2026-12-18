package usecase

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type fakeAutoUpdateSettings struct {
	enabled bool
}

func (s *fakeAutoUpdateSettings) WriteAutoUpdate(enabled bool) error {
	s.enabled = enabled

	return nil
}

type fakeAutomaticUpdates struct {
	enabled  bool
	setCalls []bool
	checks   []bool
	status   contract.UpdateStatus
}

func (u *fakeAutomaticUpdates) SetEnabled(enabled bool) {
	u.enabled = enabled
	u.setCalls = append(u.setCalls, enabled)
}

func (u *fakeAutomaticUpdates) Check(interactive bool) {
	u.checks = append(u.checks, interactive)
}

func (u *fakeAutomaticUpdates) Status() contract.UpdateStatus {
	u.status.Enabled = u.enabled

	return u.status
}

func TestSetUpdateEnabled(t *testing.T) {
	t.Run("persists first and follows with the service, checking quietly only when turned back on", func(t *testing.T) {
		settings := &fakeAutoUpdateSettings{enabled: true}
		updates := &fakeAutomaticUpdates{enabled: true, status: contract.UpdateStatus{Version: "1.3.0"}}
		set := SetUpdateEnabled(settings, updates)

		status, err := set(false)
		if err != nil {
			t.Fatal(err)
		}
		if settings.enabled {
			t.Error("settings did not persist false")
		}
		if len(updates.setCalls) != 1 || updates.setCalls[0] {
			t.Errorf("setEnabled calls = %v, want [false]", updates.setCalls)
		}
		if len(updates.checks) != 0 {
			t.Errorf("checks = %v, want none when turning off", updates.checks)
		}
		if status.Enabled {
			t.Errorf("status.Enabled = true, want false")
		}

		if _, err := set(true); err != nil {
			t.Fatal(err)
		}
		if !settings.enabled {
			t.Error("settings did not persist true")
		}
		if len(updates.checks) != 1 || updates.checks[0] {
			t.Errorf("checks = %v, want one quiet check", updates.checks)
		}
	})
}
