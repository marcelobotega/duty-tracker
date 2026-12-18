package store

import "testing"

func TestStateRepository(t *testing.T) {
	t.Run("calls a freshly migrated store seed-only, and every row the user writes ends that", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		seedOnly, err := store.State.HoldsOnlySeed()
		if err != nil {
			t.Fatalf("holds only seed: %v", err)
		}
		if !seedOnly {
			t.Fatal("fresh store is not seed-only")
		}

		if _, err := store.Database.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES ('2026-11-30T14:00', '2026-12-07T14:00', '2026-12-01T15:36:57')`,
		); err != nil {
			t.Fatalf("insert period: %v", err)
		}

		seedOnly, err = store.State.HoldsOnlySeed()
		if err != nil {
			t.Fatalf("holds only seed after write: %v", err)
		}
		if seedOnly {
			t.Fatal("store with a period is still seed-only")
		}
	})

	t.Run("treats an edited seed row as data the user wrote", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		// A count or a "has any row" check would call this store empty; the comparison with the
		// migrations does not, which is the point of comparing instead of counting.
		if _, err := store.Database.Run(
			"UPDATE compensation_rate SET label = ?, percentage = ? WHERE id = 4",
			"Weekday 00:00-01:00", "60.0000",
		); err != nil {
			t.Fatalf("edit rate: %v", err)
		}

		seedOnly, err := store.State.HoldsOnlySeed()
		if err != nil {
			t.Fatalf("holds only seed: %v", err)
		}
		if seedOnly {
			t.Fatal("store with an edited rate is still seed-only")
		}
	})

	t.Run("puts back exactly what the migrations left, which is the first-run state", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if _, err := store.Database.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES ('2026-11-30T14:00', '2026-12-07T14:00', '2026-12-01T15:36:57')`,
		); err != nil {
			t.Fatalf("insert period: %v", err)
		}
		if _, err := store.Database.Run(
			"INSERT INTO app_setting (key, value) VALUES ('theme_preference', 'dark')",
		); err != nil {
			t.Fatalf("insert setting: %v", err)
		}

		if err := store.State.ResetToSeed(); err != nil {
			t.Fatalf("reset to seed: %v", err)
		}

		// The reference rows the seed writes, not the state that was there a moment ago.
		seedOnly, err := store.State.HoldsOnlySeed()
		if err != nil {
			t.Fatalf("holds only seed after reset: %v", err)
		}
		if !seedOnly {
			t.Fatal("reset store is not seed-only")
		}

		profile, ok, err := store.Database.Get(
			"SELECT working_days AS workingDays, hourly_rate AS hourlyRate FROM engineer_profile",
		)
		if err != nil || !ok {
			t.Fatalf("read profile = (%v, %v)", ok, err)
		}
		if got := mustString(t, profile, "workingDays"); got != "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY" {
			t.Errorf("workingDays = %q", got)
		}
		if got := mustString(t, profile, "hourlyRate"); got != "1.00" {
			t.Errorf("hourlyRate = %q", got)
		}

		rates, ok, err := store.Database.Get("SELECT COUNT(*) AS total FROM compensation_rate")
		if err != nil || !ok {
			t.Fatalf("count rates = (%v, %v)", ok, err)
		}
		if got := mustInt(t, rates, "total"); got != 75 {
			t.Errorf("rates = %d, want 75", got)
		}

		periods, ok, err := store.Database.Get("SELECT COUNT(*) AS total FROM on_call_period")
		if err != nil || !ok {
			t.Fatalf("count periods = (%v, %v)", ok, err)
		}
		if got := mustInt(t, periods, "total"); got != 0 {
			t.Errorf("periods = %d, want 0", got)
		}

		settings, ok, err := store.Database.Get("SELECT COUNT(*) AS total FROM app_setting")
		if err != nil || !ok {
			t.Fatalf("count settings = (%v, %v)", ok, err)
		}
		if got := mustInt(t, settings, "total"); got != 0 {
			t.Errorf("settings = %d, want 0", got)
		}
	})

	t.Run("empties a table a later migration added, without being told about it", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		// `app_setting` is the first of them (#504). A reset reaches every table, so a migration
		// that adds one does not also have to be remembered here.
		if err := store.Database.Exec("CREATE TABLE later_migration (id INTEGER PRIMARY KEY, value TEXT NOT NULL)"); err != nil {
			t.Fatalf("create later table: %v", err)
		}
		if _, err := store.Database.Run("INSERT INTO later_migration (value) VALUES (?)", "written by the user"); err != nil {
			t.Fatalf("insert later row: %v", err)
		}

		if err := store.State.ResetToSeed(); err != nil {
			t.Fatalf("reset to seed: %v", err)
		}

		rows, err := store.Database.All("SELECT * FROM later_migration")
		if err != nil {
			t.Fatalf("read later table: %v", err)
		}
		if len(rows) != 0 {
			t.Fatalf("later_migration rows = %d, want 0", len(rows))
		}
	})
}
