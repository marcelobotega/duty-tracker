package usecase

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type fakeUpdateSettings struct {
	automatic bool
	written   []bool
}

func (s *fakeUpdateSettings) WriteAutoUpdate(enabled bool) error {
	s.automatic = enabled
	s.written = append(s.written, enabled)

	return nil
}

func TestSetUpdateSettingsPersistsAndAppliesTheSwitch(t *testing.T) {
	settings := &fakeUpdateSettings{automatic: true}
	var applied []bool
	set := SetUpdateSettings(settings, func(enabled bool) {
		applied = append(applied, enabled)
	})

	got, err := set(contract.UpdateSettings{Automatic: false})
	if err != nil {
		t.Fatal(err)
	}
	if got != (contract.UpdateSettings{Automatic: false}) {
		t.Errorf("settings = %+v, want automatic false", got)
	}
	if settings.automatic || len(settings.written) != 1 || settings.written[0] {
		t.Errorf("stored = %+v, want one false write", settings)
	}
	if len(applied) != 1 || applied[0] {
		t.Errorf("applied = %v, want [false]", applied)
	}
}
