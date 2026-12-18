package domain

import (
	"errors"
	"testing"
)

func incidentRefusal(t *testing.T, err error) *AppError {
	t.Helper()
	if err == nil {
		t.Fatal("err = nil, want *AppError")
	}
	var appErr *AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *AppError", err, err)
	}
	return appErr
}

func testPeriodWindow(t *testing.T) PeriodWindow {
	t.Helper()
	return PeriodWindow{
		StartDateTime: mustDateTime(t, "2025-12-01T00:00"),
		EndDateTime:   mustDateTime(t, "2025-12-02T00:00"),
	}
}

func incidentWindow(t *testing.T, start, end, name string) IncidentWindow {
	t.Helper()
	return IncidentWindow{
		Name:          name,
		StartDateTime: mustDateTime(t, start),
		EndDateTime:   mustDateTime(t, end),
	}
}

func TestValidateIncidentFields(t *testing.T) {
	inPeriod := incidentWindow(t, "2025-12-01T10:00", "2025-12-01T12:00", "INC-1981 Users cannot order picanha")

	t.Run("accepts an incident wholly inside working hours, which is a calculation-time refusal", func(t *testing.T) {
		if err := ValidateIncidentFields(inPeriod); err != nil {
			t.Fatalf("ValidateIncidentFields: %v", err)
		}
	})

	t.Run("requires a name that is not blank", func(t *testing.T) {
		for _, name := range []string{"", "   "} {
			refusal := incidentRefusal(t, ValidateIncidentFields(
				incidentWindow(t, "2025-12-01T10:00", "2025-12-01T12:00", name),
			))
			if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "name is required" {
				t.Errorf("refusal = %+v, want name is required", refusal)
			}
		}
	})

	t.Run("accepts a window in the future: there is no future rule", func(t *testing.T) {
		if err := ValidateIncidentFields(
			incidentWindow(t, "2026-01-05T14:01", "2026-01-06T15:00", "Future"),
		); err != nil {
			t.Fatalf("ValidateIncidentFields: %v", err)
		}
	})

	t.Run("refuses an end that does not come after the start", func(t *testing.T) {
		for _, end := range []string{"2025-12-01T12:00", "2025-12-01T11:00"} {
			refusal := incidentRefusal(t, ValidateIncidentFields(
				incidentWindow(t, "2025-12-01T12:00", end, "INC-1"),
			))
			if refusal.Code != "INVALID_INCIDENT" ||
				refusal.Message != "Incident endDateTime must be at least 1 minute after startDateTime" {
				t.Errorf("end %s refusal = %+v", end, refusal)
			}
		}
	})
}

func TestValidateIncidentWindow(t *testing.T) {
	period := testPeriodWindow(t)

	t.Run("accepts a window that sits on either edge of the period", func(t *testing.T) {
		if err := ValidateIncidentWindow(
			mustDateTime(t, "2025-12-01T00:00"),
			mustDateTime(t, "2025-12-02T00:00"),
			period,
		); err != nil {
			t.Fatalf("ValidateIncidentWindow: %v", err)
		}
	})

	t.Run("refuses a start before or after the period", func(t *testing.T) {
		for _, start := range []string{"2025-11-30T23:59", "2025-12-02T00:01"} {
			refusal := incidentRefusal(t, ValidateIncidentWindow(
				mustDateTime(t, start),
				mustDateTime(t, "2025-12-02T00:00"),
				period,
			))
			if refusal.Code != "INVALID_INCIDENT" ||
				refusal.Message != "Incident startDateTime must be within the on-call period" {
				t.Errorf("start %s refusal = %+v", start, refusal)
			}
		}
	})

	t.Run("refuses an end before or after the period", func(t *testing.T) {
		for _, end := range []string{"2025-11-30T23:59", "2025-12-02T00:01"} {
			refusal := incidentRefusal(t, ValidateIncidentWindow(
				mustDateTime(t, "2025-12-01T00:00"),
				mustDateTime(t, end),
				period,
			))
			if refusal.Code != "INVALID_INCIDENT" ||
				refusal.Message != "Incident endDateTime must be within the on-call period" {
				t.Errorf("end %s refusal = %+v", end, refusal)
			}
		}
	})

	t.Run("answers the start rule first when both ends are outside", func(t *testing.T) {
		refusal := incidentRefusal(t, ValidateIncidentWindow(
			mustDateTime(t, "2025-11-30T00:00"),
			mustDateTime(t, "2025-12-03T00:00"),
			period,
		))
		if refusal.Message != "Incident startDateTime must be within the on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("accepts a future window that lies inside a scheduled period", func(t *testing.T) {
		futurePeriod := PeriodWindow{
			StartDateTime: mustDateTime(t, "2026-01-05T14:00"),
			EndDateTime:   mustDateTime(t, "2026-01-12T14:00"),
		}
		if err := ValidateIncidentWindow(
			mustDateTime(t, "2026-01-06T09:00"),
			mustDateTime(t, "2026-01-08T17:00"),
			futurePeriod,
		); err != nil {
			t.Fatalf("ValidateIncidentWindow: %v", err)
		}
	})
}

func TestRequirePositiveIncidentID(t *testing.T) {
	t.Run("accepts a positive id", func(t *testing.T) {
		if err := RequirePositiveIncidentID(1); err != nil {
			t.Fatalf("RequirePositiveIncidentID(1): %v", err)
		}
	})

	t.Run("refuses zero and negative ids with the app message", func(t *testing.T) {
		for _, id := range []int{0, -3} {
			refusal := incidentRefusal(t, RequirePositiveIncidentID(id))
			if refusal.Code != "INVALID_INCIDENT" ||
				refusal.Message != "Incident id must be a positive number" {
				t.Errorf("id %d refusal = %+v", id, refusal)
			}
		}
	})
}
