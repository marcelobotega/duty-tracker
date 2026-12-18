package domain

import "testing"

func TestFormatAPITimestamp(t *testing.T) {
	t.Run("writes the seconds the wire format carries, from a stored value that has none", func(t *testing.T) {
		got, err := FormatAPITimestamp("2025-12-15T14:00")
		if err != nil {
			t.Fatal(err)
		}
		if got != "2025-12-15T14:00:00" {
			t.Errorf("got = %s, want 2025-12-15T14:00:00", got)
		}
	})

	t.Run("keeps a second and a fraction the stored value already had", func(t *testing.T) {
		for _, text := range []string{"2026-12-01T15:36:37", "2026-12-01T15:36:37.527185"} {
			got, err := FormatAPITimestamp(text)
			if err != nil {
				t.Fatal(err)
			}
			if got != text {
				t.Errorf("got = %s, want %s", got, text)
			}
		}
	})

	t.Run("formats a value that was never stored, which is the calendar preview", func(t *testing.T) {
		if got := FormatAPITimestampOf(mustDateTime(t, "2026-01-10T09:00")); got != "2026-01-10T09:00:00" {
			t.Errorf("got = %s", got)
		}
		if got := FormatAPITimestampOf(mustDateTime(t, "2026-01-10T09:00:45")); got != "2026-01-10T09:00:45" {
			t.Errorf("got = %s", got)
		}
	})

	t.Run("refuses a stored value that is not a local date-time", func(t *testing.T) {
		if _, err := FormatAPITimestamp("not a timestamp"); err == nil {
			t.Error("FormatAPITimestamp accepted an invalid value")
		}
	})
}
