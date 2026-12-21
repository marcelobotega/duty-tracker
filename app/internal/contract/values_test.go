package contract

import "testing"

func TestWallClockTimestamp(t *testing.T) {
	t.Run("accepts the store's minute form", acceptsWallClockMinuteForm)
	t.Run("refuses a day the calendar does not have, leap years included", refusesMissingCalendarDay)
	t.Run("accepts 29 February only in a leap year, and 1900 was not one", checksLeapDay)
	t.Run("refuses a time of day the clock does not show", refusesImpossibleTimeOfDay)
	t.Run("keeps the contract messages", checksWallClockMessages)
}

func acceptsWallClockMinuteForm(t *testing.T) {
	for _, text := range []string{"2025-12-01T14:00", "2025-12-01T00:00", "2025-12-01T23:59"} {
		if ValidateWallClockTimestamp(text) != nil {
			t.Errorf("ValidateWallClockTimestamp(%q) refused, want accepted", text)
		}
	}
}

func refusesMissingCalendarDay(t *testing.T) {
	for _, text := range []string{
		"2026-02-29T10:00",
		"2026-02-30T10:00",
		"2025-04-31T10:00",
		"2025-13-01T10:00",
		"2025-00-10T10:00",
		"2025-12-00T10:00",
	} {
		if ValidateWallClockTimestamp(text) == nil {
			t.Errorf("ValidateWallClockTimestamp(%q) accepted, want refused", text)
		}
	}
}

func checksLeapDay(t *testing.T) {
	if ValidateWallClockTimestamp("2028-02-29T10:00") != nil || ValidateWallClockTimestamp("2000-02-29T10:00") != nil {
		t.Error("leap-day timestamps should be accepted")
	}
	if ValidateWallClockTimestamp("1900-02-29T10:00") == nil {
		t.Error("1900-02-29T10:00 should be refused")
	}
}

func refusesImpossibleTimeOfDay(t *testing.T) {
	for _, text := range []string{"2025-12-01T24:00", "2025-12-01T25:00", "2025-12-01T12:60"} {
		if ValidateWallClockTimestamp(text) == nil {
			t.Errorf("ValidateWallClockTimestamp(%q) accepted, want refused", text)
		}
	}
}

func checksWallClockMessages(t *testing.T) {
	if got := ValidateWallClockTimestamp("2025-12-01 14:00"); got == nil || got.Error() != "Expected a wall-clock YYYY-MM-DDTHH:MM" {
		t.Errorf("shape error = %v, want Expected a wall-clock YYYY-MM-DDTHH:MM", got)
	}
	if got := ValidateWallClockTimestamp("2026-02-30T10:00"); got == nil || got.Error() != "Expected a date and a time of day that exist" {
		t.Errorf("value error = %v, want Expected a date and a time of day that exist", got)
	}
}

func TestLocalDateString(t *testing.T) {
	accepts := func(text string) bool { return ValidateLocalDateString(text) == nil }

	t.Run("accepts a real day and refuses an impossible one", func(t *testing.T) {
		if !accepts("2025-12-02") {
			t.Error("2025-12-02 should be accepted")
		}
		if accepts("2026-02-30") || accepts("2026-02-29") {
			t.Error("impossible dates should be refused")
		}
	})

	t.Run("keeps the contract messages", func(t *testing.T) {
		if got := ValidateLocalDateString("2025-1-02"); got == nil || got.Error() != "Expected YYYY-MM-DD" {
			t.Errorf("shape error = %v, want Expected YYYY-MM-DD", got)
		}
		if got := ValidateLocalDateString("2026-02-30"); got == nil || got.Error() != "Expected a day that exists" {
			t.Errorf("value error = %v, want Expected a day that exists", got)
		}
	})
}

func TestAPITimestamp(t *testing.T) {
	accepts := func(text string) bool { return ValidateAPITimestamp(text) == nil }

	t.Run("accepts a timestamp with seconds, and a fraction a stored value kept", func(t *testing.T) {
		if !accepts("2025-12-01T14:00:00") || !accepts("2026-12-01T15:36:37.527185") {
			t.Error("valid API timestamps should be accepted")
		}
	})

	t.Run("refuses an imprecise or impossible value", func(t *testing.T) {
		for _, text := range []string{"2025-12-01T14:00", "2026-02-30T10:00:00", "2025-12-01T25:00:00"} {
			if accepts(text) {
				t.Errorf("ValidateAPITimestamp(%q) accepted, want refused", text)
			}
		}
	})

	t.Run("keeps the contract messages", func(t *testing.T) {
		if got := ValidateAPITimestamp("2025-12-01T14:00"); got == nil || got.Error() != "Expected a wall-clock YYYY-MM-DDTHH:MM:SS" {
			t.Errorf("shape error = %v, want Expected a wall-clock YYYY-MM-DDTHH:MM:SS", got)
		}
	})
}

func TestSlotTime(t *testing.T) {
	if err := ValidateSlotTime("22:30"); err != nil {
		t.Errorf("22:30 refused: %v", err)
	}
	if err := ValidateSlotTime("8:00"); err == nil || err.Error() != "Expected HH:mm" {
		t.Errorf("8:00 error = %v", err)
	}
}

func TestDecimalStringAndTimeOfDay(t *testing.T) {
	if err := ValidateDecimalString("1.00"); err != nil {
		t.Errorf("1.00 refused: %v", err)
	}
	if err := ValidateDecimalString("1"); err == nil || err.Error() != "Expected an exact decimal, such as 1.00" {
		t.Errorf("1 error = %v", err)
	}
	if err := ValidateTimeOfDay("09:00:00"); err != nil {
		t.Errorf("09:00:00 refused: %v", err)
	}
	if err := ValidateTimeOfDay("09:00"); err == nil || err.Error() != "Expected HH:MM:SS" {
		t.Errorf("09:00 error = %v", err)
	}
}
