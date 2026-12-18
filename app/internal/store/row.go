package store

import "fmt"

// Row is one result row with its values kept as stored: TEXT as string, INTEGER as int, NULL as
// absent. Dates, times, timestamps and money stay the strings the database stores; turning them
// into domain values is domain's job.
type Row struct {
	columns []string
	values  map[string]any
}

func newRow(columns []string, values []any) Row {
	byName := make(map[string]any, len(columns))
	for index, column := range columns {
		byName[column] = normaliseValue(values[index])
	}

	return Row{columns: append([]string(nil), columns...), values: byName}
}

func normaliseValue(value any) any {
	switch typed := value.(type) {
	case []byte:
		return string(typed)
	case int64:
		return typed
	default:
		return value
	}
}

// Columns lists the row's column names in query order.
func (r Row) Columns() []string {
	return append([]string(nil), r.columns...)
}

// Values exposes a copy of the row's name-to-value map, for diagnostics and tests.
func (r Row) Values() map[string]any {
	values := make(map[string]any, len(r.values))
	for column, value := range r.values {
		values[column] = value
	}

	return values
}

// Value returns the column's raw stored value, or false when the column is absent.
func (r Row) Value(column string) (any, bool) {
	value, ok := r.values[column]

	return value, ok
}

// String returns a TEXT column. It reports false for a missing column, NULL, or another type.
func (r Row) String(column string) (string, bool) {
	value, ok := r.values[column]
	if !ok {
		return "", false
	}
	text, ok := value.(string)

	return text, ok
}

// StringOrNull returns a nullable TEXT column: nil for NULL, and false when the column is absent
// or holds another type.
func (r Row) StringOrNull(column string) (*string, bool) {
	value, ok := r.values[column]
	if !ok {
		return nil, false
	}
	if value == nil {
		return nil, true
	}
	text, ok := value.(string)
	if !ok {
		return nil, false
	}

	return &text, true
}

// Int returns an INTEGER column. It reports false for a missing column, NULL, or another type.
func (r Row) Int(column string) (int, bool) {
	value, ok := r.values[column]
	if !ok {
		return 0, false
	}
	switch typed := value.(type) {
	case int64:
		return int(typed), true
	case int:
		return typed, true
	default:
		return 0, false
	}
}

// IntOrNull returns a nullable INTEGER column: nil for NULL, and false when the column is absent
// or holds another type.
func (r Row) IntOrNull(column string) (*int, bool) {
	value, ok := r.values[column]
	if !ok {
		return nil, false
	}
	if value == nil {
		return nil, true
	}
	switch typed := value.(type) {
	case int64:
		result := int(typed)
		return &result, true
	case int:
		result := typed
		return &result, true
	default:
		return nil, false
	}
}

func (r Row) stringValue(column string) (string, error) {
	value, ok := r.String(column)
	if !ok {
		return "", fmt.Errorf("column %q is missing or not text", column)
	}

	return value, nil
}

func (r Row) stringOrNullValue(column string) (*string, error) {
	value, ok := r.StringOrNull(column)
	if !ok {
		return nil, fmt.Errorf("column %q is missing or not nullable text", column)
	}

	return value, nil
}

func (r Row) intValue(column string) (int, error) {
	value, ok := r.Int(column)
	if !ok {
		return 0, fmt.Errorf("column %q is missing or not an integer", column)
	}

	return value, nil
}
