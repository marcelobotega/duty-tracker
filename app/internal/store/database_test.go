package store

import (
	"strings"
	"testing"
)

func TestDatabaseSeam(t *testing.T) {
	t.Run("opens the connection with WAL and foreign keys on", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		database := store.Database

		// Defaults are `wal`-less and foreign-key-less, so both rows are what the DSN pragmas wrote.
		journal, ok, err := database.Get("PRAGMA journal_mode")
		if err != nil || !ok {
			t.Fatalf("PRAGMA journal_mode = (%v, %v)", ok, err)
		}
		if got := mustString(t, journal, "journal_mode"); got != "wal" {
			t.Errorf("journal_mode = %q, want wal", got)
		}

		foreignKeys, ok, err := database.Get("PRAGMA foreign_keys")
		if err != nil || !ok {
			t.Fatalf("PRAGMA foreign_keys = (%v, %v)", ok, err)
		}
		if got := mustInt(t, foreignKeys, "foreign_keys"); got != 1 {
			t.Errorf("foreign_keys = %d, want 1", got)
		}
	})

	t.Run("takes a period's holidays and incidents with it when the period is deleted", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		result, err := database.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
		)
		if err != nil {
			t.Fatalf("insert period: %v", err)
		}
		if result.LastInsertRowid != 1 || result.Changes != 1 {
			t.Fatalf("insert result = %+v, want changes 1 and rowid 1", result)
		}

		if _, err := database.Run(
			`INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)`,
			result.LastInsertRowid, "Koningsdag", "2026-04-27",
		); err != nil {
			t.Fatalf("insert holiday: %v", err)
		}
		if _, err := database.Run(
			`INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?, ?, ?)`,
			result.LastInsertRowid, "INC-1 Database failover", "2026-04-28T02:00", "2026-04-28T04:00", "2026-04-28T05:00",
		); err != nil {
			t.Fatalf("insert incident: %v", err)
		}

		if _, err := database.Run("DELETE FROM on_call_period WHERE id = ?", result.LastInsertRowid); err != nil {
			t.Fatalf("delete period: %v", err)
		}

		// A cascade that is declared but not enforced leaves both rows behind, pointing at nothing.
		holidays, err := database.All("SELECT id FROM holiday WHERE on_call_period_id = ?", result.LastInsertRowid)
		if err != nil {
			t.Fatalf("read holidays: %v", err)
		}
		incidents, err := database.All("SELECT id FROM incident WHERE on_call_period_id = ?", result.LastInsertRowid)
		if err != nil {
			t.Fatalf("read incidents: %v", err)
		}
		if len(holidays) != 0 || len(incidents) != 0 {
			t.Fatalf("leftover rows: %d holidays, %d incidents", len(holidays), len(incidents))
		}
	})

	t.Run("refuses a holiday for a period that does not exist", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := database.Run(
			`INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)`,
			999, "Tweede Kerstdag", "2026-12-26",
		)
		if err == nil || !strings.Contains(err.Error(), "FOREIGN KEY constraint failed") {
			t.Fatalf("error = %v, want FOREIGN KEY constraint failed", err)
		}
	})

	t.Run("commits every write of a transaction together", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		if err := database.Transaction(func() error {
			if _, err := database.Run(
				`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
				 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
			); err != nil {
				return err
			}
			_, err := database.Run(
				`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
				 VALUES ('2026-05-04T00:00', '2026-05-11T00:00', '2026-04-20T10:00')`,
			)
			return err
		}); err != nil {
			t.Fatalf("transaction: %v", err)
		}

		rows, err := database.All("SELECT id FROM on_call_period")
		if err != nil {
			t.Fatalf("read periods: %v", err)
		}
		if len(rows) != 2 {
			t.Fatalf("periods = %d, want 2", len(rows))
		}
	})

	t.Run("rolls the whole transaction back when the work throws", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		err := database.Transaction(func() error {
			if _, err := database.Run(
				`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
				 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
			); err != nil {
				return err
			}
			return errTheSecondWriteFailed
		})
		if err != errTheSecondWriteFailed {
			t.Fatalf("transaction error = %v, want the work's error", err)
		}

		rows, err := database.All("SELECT id FROM on_call_period")
		if err != nil {
			t.Fatalf("read periods: %v", err)
		}
		if len(rows) != 0 {
			t.Fatalf("periods after rollback = %d, want 0", len(rows))
		}

		// The connection still works afterwards, so the rollback ended the transaction cleanly.
		version, ok, err := database.Get("PRAGMA user_version")
		if err != nil || !ok {
			t.Fatalf("PRAGMA user_version = (%v, %v)", ok, err)
		}
		if got := mustInt(t, version, "user_version"); got != len(Migrations) {
			t.Fatalf("user_version = %d, want %d", got, len(Migrations))
		}
	})

	t.Run("refuses to nest one transaction inside another", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		err := database.Transaction(func() error {
			return database.Transaction(func() error { return nil })
		})
		if err == nil || !strings.Contains(err.Error(), "cannot nest") {
			t.Fatalf("error = %v, want cannot nest", err)
		}
	})

	t.Run("prepares statements that run, get and list rows", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		insert, err := database.Prepare("INSERT INTO on_call_period (start_date_time, end_date_time, created_at) VALUES (?, ?, ?)")
		if err != nil {
			t.Fatalf("prepare insert: %v", err)
		}
		defer func() { _ = insert.Close() }()

		result, err := insert.Run("2026-04-27T00:00", "2026-05-04T00:00", "2026-04-20T10:00")
		if err != nil {
			t.Fatalf("run prepared insert: %v", err)
		}
		if result.Changes != 1 || result.LastInsertRowid != 1 {
			t.Fatalf("insert result = %+v", result)
		}

		selectOne, err := database.Prepare("SELECT id, start_date_time AS startDateTime FROM on_call_period WHERE id = ?")
		if err != nil {
			t.Fatalf("prepare select: %v", err)
		}
		defer func() { _ = selectOne.Close() }()

		row, ok, err := selectOne.Get(1)
		if err != nil || !ok {
			t.Fatalf("get prepared row = (%v, %v)", ok, err)
		}
		if mustInt(t, row, "id") != 1 || mustString(t, row, "startDateTime") != "2026-04-27T00:00" {
			t.Fatalf("row = %v", row.Values())
		}

		_, ok, err = selectOne.Get(999)
		if err != nil || ok {
			t.Fatalf("missing row = (%v, %v), want (false, nil)", ok, err)
		}

		all, err := database.Prepare("SELECT id FROM on_call_period")
		if err != nil {
			t.Fatalf("prepare all: %v", err)
		}
		defer func() { _ = all.Close() }()

		rows, err := all.All()
		if err != nil {
			t.Fatalf("all prepared rows: %v", err)
		}
		if len(rows) != 1 || mustInt(t, rows[0], "id") != 1 {
			t.Fatalf("rows = %v", rows)
		}
	})
}

var errTheSecondWriteFailed = errorString("the second write failed")

type errorString string

func (e errorString) Error() string { return string(e) }
