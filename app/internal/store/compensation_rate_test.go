package store

import (
	"reflect"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

func strRef(value string) *string { return &value }

func allowanceColumns() usecase.RateColumns {
	return usecase.RateColumns{
		RateCategory:    "OVERTIME_ALLOWANCE",
		OvertimeDayType: strRef("WEEKDAY"),
		Label:           "Weekday 22:30-22:45",
		TimeFrom:        strRef("22:30:00"),
		TimeTo:          strRef("22:45:00"),
		Percentage:      "62.5000",
	}
}

func TestCompensationRateRepository(t *testing.T) {
	t.Run("reads the seeded table in clock order per day type", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		allowance, err := store.Rates.FindByCategory("OVERTIME_ALLOWANCE")
		if err != nil {
			t.Fatal(err)
		}
		if len(allowance) != 72 {
			t.Fatalf("allowance rows = %d, want 72", len(allowance))
		}
		if allowance[0].OvertimeDayType == nil || *allowance[0].OvertimeDayType != "WEEKDAY" ||
			allowance[0].TimeFrom == nil || *allowance[0].TimeFrom != "00:00:00" ||
			allowance[0].TimeTo == nil || *allowance[0].TimeTo != "01:00:00" ||
			allowance[0].Percentage != "50.0000" {
			t.Errorf("first allowance = %+v", allowance[0])
		}
		last := allowance[len(allowance)-1]
		if last.OvertimeDayType == nil || *last.OvertimeDayType != "SUNDAY_HOLIDAY" ||
			last.TimeFrom == nil || *last.TimeFrom != "23:00:00" {
			t.Errorf("last allowance = %+v", last)
		}
	})

	t.Run("reads one rate by id and one day type's slots", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		first, err := store.Rates.FindById(1)
		if err != nil {
			t.Fatal(err)
		}
		if first == nil || first.RateCategory != "ONCALL_WEEKDAY_SATURDAY" ||
			first.OvertimeDayType != nil || first.TimeFrom != nil || first.Percentage != "0.0000" {
			t.Errorf("first rate = %+v", first)
		}
		missing, err := store.Rates.FindById(999)
		if err != nil || missing != nil {
			t.Fatalf("missing rate = (%+v, %v), want nil", missing, err)
		}

		saturday, err := store.Rates.FindByCategoryAndOvertimeDayType("OVERTIME_ALLOWANCE", "SATURDAY")
		if err != nil {
			t.Fatal(err)
		}
		if len(saturday) != 24 {
			t.Fatalf("saturday rows = %d, want 24", len(saturday))
		}
		if saturday[0].TimeFrom == nil || *saturday[0].TimeFrom != "00:00:00" ||
			saturday[0].Percentage != "50.0000" {
			t.Errorf("saturday first = %+v", saturday[0])
		}
		if saturday[len(saturday)-1].TimeFrom == nil ||
			*saturday[len(saturday)-1].TimeFrom != "23:00:00" ||
			saturday[len(saturday)-1].Percentage != "75.0000" {
			t.Errorf("saturday last = %+v", saturday[len(saturday)-1])
		}
	})

	t.Run("creates an allowance slot and answers it as stored", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		created, err := store.Rates.Create(allowanceColumns())
		if err != nil {
			t.Fatal(err)
		}
		if created.ID != 76 || created.Label != "Weekday 22:30-22:45" ||
			created.TimeFrom == nil || *created.TimeFrom != "22:30:00" ||
			created.Percentage != "62.5000" {
			t.Errorf("created = %+v", created)
		}
		count, err := store.Rates.Count()
		if err != nil || count != 76 {
			t.Fatalf("count = (%d, %v), want 76", count, err)
		}
		found, err := store.Rates.FindById(76)
		if err != nil || found == nil || !reflect.DeepEqual(*found, *created) {
			t.Errorf("find = (%+v, %v), want %+v", found, err, created)
		}
	})

	t.Run("lets the unique index refuse a second copy of a slot", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if _, err := store.Rates.Create(allowanceColumns()); err != nil {
			t.Fatalf("first create: %v", err)
		}
		_, err := store.Rates.Create(allowanceColumns())
		if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
			t.Fatalf("second create err = %v, want UNIQUE constraint failed", err)
		}
	})

	t.Run("rewrites the label and the percentage, and nothing else", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		before, err := store.Rates.FindById(4)
		if err != nil || before == nil {
			t.Fatalf("before = (%+v, %v)", before, err)
		}
		updated, err := store.Rates.Update(4, "Edited", "62.5000")
		if err != nil || !updated {
			t.Fatalf("update = (%v, %v), want true", updated, err)
		}
		after, err := store.Rates.FindById(4)
		if err != nil || after == nil {
			t.Fatalf("after = (%+v, %v)", after, err)
		}
		if after.Label != "Edited" || after.Percentage != "62.5000" ||
			after.ID != before.ID || after.RateCategory != before.RateCategory ||
			after.OvertimeDayType == nil || before.OvertimeDayType == nil ||
			*after.OvertimeDayType != *before.OvertimeDayType ||
			after.TimeFrom == nil || before.TimeFrom == nil || *after.TimeFrom != *before.TimeFrom ||
			after.TimeTo == nil || before.TimeTo == nil || *after.TimeTo != *before.TimeTo {
			t.Errorf("after = %+v, before = %+v", after, before)
		}

		updated, err = store.Rates.Update(999, "Nobody", "50.0000")
		if err != nil || updated {
			t.Fatalf("update missing = (%v, %v), want false", updated, err)
		}
	})

	t.Run("deletes a rate and reports whether anything was deleted", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		deleted, err := store.Rates.DeleteById(4)
		if err != nil || !deleted {
			t.Fatalf("delete = (%v, %v), want true", deleted, err)
		}
		missing, err := store.Rates.FindById(4)
		if err != nil || missing != nil {
			t.Fatalf("find after delete = (%+v, %v), want nil", missing, err)
		}
		count, err := store.Rates.Count()
		if err != nil || count != 74 {
			t.Fatalf("count = (%d, %v), want 74", count, err)
		}
		deleted, err = store.Rates.DeleteById(4)
		if err != nil || deleted {
			t.Fatalf("second delete = (%v, %v), want false", deleted, err)
		}
	})

	t.Run("pages the table and counts it", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		idOrder := []usecase.SortOrder{{Field: "id", Direction: usecase.SortAscending}}
		first, err := store.Rates.FindPage(3, 0, idOrder)
		if err != nil {
			t.Fatal(err)
		}
		last, err := store.Rates.FindPage(3, 72, idOrder)
		if err != nil {
			t.Fatal(err)
		}
		if ids(first) != "[1 2 3]" || ids(last) != "[73 74 75]" {
			t.Errorf("first=%s last=%s", ids(first), ids(last))
		}
		count, err := store.Rates.Count()
		if err != nil || count != 75 {
			t.Fatalf("count = (%d, %v), want 75", count, err)
		}
	})

	t.Run("orders percentage as a number, not as the text the column keeps", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		rows, err := store.Rates.FindPage(5, 0, []usecase.SortOrder{
			{Field: "percentage", Direction: usecase.SortDescending},
			{Field: "id", Direction: usecase.SortAscending},
		})
		if err != nil {
			t.Fatal(err)
		}
		if ids(rows) != "[3 52 53 54 55]" {
			t.Errorf("ids = %s, want [3 52 53 54 55]", ids(rows))
		}
		for _, row := range rows {
			if row.Percentage != "100.0000" {
				t.Errorf("percentage = %q, want 100.0000", row.Percentage)
			}
		}
	})

	t.Run("orders NULLs where SQLite did: last ascending, first descending", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		ascending, err := store.Rates.FindPage(5, 0, []usecase.SortOrder{
			{Field: "timeFrom", Direction: usecase.SortAscending},
			{Field: "id", Direction: usecase.SortAscending},
		})
		if err != nil {
			t.Fatal(err)
		}
		descending, err := store.Rates.FindPage(3, 0, []usecase.SortOrder{
			{Field: "timeFrom", Direction: usecase.SortDescending},
			{Field: "id", Direction: usecase.SortAscending},
		})
		if err != nil {
			t.Fatal(err)
		}
		if ids(ascending) != "[4 28 52 5 29]" || ids(descending) != "[1 2 3]" {
			t.Errorf("ascending=%s descending=%s", ids(ascending), ids(descending))
		}
	})

	t.Run("refuses a sort on a field the table does not have", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		_, err := store.Rates.FindPage(1, 0, []usecase.SortOrder{
			{Field: "label; DROP TABLE compensation_rate", Direction: usecase.SortAscending},
		})
		if err == nil || !strings.Contains(err.Error(), "not a column of compensation_rate") {
			t.Fatalf("err = %v, want unknown column message", err)
		}
	})

	t.Run("reads all rows in id order", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		rows, err := store.Rates.FindAll()
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != 75 || rows[0].ID != 1 || rows[74].ID != 75 {
			t.Fatalf("rows = %d, first=%d last=%d", len(rows), rows[0].ID, rows[74].ID)
		}
	})

}

func ids(rows []usecase.RateRow) string {
	if len(rows) == 0 {
		return "[]"
	}
	text := "["
	for index, row := range rows {
		if index > 0 {
			text += " "
		}
		text += itoa(row.ID)
	}
	return text + "]"
}

func itoa(value int) string {
	if value == 0 {
		return "0"
	}
	digits := ""
	for value > 0 {
		digits = string(rune('0'+value%10)) + digits
		value /= 10
	}
	return digits
}
