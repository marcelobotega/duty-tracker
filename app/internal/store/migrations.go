package store

import (
	"embed"
	"fmt"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// Migration is one schema step. The applied version is kept in SQLite's own PRAGMA user_version.
type Migration struct {
	Version int
	Name    string
	SQL     string
}

// Migrations are every migration the app knows, in the order they are applied. The SQL files stay
// fixed once shipped, so an existing database upgrades to the same schema.
var Migrations = []Migration{
	{Version: 1, Name: "schema", SQL: readMigration("001-schema.sql")},
	{Version: 2, Name: "seed", SQL: readMigration("002-seed.sql")},
	{Version: 3, Name: "rate-label", SQL: readMigration("003-rate-label.sql")},
	{Version: 4, Name: "setup", SQL: readMigration("004-setup.sql")},
	{Version: 5, Name: "calendar-sync", SQL: readMigration("005-calendar-sync.sql")},
}

func readMigration(name string) string {
	data, err := migrationFiles.ReadFile("migrations/" + name)
	if err != nil {
		panic(fmt.Sprintf("read embedded migration %s: %v", name, err))
	}

	return string(data)
}

// MigrateOptions carries hooks around a migration run.
type MigrateOptions struct {
	// BeforeMigrate is called once, before the first pending migration and outside its
	// transaction. This is where the database file is copied, so a failed upgrade leaves both the
	// old file and a copy of it. Returning an error aborts the upgrade before anything runs.
	BeforeMigrate func(from int, pending []Migration) error
}

// MigrationResult reports which range a migration run covered.
type MigrationResult struct {
	From    int
	To      int
	Applied []Migration
}

// AppliedVersion returns the version the file is at: 0 for a database that has never been migrated.
func AppliedVersion(database Database) (int, error) {
	row, ok, err := database.Get("PRAGMA user_version")
	if err != nil {
		return 0, err
	}
	if !ok {
		return 0, nil
	}

	return row.intValue("user_version")
}

// Migrate applies every migration newer than the file's user_version, all of them in a single
// transaction: an upgrade either lands whole or does not touch the file. user_version is bumped
// inside that same transaction, so a half-applied upgrade cannot claim a version it does not have.
func Migrate(database Database, migrations []Migration, options MigrateOptions) (MigrationResult, error) {
	if err := assertOrdered(migrations); err != nil {
		return MigrationResult{}, err
	}

	from, err := AppliedVersion(database)
	if err != nil {
		return MigrationResult{}, err
	}
	newest := 0
	if len(migrations) > 0 {
		newest = migrations[len(migrations)-1].Version
	}

	if from > newest {
		return MigrationResult{}, fmt.Errorf(
			"database is at version %d, this build only knows %d: it was written by a newer app",
			from, newest,
		)
	}

	pending := make([]Migration, 0)
	for _, migration := range migrations {
		if migration.Version > from {
			pending = append(pending, migration)
		}
	}
	if len(pending) == 0 {
		return MigrationResult{From: from, To: from, Applied: pending}, nil
	}

	if options.BeforeMigrate != nil {
		if err := options.BeforeMigrate(from, pending); err != nil {
			return MigrationResult{}, err
		}
	}

	err = database.Transaction(func() error {
		for _, migration := range pending {
			if err := database.Exec(migration.SQL); err != nil {
				return fmt.Errorf("apply migration %d (%s): %w", migration.Version, migration.Name, err)
			}
			if err := database.Exec(fmt.Sprintf("PRAGMA user_version = %d", migration.Version)); err != nil {
				return fmt.Errorf("record migration %d version: %w", migration.Version, err)
			}
		}

		return nil
	})
	if err != nil {
		return MigrationResult{}, err
	}

	return MigrationResult{From: from, To: newest, Applied: pending}, nil
}

// assertOrdered enforces that migrations are numbered 1, 2, 3, … with no gaps: a gap or a repeated
// version would silently skip a migration or apply one twice, and both are invisible until a
// user's database is missing a column.
func assertOrdered(migrations []Migration) error {
	for index, migration := range migrations {
		if migration.Version != index+1 {
			return fmt.Errorf(
				"migration %d is version %d: migrations must be numbered 1, 2, 3, … with no gaps",
				index+1, migration.Version,
			)
		}
	}

	return nil
}
