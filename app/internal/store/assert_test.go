package store

import "testing"

func mustString(t *testing.T, row Row, column string) string {
	t.Helper()

	value, ok := row.String(column)
	if !ok {
		t.Fatalf("column %q is missing or not text in %v", column, row.Columns())
	}

	return value
}

func mustInt(t *testing.T, row Row, column string) int {
	t.Helper()

	value, ok := row.Int(column)
	if !ok {
		t.Fatalf("column %q is missing or not an integer in %v", column, row.Columns())
	}

	return value
}

func mustStringOrNull(t *testing.T, row Row, column string) *string {
	t.Helper()

	value, ok := row.StringOrNull(column)
	if !ok {
		t.Fatalf("column %q is missing or not nullable text in %v", column, row.Columns())
	}

	return value
}

func mustIntOrNull(t *testing.T, row Row, column string) *int {
	t.Helper()

	value, ok := row.IntOrNull(column)
	if !ok {
		t.Fatalf("column %q is missing or not a nullable integer in %v", column, row.Columns())
	}

	return value
}
