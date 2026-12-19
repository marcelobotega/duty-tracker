package store

import (
	"errors"
	"os"
	"strings"
	"testing"
)

var storeTables = []string{"engineer_profile", "compensation_rate", "on_call_period", "holiday", "incident", "dismissed_occurrence"}

func TestMigrations(t *testing.T) {
	t.Run("creates the store tables and records the version it reached", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		rows, err := database.All(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
		if err != nil {
			t.Fatalf("read tables: %v", err)
		}
		found := make(map[string]bool, len(rows))
		for _, row := range rows {
			found[mustString(t, row, "name")] = true
		}
		for _, table := range append(append([]string{}, storeTables...), "app_setting") {
			if !found[table] {
				t.Errorf("missing table %s", table)
			}
		}

		version, ok, err := database.Get("PRAGMA user_version")
		if err != nil || !ok {
			t.Fatalf("PRAGMA user_version = (%v, %v)", ok, err)
		}
		if got := mustInt(t, version, "user_version"); got != len(Migrations) {
			t.Errorf("user_version = %d, want %d", got, len(Migrations))
		}
	})

	t.Run("adds calendar sync columns without changing existing period data", func(t *testing.T) {
		temp := newTempStore(t)
		database, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open raw database: %v", err)
		}
		defer func() { _ = database.Close() }()
		if _, err := Migrate(database, Migrations[:4], MigrateOptions{}); err != nil {
			t.Fatalf("migrate through version 4: %v", err)
		}
		inserted, err := database.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?)`,
			"2026-04-27T00:00", "2026-05-04T00:00", "2026-04-20T10:00",
		)
		if err != nil {
			t.Fatalf("insert period: %v", err)
		}
		if _, err := database.Run(
			"INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)",
			inserted.LastInsertRowid, "Koningsdag", "2026-04-27",
		); err != nil {
			t.Fatalf("insert holiday: %v", err)
		}
		if _, err := database.Run(
			`INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?, ?, ?)`,
			inserted.LastInsertRowid, "INC-1 failover", "2026-04-28T02:00", "2026-04-28T04:00", "2026-04-28T05:00",
		); err != nil {
			t.Fatalf("insert incident: %v", err)
		}

		if _, err := Migrate(database, Migrations, MigrateOptions{}); err != nil {
			t.Fatalf("migrate to latest: %v", err)
		}

		period, ok, err := database.Get(
			`SELECT start_date_time AS startDateTime, end_date_time AS endDateTime, created_at AS createdAt,
			        feed_key AS feedKey, last_fed_start_date_time AS lastFedStartDateTime,
			        last_fed_end_date_time AS lastFedEndDateTime
			   FROM on_call_period WHERE id = ?`, inserted.LastInsertRowid,
		)
		if err != nil || !ok {
			t.Fatalf("read migrated period = (%v, %v)", ok, err)
		}
		for column, want := range map[string]string{
			"startDateTime":        "2026-04-27T00:00",
			"endDateTime":          "2026-05-04T00:00",
			"createdAt":            "2026-04-20T10:00",
			"feedKey":              "",
			"lastFedStartDateTime": "",
			"lastFedEndDateTime":   "",
		} {
			if got := mustString(t, period, column); got != want {
				t.Errorf("period %s = %q, want %q", column, got, want)
			}
		}
		holiday, ok, err := database.Get(
			"SELECT name, date FROM holiday WHERE on_call_period_id = ?", inserted.LastInsertRowid,
		)
		if err != nil || !ok || mustString(t, holiday, "name") != "Koningsdag" || mustString(t, holiday, "date") != "2026-04-27" {
			t.Errorf("holiday after migration = (%v, %v), want original holiday", holiday, err)
		}
		incident, ok, err := database.Get(
			`SELECT name, start_date_time AS startDateTime, end_date_time AS endDateTime, created_at AS createdAt
			   FROM incident WHERE on_call_period_id = ?`, inserted.LastInsertRowid,
		)
		if err != nil || !ok || mustString(t, incident, "name") != "INC-1 failover" ||
			mustString(t, incident, "startDateTime") != "2026-04-28T02:00" ||
			mustString(t, incident, "endDateTime") != "2026-04-28T04:00" ||
			mustString(t, incident, "createdAt") != "2026-04-28T05:00" {
			t.Errorf("incident after migration = (%v, %v), want original incident", incident, err)
		}
	})

	t.Run("does not migrate an already migrated file a second time", func(t *testing.T) {
		temp := newTempStore(t)
		temp.open()
		temp.close()

		store := temp.open()
		database := store.Database

		rows, err := database.All("SELECT id FROM engineer_profile")
		if err != nil {
			t.Fatalf("read profiles: %v", err)
		}
		if len(rows) != 1 {
			t.Fatalf("profiles = %d, want 1", len(rows))
		}

		profile, ok, err := database.Get("SELECT working_days AS workingDays FROM engineer_profile")
		if err != nil || !ok {
			t.Fatalf("read profile = (%v, %v)", ok, err)
		}
		if got := mustString(t, profile, "workingDays"); got != "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY" {
			t.Errorf("workingDays = %q", got)
		}

		rates, err := database.All("SELECT id FROM compensation_rate")
		if err != nil {
			t.Fatalf("read rates: %v", err)
		}
		if len(rates) != 75 {
			t.Errorf("rates = %d, want 75", len(rates))
		}
	})

	t.Run("stores every column as TEXT or INTEGER, never as REAL", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		var declared []string
		for _, table := range storeTables {
			columns, err := database.All("PRAGMA table_info(" + table + ")")
			if err != nil {
				t.Fatalf("PRAGMA table_info(%s): %v", table, err)
			}
			for _, column := range columns {
				declared = append(declared, table+"."+mustString(t, column, "type"))
			}
		}

		if len(declared) == 0 {
			t.Fatal("no columns declared")
		}
		for _, column := range declared {
			if !strings.HasSuffix(column, ".TEXT") && !strings.HasSuffix(column, ".INTEGER") {
				t.Errorf("column %s is not TEXT or INTEGER", column)
			}
		}
	})

	t.Run("keeps the money and percentage strings at their stored scale", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		rate, ok, err := database.Get(
			`SELECT percentage FROM compensation_rate WHERE rate_category = 'ONCALL_SUNDAY_HOLIDAY'`,
		)
		if err != nil || !ok {
			t.Fatalf("read rate = (%v, %v)", ok, err)
		}
		profile, ok, err := database.Get("SELECT hourly_rate AS hourlyRate FROM engineer_profile")
		if err != nil || !ok {
			t.Fatalf("read profile = (%v, %v)", ok, err)
		}

		if got := mustString(t, rate, "percentage"); got != "0.0000" {
			t.Errorf("percentage = %q, want 0.0000", got)
		}
		if got := mustString(t, profile, "hourlyRate"); got != "1.00" {
			t.Errorf("hourlyRate = %q, want 1.00", got)
		}
	})

	t.Run("rejects a rate category the app enum does not have", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := database.Run(
			`INSERT INTO compensation_rate (rate_category, label, percentage) VALUES ('OVERTIME_BONUS', 'x', '0.0000')`,
		)
		if err == nil || !strings.Contains(err.Error(), "CHECK constraint failed") {
			t.Fatalf("error = %v, want CHECK constraint failed", err)
		}
	})

	t.Run("rejects an overtime day type the app enum does not have", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := database.Run(
			`INSERT INTO compensation_rate (rate_category, overtime_day_type, label, time_from, time_to, percentage)
			 VALUES ('OVERTIME_ALLOWANCE', 'BOXING_DAY', 'x', '00:00:00', '01:00:00', '0.0000')`,
		)
		if err == nil || !strings.Contains(err.Error(), "CHECK constraint failed") {
			t.Fatalf("error = %v, want CHECK constraint failed", err)
		}
	})

	t.Run("rejects a duplicate rate whose nullable columns are both NULL", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := database.Run(
			`INSERT INTO compensation_rate (rate_category, label, percentage) VALUES ('OVERTIME_BASE', 'Another base rate', '100.0000')`,
		)
		if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
			t.Fatalf("error = %v, want UNIQUE constraint failed", err)
		}
	})

	t.Run("rejects a duplicate hourly slot on the same day type", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := database.Run(
			`INSERT INTO compensation_rate (rate_category, overtime_day_type, label, time_from, time_to, percentage)
			 VALUES ('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 18:00-19:00 again', '18:00:00', '19:00:00', '35.0000')`,
		)
		if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
			t.Fatalf("error = %v, want UNIQUE constraint failed", err)
		}
	})

	t.Run("seeds the profile the app shipped", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		row, ok, err := database.Get(`SELECT working_days AS workingDays,
		       work_start_time AS workStartTime,
		       work_end_time AS workEndTime,
		       hourly_rate AS hourlyRate,
		       standby_weekday_saturday_pct AS standbyWeekdaySaturdayPct,
		       standby_sunday_holiday_pct AS standbySundayHolidayPct,
		       calendar_feed_url AS calendarFeedUrl
		  FROM engineer_profile`)
		if err != nil || !ok {
			t.Fatalf("read profile = (%v, %v)", ok, err)
		}

		expected := map[string]string{
			"workingDays":               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
			"workStartTime":             "09:00:00",
			"workEndTime":               "17:00:00",
			"hourlyRate":                "1.00",
			"standbyWeekdaySaturdayPct": "0.06700",
			"standbySundayHolidayPct":   "0.08400",
		}
		for column, want := range expected {
			if got := mustString(t, row, column); got != want {
				t.Errorf("%s = %q, want %q", column, got, want)
			}
		}
		if got := mustStringOrNull(t, row, "calendarFeedUrl"); got != nil {
			t.Errorf("calendarFeedUrl = %v, want nil", *got)
		}
	})

	t.Run("seeds three base rates and the 72 WCA allowance rows", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		total, ok, err := database.Get("SELECT COUNT(*) AS total FROM compensation_rate")
		if err != nil || !ok {
			t.Fatalf("count rates = (%v, %v)", ok, err)
		}
		if got := mustInt(t, total, "total"); got != 75 {
			t.Errorf("rates = %d, want 75", got)
		}

		for _, dayType := range []string{"WEEKDAY", "SATURDAY", "SUNDAY_HOLIDAY"} {
			row, ok, err := database.Get(
				`SELECT COUNT(*) AS total FROM compensation_rate
				  WHERE rate_category = 'OVERTIME_ALLOWANCE' AND overtime_day_type = ?`,
				dayType,
			)
			if err != nil || !ok {
				t.Fatalf("count %s allowance = (%v, %v)", dayType, ok, err)
			}
			if got := mustInt(t, row, "total"); got != 24 {
				t.Errorf("%s allowance rows = %d, want 24", dayType, got)
			}
		}

		base, ok, err := database.Get(
			`SELECT percentage, time_from AS timeFrom, time_to AS timeTo, overtime_day_type AS overtimeDayType
			   FROM compensation_rate WHERE rate_category = 'OVERTIME_BASE'`,
		)
		if err != nil || !ok {
			t.Fatalf("read base rate = (%v, %v)", ok, err)
		}
		if mustString(t, base, "percentage") != "100.0000" ||
			mustStringOrNull(t, base, "timeFrom") != nil ||
			mustStringOrNull(t, base, "timeTo") != nil ||
			mustStringOrNull(t, base, "overtimeDayType") != nil {
			t.Errorf("base rate = %v", base.Values())
		}

		for _, category := range []string{"ONCALL_WEEKDAY_SATURDAY", "ONCALL_SUNDAY_HOLIDAY"} {
			row, ok, err := database.Get(
				`SELECT percentage FROM compensation_rate WHERE rate_category = ?`, category,
			)
			if err != nil || !ok {
				t.Fatalf("read %s = (%v, %v)", category, ok, err)
			}
			if got := mustString(t, row, "percentage"); got != "0.0000" {
				t.Errorf("%s percentage = %q, want 0.0000", category, got)
			}
		}
	})

	t.Run("seeds the WCA percentages the scheme prescribes at each boundary", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		cases := []struct {
			dayType  string
			timeFrom string
			want     string
		}{
			{"WEEKDAY", "05:00:00", "50.0000"},
			{"WEEKDAY", "06:00:00", "0.0000"},
			{"WEEKDAY", "17:00:00", "0.0000"},
			{"WEEKDAY", "18:00:00", "35.0000"},
			{"WEEKDAY", "22:00:00", "50.0000"},
			{"SATURDAY", "21:00:00", "50.0000"},
			{"SATURDAY", "22:00:00", "75.0000"},
			{"SUNDAY_HOLIDAY", "00:00:00", "100.0000"},
			{"SUNDAY_HOLIDAY", "23:00:00", "100.0000"},
		}
		for _, tc := range cases {
			row, ok, err := database.Get(
				`SELECT percentage FROM compensation_rate
				  WHERE rate_category = 'OVERTIME_ALLOWANCE'
				    AND overtime_day_type = ? AND time_from = ?`,
				tc.dayType, tc.timeFrom,
			)
			if err != nil || !ok {
				t.Fatalf("%s %s = (%v, %v)", tc.dayType, tc.timeFrom, ok, err)
			}
			if got := mustString(t, row, "percentage"); got != tc.want {
				t.Errorf("%s %s percentage = %q, want %q", tc.dayType, tc.timeFrom, got, tc.want)
			}
		}
	})

	t.Run("repairs a store that ran the seed before the base label was corrected", func(t *testing.T) {
		temp := newTempStore(t)
		first, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open raw database: %v", err)
		}
		if _, err := Migrate(first, Migrations[:2], MigrateOptions{}); err != nil {
			t.Fatalf("migrate through seed: %v", err)
		}
		if _, err := first.Run(
			`UPDATE compensation_rate SET label = 'On-call Monday-Saturday'
			  WHERE rate_category = 'ONCALL_WEEKDAY_SATURDAY'`,
		); err != nil {
			t.Fatalf("write old label: %v", err)
		}
		if err := first.Close(); err != nil {
			t.Fatalf("close raw database: %v", err)
		}

		store := temp.open()
		row, ok, err := store.Database.Get(
			`SELECT label FROM compensation_rate WHERE rate_category = 'ONCALL_WEEKDAY_SATURDAY'`,
		)
		if err != nil || !ok {
			t.Fatalf("read label = (%v, %v)", ok, err)
		}
		if got := mustString(t, row, "label"); got != "On-call Monday–Saturday" {
			t.Errorf("label = %q, want en dash spelling", got)
		}
	})

	t.Run("applies pending migrations in one transaction, so a failure lands nothing", func(t *testing.T) {
		temp := newTempStore(t)
		database, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open raw database: %v", err)
		}
		defer func() { _ = database.Close() }()

		if _, err := Migrate(database, Migrations, MigrateOptions{}); err != nil {
			t.Fatalf("initial migrate: %v", err)
		}

		broken := Migration{
			Version: len(Migrations) + 1,
			Name:    "broken",
			SQL:     `CREATE TABLE probe (id INTEGER PRIMARY KEY); THIS IS NOT SQL;`,
		}
		all := append(append([]Migration{}, Migrations...), broken)
		if _, err := Migrate(database, all, MigrateOptions{}); err == nil {
			t.Fatal("migrate with broken SQL succeeded, want error")
		}

		probe, err := database.All(`SELECT name FROM sqlite_master WHERE name = 'probe'`)
		if err != nil {
			t.Fatalf("read probe: %v", err)
		}
		if len(probe) != 0 {
			t.Fatalf("probe table survived failed migration: %v", probe)
		}

		version, ok, err := database.Get("PRAGMA user_version")
		if err != nil || !ok {
			t.Fatalf("PRAGMA user_version = (%v, %v)", ok, err)
		}
		if got := mustInt(t, version, "user_version"); got != len(Migrations) {
			t.Fatalf("user_version = %d, want %d", got, len(Migrations))
		}
	})

	t.Run("refuses migrations numbered with a gap", func(t *testing.T) {
		temp := newTempStore(t)
		database := temp.open().Database

		_, err := Migrate(database, []Migration{{Version: 2, Name: "skipped-one"}}, MigrateOptions{})
		if err == nil || !strings.Contains(err.Error(), "migrations must be numbered 1, 2, 3") {
			t.Fatalf("error = %v, want migration numbering message", err)
		}
	})

	t.Run("refuses a file written by a newer version of the app", func(t *testing.T) {
		temp := newTempStore(t)
		database, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open raw database: %v", err)
		}
		defer func() { _ = database.Close() }()

		if _, err := Migrate(database, Migrations, MigrateOptions{}); err != nil {
			t.Fatalf("initial migrate: %v", err)
		}
		if err := database.Exec("PRAGMA user_version = 99"); err != nil {
			t.Fatalf("bump user_version: %v", err)
		}

		_, err = Migrate(database, Migrations, MigrateOptions{})
		if err == nil || !strings.Contains(err.Error(), "written by a newer app") {
			t.Fatalf("error = %v, want written by a newer app", err)
		}
	})

	t.Run("copies the file before migrating it", func(t *testing.T) {
		temp := newTempStore(t)
		first, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open raw database: %v", err)
		}
		if _, err := Migrate(first, Migrations[:1], MigrateOptions{}); err != nil {
			t.Fatalf("migrate to version 1: %v", err)
		}
		if err := first.Close(); err != nil {
			t.Fatalf("close raw database: %v", err)
		}

		temp.open()
		temp.close()

		backup := temp.file + ".v1.bak"
		if _, err := os.Stat(backup); err != nil {
			t.Fatalf("backup missing: %v", err)
		}

		restored, err := OpenSQLiteDatabase(backup)
		if err != nil {
			t.Fatalf("open backup: %v", err)
		}
		defer func() { _ = restored.Close() }()

		version, ok, err := restored.Get("PRAGMA user_version")
		if err != nil || !ok {
			t.Fatalf("PRAGMA user_version = (%v, %v)", ok, err)
		}
		if got := mustInt(t, version, "user_version"); got != 1 {
			t.Errorf("backup user_version = %d, want 1", got)
		}

		profiles, err := restored.All("SELECT id FROM engineer_profile")
		if err != nil {
			t.Fatalf("read backup profiles: %v", err)
		}
		if len(profiles) != 0 {
			t.Errorf("backup profiles = %d, want 0", len(profiles))
		}
	})

	t.Run("does not spend a copy on the first run of an empty file", func(t *testing.T) {
		temp := newTempStore(t)
		temp.open()
		temp.close()

		if _, err := os.Stat(temp.file + ".v0.bak"); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("v0 backup stat error = %v, want not exist", err)
		}
	})

	t.Run("refuses to copy a file a reader keeps from being checkpointed", func(t *testing.T) {
		temp := newTempStore(t)
		setup, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open setup database: %v", err)
		}
		if _, err := Migrate(setup, Migrations, MigrateOptions{}); err != nil {
			t.Fatalf("migrate setup database: %v", err)
		}
		if err := setup.Close(); err != nil {
			t.Fatalf("close setup database: %v", err)
		}

		// A second connection holding a read snapshot keeps the pages committed after it in the WAL.
		reader, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open reader: %v", err)
		}
		defer func() { _ = reader.Close() }()
		writer, err := OpenSQLiteDatabase(temp.file)
		if err != nil {
			t.Fatalf("open writer: %v", err)
		}
		defer func() { _ = writer.Close() }()

		if err := reader.Exec("BEGIN"); err != nil {
			t.Fatalf("reader BEGIN: %v", err)
		}
		if _, err := reader.All("SELECT id FROM engineer_profile"); err != nil {
			t.Fatalf("reader snapshot: %v", err)
		}
		if _, err := writer.Run(
			`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
			 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
		); err != nil {
			t.Fatalf("writer insert: %v", err)
		}

		// Copying now would produce a file that predates the insert, which is worse than no copy.
		if _, err := BackUpBeforeMigrating(writer, temp.file, 2); err == nil || !strings.Contains(err.Error(), "cannot checkpoint") {
			t.Fatalf("backup error = %v, want cannot checkpoint", err)
		}
		if _, err := os.Stat(temp.file + ".v2.bak"); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("busy backup stat error = %v, want not exist", err)
		}

		if err := reader.Exec("COMMIT"); err != nil {
			t.Fatalf("reader COMMIT: %v", err)
		}

		backup, err := BackUpBeforeMigrating(writer, temp.file, 2)
		if err != nil {
			t.Fatalf("backup after reader left: %v", err)
		}
		if backup != temp.file+".v2.bak" {
			t.Fatalf("backup path = %q", backup)
		}
	})
}
