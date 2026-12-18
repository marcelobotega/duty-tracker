package store

import (
	"reflect"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

func insertTestPeriod(t *testing.T, store *Store, start, end string) int {
	t.Helper()
	result, err := store.Database.Run(
		`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
		 VALUES (?, ?, ?)`,
		start, end, "2026-04-20T10:00",
	)
	if err != nil {
		t.Fatalf("insert period: %v", err)
	}
	return result.LastInsertRowid
}

func TestHolidayRepository(t *testing.T) {
	t.Run("finds a period by id for the holiday use cases", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		id := insertTestPeriod(t, store, "2025-12-01T14:00", "2025-12-08T14:00")

		period, err := store.Periods.FindById(id)
		if err != nil {
			t.Fatal(err)
		}
		if period == nil || period.ID != id ||
			period.StartDateTime != "2025-12-01T14:00" ||
			period.EndDateTime != "2025-12-08T14:00" {
			t.Errorf("period = %+v", period)
		}
		missing, err := store.Periods.FindById(999)
		if err != nil || missing != nil {
			t.Fatalf("missing period = (%+v, %v), want nil", missing, err)
		}
	})

	t.Run("adds a holiday and lists the period's holidays by date", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")

		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Hemelvaartsdag", Date: "2026-05-14",
		}); err != nil {
			t.Fatal(err)
		}
		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}

		holidays, err := store.Holidays.FindByPeriodId(periodID)
		if err != nil {
			t.Fatal(err)
		}
		if len(holidays) != 2 || holidays[0].Date != "2026-04-27" || holidays[1].Date != "2026-05-14" {
			t.Errorf("holidays = %+v", holidays)
		}
	})

	t.Run("rejects the same date twice for one period", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")

		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}
		_, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Koningsdag again", Date: "2026-04-27",
		})
		if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
			t.Fatalf("duplicate err = %v, want UNIQUE constraint failed", err)
		}
	})

	t.Run("reads the holidays of several periods in one query", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		first := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		second := insertTestPeriod(t, store, "2026-05-04T00:00", "2026-05-11T00:00")

		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: first, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}
		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: second, Name: "Bevrijdingsdag", Date: "2026-05-05",
		}); err != nil {
			t.Fatal(err)
		}

		rows, err := store.Holidays.FindByPeriodIds([]int{first, second})
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != 2 ||
			rows[0].OnCallPeriodID != first || rows[0].Date != "2026-04-27" ||
			rows[1].OnCallPeriodID != second || rows[1].Date != "2026-05-05" {
			t.Errorf("rows = %+v", rows)
		}
		empty, err := store.Holidays.FindByPeriodIds([]int{})
		if err != nil || len(empty) != 0 {
			t.Fatalf("empty = (%+v, %v)", empty, err)
		}
	})

	t.Run("drops the holidays outside the range an update leaves behind", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")

		for _, holiday := range []usecase.HolidayValues{
			{OnCallPeriodID: periodID, Name: "Before", Date: "2026-04-26"},
			{OnCallPeriodID: periodID, Name: "First day", Date: "2026-04-27"},
			{OnCallPeriodID: periodID, Name: "After", Date: "2026-05-05"},
		} {
			if _, err := store.Holidays.Create(holiday); err != nil {
				t.Fatal(err)
			}
		}

		if err := store.Holidays.DeleteOutOfRange(periodID, "2026-04-27", "2026-05-04"); err != nil {
			t.Fatal(err)
		}
		holidays, err := store.Holidays.FindByPeriodId(periodID)
		if err != nil {
			t.Fatal(err)
		}
		if len(holidays) != 1 || holidays[0].Name != "First day" {
			t.Errorf("holidays = %+v, want [First day]", holidays)
		}
	})

	t.Run("replaces the whole set for a period", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")

		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}

		replaced, err := store.Holidays.ReplaceForPeriod(periodID, []domain.HolidayInput{
			{Name: "Bevrijdingsdag", Date: "2026-05-05"},
			{Name: "Hemelvaartsdag", Date: "2026-05-14"},
		})
		if err != nil {
			t.Fatal(err)
		}
		names := []string{}
		for _, row := range replaced {
			names = append(names, row.Name)
		}
		if !reflect.DeepEqual(names, []string{"Bevrijdingsdag", "Hemelvaartsdag"}) {
			t.Errorf("names = %v", names)
		}
	})

	t.Run("leaves the old set in place when the new one is rejected", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := insertTestPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")

		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: periodID, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}

		_, err := store.Holidays.ReplaceForPeriod(periodID, []domain.HolidayInput{
			{Name: "First", Date: "2026-05-05"},
			{Name: "Second", Date: "2026-05-05"},
		})
		if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
			t.Fatalf("replace err = %v, want UNIQUE constraint failed", err)
		}

		holidays, err := store.Holidays.FindByPeriodId(periodID)
		if err != nil {
			t.Fatal(err)
		}
		if len(holidays) != 1 || holidays[0].Name != "Koningsdag" {
			t.Errorf("holidays = %+v, want [Koningsdag]", holidays)
		}
	})
}
