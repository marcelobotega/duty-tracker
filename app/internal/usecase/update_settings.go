package usecase

import "github.com/marcelorodrigo/duty-tracker/app/internal/contract"

// AutoUpdateSettings persists the automatic-updates switch.
type AutoUpdateSettings interface {
	WriteAutoUpdate(enabled bool) error
}

// AutomaticUpdates is the running updater service as the settings write sees it.
type AutomaticUpdates interface {
	SetEnabled(enabled bool)
	// Check asks for a quiet check; turning updates back on asks right away, off asks for nothing.
	Check(interactive bool)
	Status() contract.UpdateStatus
}

// SetUpdateEnabled persists the automatic-updates switch first, then lets the running service
// follow, so a launch that races the write still reads the durable answer. Turning updates back on
// asks for a quiet check right away.
func SetUpdateEnabled(
	settings AutoUpdateSettings,
	updates AutomaticUpdates,
) func(enabled bool) (contract.UpdateStatus, error) {
	return func(enabled bool) (contract.UpdateStatus, error) {
		if err := settings.WriteAutoUpdate(enabled); err != nil {
			return contract.UpdateStatus{}, err
		}
		updates.SetEnabled(enabled)
		if enabled {
			updates.Check(false)
		}

		return updates.Status(), nil
	}
}
