package store

import "fmt"

// Sort is one ORDER BY clause as the pagination rules describe it.
type Sort struct {
	Field     string
	Direction string
}

// SortableColumn is a column a page may be sorted on. Expression is the SQL expression, so a TEXT
// column that has to order by value (`percentage`) can cast itself; Nullable restates where the
// database placed NULLs — last for ASC, first for DESC, the opposite of SQLite's bare ORDER BY.
type SortableColumn struct {
	Expression string
	Nullable   bool
}

// OrderBy builds the ORDER BY clause, and refuses anything the table does not declare: a field
// that got past the use case's whitelist but is not a column here is a bug in that whitelist, not a
// request the boundary let through, so it errors instead of being interpolated into the SQL.
func OrderBy(sorts []Sort, columns map[string]SortableColumn, table string) (string, error) {
	if len(sorts) == 0 {
		return "", fmt.Errorf("a page needs at least one sort order; the use case supplies it")
	}

	clauses := ""
	for index, sort := range sorts {
		column, ok := columns[sort.Field]
		if !ok {
			return "", fmt.Errorf("cannot sort on %s: it is not a column of %s", sort.Field, table)
		}

		descending := sort.Direction == "DESC"
		nulls := ""
		if column.Nullable {
			if descending {
				nulls = " NULLS FIRST"
			} else {
				nulls = " NULLS LAST"
			}
		}

		direction := "ASC"
		if descending {
			direction = "DESC"
		}
		if index > 0 {
			clauses += ", "
		}
		clauses += column.Expression + " " + direction + nulls
	}

	return clauses, nil
}
