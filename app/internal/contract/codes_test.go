package contract

import "testing"

func TestErrorCodes(t *testing.T) {
	want := []ErrorCode{
		"VALIDATION_FAILED",
		"INTERNAL",
		"PROFILE_MISSING",
		"PROFILE_ALREADY_EXISTS",
		"INVALID_PROFILE",
		"INVALID_HOURLY_RATE",
		"INVALID_STANDBY_PERCENTAGE",
		"INVALID_ON_CALL_PERIOD",
		"ON_CALL_PERIOD_MISSING",
		"ON_CALL_PERIOD_OVERLAP",
		"INVALID_PAGINATION",
		"INVALID_INCIDENT",
		"INCIDENT_MISSING",
		"INCIDENT_OVERLAP",
		"INCIDENT_DURING_WORKING_HOURS",
		"HOLIDAY_ALREADY_REGISTERED",
		"HOLIDAY_MISSING",
		"HOLIDAY_DATE_OUT_OF_PERIOD",
		"INVALID_COMPENSATION_RATE",
		"DUPLICATE_COMPENSATION_RATE",
		"COMPENSATION_RATE_MISSING",
		"PROTECTED_COMPENSATION_RATE",
		"CALENDAR_FEED_NOT_CONFIGURED",
		"INVALID_CALENDAR_FEED_URL",
		"CALENDAR_FEED_AUTHENTICATION",
		"CALENDAR_FEED_FETCH",
		"CALENDAR_FEED_PARSE",
	}

	if len(ErrorCodes) != len(want) {
		t.Fatalf("ErrorCodes has %d entries, want %d", len(ErrorCodes), len(want))
	}

	seen := make(map[ErrorCode]bool, len(ErrorCodes))
	for i, code := range ErrorCodes {
		if code != want[i] {
			t.Errorf("ErrorCodes[%d] = %q, want %q", i, code, want[i])
		}
		if seen[code] {
			t.Errorf("duplicate error code %q", code)
		}
		seen[code] = true
	}

	if len(DaysOfWeek) != 7 || DaysOfWeek[0] != DayMonday || DaysOfWeek[6] != DaySunday {
		t.Errorf("DaysOfWeek = %v, want Monday..Sunday", DaysOfWeek)
	}
}
