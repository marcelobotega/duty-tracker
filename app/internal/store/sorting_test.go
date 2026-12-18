package store

import "testing"

func TestOrderBy(t *testing.T) {
	columns := map[string]SortableColumn{
		"id":         {Expression: "id"},
		"label":      {Expression: "label"},
		"percentage": {Expression: "CAST(percentage AS REAL)"},
		"timeFrom":   {Expression: "time_from", Nullable: true},
	}

	t.Run("maps an API field to its column expression in the asked direction", func(t *testing.T) {
		got, err := OrderBy([]Sort{
			{Field: "percentage", Direction: "DESC"},
			{Field: "id", Direction: "ASC"},
		}, columns, "compensation_rate")
		if err != nil {
			t.Fatalf("order by: %v", err)
		}
		if want := "CAST(percentage AS REAL) DESC, id ASC"; got != want {
			t.Fatalf("orderBy = %q, want %q", got, want)
		}
	})

	t.Run("orders nulls last ascending and first descending", func(t *testing.T) {
		ascending, err := OrderBy([]Sort{{Field: "timeFrom", Direction: "ASC"}}, columns, "compensation_rate")
		if err != nil {
			t.Fatalf("ascending: %v", err)
		}
		if want := "time_from ASC NULLS LAST"; ascending != want {
			t.Errorf("ascending = %q, want %q", ascending, want)
		}

		descending, err := OrderBy([]Sort{{Field: "timeFrom", Direction: "DESC"}}, columns, "compensation_rate")
		if err != nil {
			t.Fatalf("descending: %v", err)
		}
		if want := "time_from DESC NULLS FIRST"; descending != want {
			t.Errorf("descending = %q, want %q", descending, want)
		}
	})

	t.Run("refuses an empty sort list", func(t *testing.T) {
		_, err := OrderBy(nil, columns, "compensation_rate")
		if err == nil || err.Error() != "a page needs at least one sort order; the use case supplies it" {
			t.Fatalf("error = %v, want missing sort message", err)
		}
	})

	t.Run("refuses a field the table does not have, rather than interpolating it", func(t *testing.T) {
		_, err := OrderBy(
			[]Sort{{Field: "label; DROP TABLE compensation_rate", Direction: "ASC"}},
			columns,
			"compensation_rate",
		)
		if err == nil || err.Error() != "cannot sort on label; DROP TABLE compensation_rate: it is not a column of compensation_rate" {
			t.Fatalf("error = %v, want unknown column message", err)
		}
	})
}
