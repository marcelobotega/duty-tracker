package store

import "testing"

// A store that has been through the wizard once, and one that has been used since.
func TestSetupRepository(t *testing.T) {
	t.Run("records nothing on a store the migrations just seeded", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		record, err := store.Setup.Read()
		if err != nil {
			t.Fatalf("read setup: %v", err)
		}
		if record.CompletedAt != nil {
			t.Fatalf("completedAt = %q, want nil", *record.CompletedAt)
		}
	})

	t.Run("keeps the minute the first run was completed, across a reopen", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Setup.Complete("2026-01-05T14:00"); err != nil {
			t.Fatalf("complete setup: %v", err)
		}

		temp.close()
		store = temp.open()

		record, err := store.Setup.Read()
		if err != nil {
			t.Fatalf("read setup: %v", err)
		}
		if record.CompletedAt == nil || *record.CompletedAt != "2026-01-05T14:00" {
			t.Fatalf("completedAt = %v, want 2026-01-05T14:00", record.CompletedAt)
		}
	})

	t.Run("rewrites the record when a later run completes it again", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		// The reset path clears the record and the wizard writes it again; a second INSERT would
		// fail on the primary key instead of answering the newest minute.
		if err := store.Setup.Complete("2026-01-05T14:00"); err != nil {
			t.Fatalf("complete first: %v", err)
		}
		if err := store.Setup.Complete("2026-02-01T09:30"); err != nil {
			t.Fatalf("complete second: %v", err)
		}

		record, err := store.Setup.Read()
		if err != nil {
			t.Fatalf("read setup: %v", err)
		}
		if record.CompletedAt == nil || *record.CompletedAt != "2026-02-01T09:30" {
			t.Fatalf("completedAt = %v, want 2026-02-01T09:30", record.CompletedAt)
		}
	})

	t.Run("forgets the record when the store is reset to its first-run state", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Setup.Complete("2026-01-05T14:00"); err != nil {
			t.Fatalf("complete setup: %v", err)
		}
		if _, err := store.Database.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES ('2026-01-05T14:00', '2026-01-12T14:00', '2026-01-01T10:00')`,
		); err != nil {
			t.Fatalf("insert period: %v", err)
		}

		if err := store.State.ResetToSeed(); err != nil {
			t.Fatalf("reset to seed: %v", err)
		}

		// A freshly migrated store has no recorded settings either, so the wizard is due again.
		record, err := store.Setup.Read()
		if err != nil {
			t.Fatalf("read setup after reset: %v", err)
		}
		if record.CompletedAt != nil {
			t.Fatalf("completedAt = %q, want nil", *record.CompletedAt)
		}

		seedOnly, err := store.State.HoldsOnlySeed()
		if err != nil {
			t.Fatalf("holds only seed: %v", err)
		}
		if !seedOnly {
			t.Fatal("reset store is not seed-only")
		}
	})
}
