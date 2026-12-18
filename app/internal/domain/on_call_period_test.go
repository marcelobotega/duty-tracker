package domain

import (
	"errors"
	"testing"
)

func TestOnCallPeriodLength(t *testing.T) {
	t.Run("counts civil hours, so the March night is not an hour short", func(t *testing.T) {
		got := HoursBetween(mustDateTime(t, "2026-03-28T00:00"), mustDateTime(t, "2026-03-29T00:00"))
		if got != 24 {
			t.Errorf("hoursBetween = %d, want 24", got)
		}
	})

	t.Run("counts civil hours, so the October night is not an hour long", func(t *testing.T) {
		got := HoursBetween(mustDateTime(t, "2026-10-25T00:00"), mustDateTime(t, "2026-10-26T00:00"))
		if got != 24 {
			t.Errorf("hoursBetween = %d, want 24", got)
		}
	})

	t.Run("truncates whole hours rather than rounding", func(t *testing.T) {
		cases := []struct {
			start string
			end   string
			want  int
		}{
			{"2025-12-01T14:00", "2025-12-01T14:59", 0},
			{"2025-12-01T14:00", "2025-12-01T15:00", 1},
			{"2025-12-01T14:00", "2025-12-02T15:30", 25},
		}
		for _, tc := range cases {
			if got := HoursBetween(mustDateTime(t, tc.start), mustDateTime(t, tc.end)); got != tc.want {
				t.Errorf("hoursBetween(%s, %s) = %d, want %d", tc.start, tc.end, got, tc.want)
			}
		}
	})
}

func TestValidateOnCallPeriod(t *testing.T) {
	assertRefusal := func(t *testing.T, start, end, wantMessage string) {
		t.Helper()
		err := ValidateOnCallPeriod(mustDateTime(t, start), mustDateTime(t, end))
		var appErr *AppError
		if !errors.As(err, &appErr) {
			t.Fatalf("err = %v, want *AppError", err)
		}
		if appErr.Code != "INVALID_ON_CALL_PERIOD" || appErr.Message != wantMessage {
			t.Errorf("refusal = %+v, want message %q", appErr, wantMessage)
		}
	}

	t.Run("accepts a period of exactly one hour", func(t *testing.T) {
		if err := ValidateOnCallPeriod(
			mustDateTime(t, "2025-12-01T14:00"),
			mustDateTime(t, "2025-12-01T15:00"),
		); err != nil {
			t.Fatalf("ValidateOnCallPeriod: %v", err)
		}
	})

	t.Run("refuses a period that ends where it starts, with the ordering message", func(t *testing.T) {
		assertRefusal(t, "2025-12-01T14:00", "2025-12-01T14:00", "endDateTime must be after startDateTime")
	})

	t.Run("refuses a period that ends before it starts, before the length rule can answer", func(t *testing.T) {
		assertRefusal(t, "2025-12-01T14:00", "2025-12-01T13:00", "endDateTime must be after startDateTime")
	})

	t.Run("refuses a period 59 minutes long with the length message", func(t *testing.T) {
		assertRefusal(t, "2025-12-01T14:00", "2025-12-01T14:59", "Period must be at least 1 hour")
	})
}
