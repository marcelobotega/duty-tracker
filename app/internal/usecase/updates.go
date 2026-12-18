package usecase

import "github.com/marcelorodrigo/duty-tracker/app/internal/contract"

// UpdateSettingsWriter stores the automatic-updates switch.
type UpdateSettingsWriter interface {
	WriteAutoUpdate(enabled bool) error
}

// UpdatePolicy applies the automatic-updates switch to the update scheduler.
type UpdatePolicy func(enabled bool)

// SetUpdateSettings persists the automatic-updates switch and applies it in the same turn.
func SetUpdateSettings(settings UpdateSettingsWriter, apply UpdatePolicy) func(contract.UpdateSettings) (contract.UpdateSettings, error) {
	return func(input contract.UpdateSettings) (contract.UpdateSettings, error) {
		if err := settings.WriteAutoUpdate(input.Automatic); err != nil {
			return contract.UpdateSettings{}, err
		}
		if apply != nil {
			apply(input.Automatic)
		}

		return contract.UpdateSettings{Automatic: input.Automatic}, nil
	}
}
