package store

import "github.com/marcelorodrigo/duty-tracker/app/internal/usecase"

// Store is what the rest of the app sees: an open, migrated database and the repository
// foundations that speak for it. Nothing above this package knows which driver is underneath.
type Store struct {
	Database  Database
	Profile   EngineerProfileRepository
	Rates     CompensationRateRepository
	Periods   OnCallPeriodRepository
	Holidays  HolidayRepository
	Incidents IncidentRepository
	State     StateRepository
	Settings  SettingsRepository
	Setup     SetupRepository
	Dismissed usecase.DismissedOccurrences
}

// OpenStoreOptions names the file the platform layer chose inside the data directory.
type OpenStoreOptions struct {
	File string
}

// OpenStore opens the file, brings it to the newest schema, and hands back the store. Every upgrade
// copies the file first, so a store that cannot migrate still has yesterday's database beside it.
func OpenStore(options OpenStoreOptions) (*Store, error) {
	database, err := OpenSQLiteDatabase(options.File)
	if err != nil {
		return nil, err
	}

	_, err = Migrate(database, Migrations, MigrateOptions{
		BeforeMigrate: func(from int, pending []Migration) error {
			_, err := BackUpBeforeMigrating(database, options.File, from)
			return err
		},
	})
	if err != nil {
		_ = database.Close()
		return nil, err
	}

	return &Store{
		Database:  database,
		Profile:   newEngineerProfileRepository(database),
		Rates:     newCompensationRateRepository(database),
		Periods:   newOnCallPeriodRepository(database),
		Holidays:  newHolidayRepository(database),
		Incidents: newIncidentRepository(database),
		State:     newStateRepository(database),
		Settings:  newSettingsRepository(database),
		Setup:     newSetupRepository(database),
		Dismissed: newDismissedOccurrenceRepository(database),
	}, nil
}

// Close closes the underlying database connection.
func (s *Store) Close() error {
	return s.Database.Close()
}
