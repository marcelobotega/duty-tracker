package store

import (
	"os"
	"testing"
)

func TestStoreKeepsRowsAcrossReopen(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()

	period, err := store.Database.Run(
		`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
		 VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`,
	)
	if err != nil {
		t.Fatalf("insert period: %v", err)
	}
	if _, err := store.Database.Run(
		`INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
		period.LastInsertRowid, "INC-1 Database failover",
		"2026-04-28T02:00", "2026-04-28T04:00", "2026-04-28T05:00",
	); err != nil {
		t.Fatalf("insert incident: %v", err)
	}

	temp.close()
	reopened := temp.open()

	periods, err := reopened.Database.All("SELECT id FROM on_call_period")
	if err != nil {
		t.Fatalf("read periods: %v", err)
	}
	if len(periods) != 1 {
		t.Fatalf("periods = %d, want 1", len(periods))
	}

	incidents, err := reopened.Database.All(
		"SELECT id FROM incident WHERE on_call_period_id = ?", period.LastInsertRowid,
	)
	if err != nil {
		t.Fatalf("read incidents: %v", err)
	}
	if len(incidents) != 1 {
		t.Fatalf("incidents = %d, want 1", len(incidents))
	}
}

func TestRowPlumbing(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	database := store.Database

	row, ok, err := database.Get(
		`SELECT id, calendar_feed_url AS calendarFeedUrl, hourly_rate AS hourlyRate
		   FROM engineer_profile WHERE id = ?`,
		1,
	)
	if err != nil || !ok {
		t.Fatalf("get profile = (%v, %v)", ok, err)
	}

	if got, ok := row.Int("id"); !ok || got != 1 {
		t.Errorf("id = (%d, %v), want (1, true)", got, ok)
	}
	if got := mustString(t, row, "hourlyRate"); got != "1.00" {
		t.Errorf("hourlyRate = %q, want 1.00", got)
	}
	if got := mustStringOrNull(t, row, "calendarFeedUrl"); got != nil {
		t.Errorf("calendarFeedUrl = %v, want nil", *got)
	}
	if _, ok := row.String("id"); ok {
		t.Error("String on an INTEGER column reported ok")
	}
	if _, ok := row.Int("missing"); ok {
		t.Error("Int on a missing column reported ok")
	}
	if _, ok := row.StringOrNull("missing"); ok {
		t.Error("StringOrNull on a missing column reported ok")
	}

	nullRow, ok, err := database.Get("SELECT NULL AS empty, 7 AS seven")
	if err != nil || !ok {
		t.Fatalf("get null row = (%v, %v)", ok, err)
	}
	if got := mustIntOrNull(t, nullRow, "empty"); got != nil {
		t.Errorf("empty IntOrNull = %v, want nil", *got)
	}
	if got := mustIntOrNull(t, nullRow, "seven"); got == nil || *got != 7 {
		t.Errorf("seven IntOrNull = %v, want 7", got)
	}

	if _, err := database.Run(
		`UPDATE engineer_profile SET calendar_feed_url = ? WHERE id = 1`,
		"https://example.test/feed.ics",
	); err != nil {
		t.Fatalf("set feed url: %v", err)
	}
	updated, ok, err := database.Get(
		"SELECT calendar_feed_url AS calendarFeedUrl FROM engineer_profile WHERE id = 1",
	)
	if err != nil || !ok {
		t.Fatalf("get updated profile = (%v, %v)", ok, err)
	}
	if got := mustStringOrNull(t, updated, "calendarFeedUrl"); got == nil || *got != "https://example.test/feed.ics" {
		t.Errorf("calendarFeedUrl = %v, want feed URL", got)
	}
}

func TestOpenStoreFixtureLegacyV3(t *testing.T) {
	fixture, err := os.ReadFile("testdata/legacy-v3.db")
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}

	temp := newTempStore(t)
	if err := os.WriteFile(temp.file, fixture, 0o644); err != nil {
		t.Fatalf("copy fixture: %v", err)
	}

	raw, err := OpenSQLiteDatabase(temp.file)
	if err != nil {
		t.Fatalf("open fixture copy: %v", err)
	}

	result, err := Migrate(raw, Migrations, MigrateOptions{
		BeforeMigrate: func(from int, pending []Migration) error {
			_, err := BackUpBeforeMigrating(raw, temp.file, from)
			return err
		},
	})
	if err != nil {
		t.Fatalf("migrate fixture: %v", err)
	}
	if result.From != len(Migrations)-1 || result.To != len(Migrations) || len(result.Applied) != 1 ||
		result.Applied[0].Version != len(Migrations) {
		t.Fatalf("migration result = %+v, want migration from version %d to %d", result, len(Migrations)-1, len(Migrations))
	}

	version, ok, err := raw.Get("PRAGMA user_version")
	if err != nil || !ok {
		t.Fatalf("PRAGMA user_version = (%v, %v)", ok, err)
	}
	if got := mustInt(t, version, "user_version"); got != len(Migrations) {
		t.Errorf("user_version = %d, want %d", got, len(Migrations))
	}

	profile, ok, err := raw.Get(
		`SELECT working_days AS workingDays, hourly_rate AS hourlyRate,
		        calendar_feed_url AS calendarFeedUrl, created_at AS createdAt
		   FROM engineer_profile WHERE id = 1`,
	)
	if err != nil || !ok {
		t.Fatalf("read fixture profile = (%v, %v)", ok, err)
	}
	if mustString(t, profile, "workingDays") != "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY" ||
		mustString(t, profile, "hourlyRate") != "42.50" ||
		mustString(t, profile, "createdAt") != "2026-01-05T14:00" {
		t.Errorf("fixture profile changed: %v", profile.Values())
	}
	feed := mustStringOrNull(t, profile, "calendarFeedUrl")
	if feed == nil || *feed != "https://example.test/feed.ics" {
		t.Errorf("fixture feed url = %v", feed)
	}

	rate, ok, err := raw.Get("SELECT label, percentage FROM compensation_rate WHERE id = 4")
	if err != nil || !ok {
		t.Fatalf("read fixture rate = (%v, %v)", ok, err)
	}
	if mustString(t, rate, "label") != "Weekday 00:00-01:00 edited" ||
		mustString(t, rate, "percentage") != "60.0000" {
		t.Errorf("fixture edited rate changed: %v", rate.Values())
	}

	assertCount(t, raw, "on_call_period", 2)
	assertCount(t, raw, "holiday", 2)
	assertCount(t, raw, "incident", 2)
	assertCount(t, raw, "compensation_rate", 75)

	holiday, ok, err := raw.Get("SELECT name, date FROM holiday WHERE on_call_period_id = 1")
	if err != nil || !ok {
		t.Fatalf("read fixture holiday = (%v, %v)", ok, err)
	}
	if mustString(t, holiday, "name") != "Drie Koningen" || mustString(t, holiday, "date") != "2026-01-06" {
		t.Errorf("fixture holiday changed: %v", holiday.Values())
	}

	incident, ok, err := raw.Get("SELECT name, start_date_time AS startDateTime, end_date_time AS endDateTime FROM incident WHERE on_call_period_id = 1")
	if err != nil || !ok {
		t.Fatalf("read fixture incident = (%v, %v)", ok, err)
	}
	if mustString(t, incident, "name") != "INC-1 Database failover" ||
		mustString(t, incident, "startDateTime") != "2026-01-07T02:00" ||
		mustString(t, incident, "endDateTime") != "2026-01-07T04:00" {
		t.Errorf("fixture incident changed: %v", incident.Values())
	}

	if err := raw.Close(); err != nil {
		t.Fatalf("close raw fixture: %v", err)
	}

	store, err := OpenStore(OpenStoreOptions{File: temp.file})
	if err != nil {
		t.Fatalf("open fixture through store: %v", err)
	}
	temp.store = store

	theme, err := store.Settings.ReadTheme()
	if err != nil {
		t.Fatalf("read fixture theme: %v", err)
	}
	if theme != ThemeDark {
		t.Errorf("fixture theme = %q, want %q", theme, ThemeDark)
	}
	autoUpdate, err := store.Settings.ReadAutoUpdate()
	if err != nil {
		t.Fatalf("read fixture auto update: %v", err)
	}
	if autoUpdate {
		t.Error("fixture auto update = true, want false")
	}
	setup, err := store.Setup.Read()
	if err != nil {
		t.Fatalf("read fixture setup: %v", err)
	}
	if setup.CompletedAt == nil || *setup.CompletedAt != "2026-01-05T14:00" {
		t.Errorf("fixture setup = %v, want 2026-01-05T14:00", setup.CompletedAt)
	}
	seedOnly, err := store.State.HoldsOnlySeed()
	if err != nil {
		t.Fatalf("holds only seed fixture: %v", err)
	}
	if seedOnly {
		t.Error("fixture store is still seed-only")
	}

	if _, err := os.Stat(temp.file + ".v4.bak"); err != nil {
		t.Errorf("fixture backup stat error = %v, want the pre-migration copy", err)
	}
}

func assertCount(t *testing.T, database Database, table string, want int) {
	t.Helper()

	row, ok, err := database.Get("SELECT COUNT(*) AS total FROM " + table)
	if err != nil || !ok {
		t.Fatalf("count %s = (%v, %v)", table, ok, err)
	}
	if got := mustInt(t, row, "total"); got != want {
		t.Errorf("%s rows = %d, want %d", table, got, want)
	}
}
