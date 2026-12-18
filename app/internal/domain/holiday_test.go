package domain

import (
	"errors"
	"reflect"
	"testing"
)

func holidayRange(t *testing.T) HolidayRange {
	t.Helper()
	return HolidayRange{Start: mustDate(t, "2025-12-01"), End: mustDate(t, "2025-12-08")}
}

func holidayRefusal(t *testing.T, err error) *AppError {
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

func TestValidateHolidays(t *testing.T) {
	periodRange := holidayRange(t)
	holiday := func(date, name string) HolidayInput { return HolidayInput{Date: date, Name: name} }

	t.Run("accepts both handover days and everything between them", func(t *testing.T) {
		err := ValidateHolidays([]HolidayInput{
			holiday("2025-12-01", "Company day"),
			holiday("2025-12-04", "Company day"),
			holiday("2025-12-08", "Company day"),
		}, periodRange)
		if err != nil {
			t.Fatalf("ValidateHolidays: %v", err)
		}
	})

	t.Run("accepts an empty set, which is how a screen clears the holidays", func(t *testing.T) {
		if err := ValidateHolidays([]HolidayInput{}, periodRange); err != nil {
			t.Fatalf("ValidateHolidays([]): %v", err)
		}
	})

	t.Run("refuses every date outside the period, naming the row in the field path", func(t *testing.T) {
		err := ValidateHolidays([]HolidayInput{
			holiday("2025-11-30", "Company day"),
			holiday("2025-12-04", "Company day"),
			holiday("2025-12-09", "Company day"),
		}, periodRange)
		refusal := holidayRefusal(t, err)
		message := "Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08"
		if refusal.Code != "HOLIDAY_DATE_OUT_OF_PERIOD" || refusal.Message != message ||
			!reflect.DeepEqual(refusal.Details, []FieldIssue{
				{Field: "holidays.0.date", Message: message},
				{Field: "holidays.2.date", Message: message},
			}) {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a repeated date at the row that repeats it, with the app message", func(t *testing.T) {
		err := ValidateHolidays([]HolidayInput{
			holiday("2025-12-02", "First"),
			holiday("2025-12-04", "Company day"),
			holiday("2025-12-02", "Again"),
		}, periodRange)
		refusal := holidayRefusal(t, err)
		if refusal.Code != "HOLIDAY_ALREADY_REGISTERED" ||
			refusal.Message != "Holiday already registered for this date" ||
			!reflect.DeepEqual(refusal.Details, []FieldIssue{{
				Field:   "holidays.2.date",
				Message: "Holiday already registered for this date",
			}}) {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("checks the range before the repeats, so a row that is both answers the range", func(t *testing.T) {
		err := ValidateHolidays([]HolidayInput{
			holiday("2025-12-20", "Company day"),
			holiday("2025-12-20", "Company day"),
		}, periodRange)
		if refusal := holidayRefusal(t, err); refusal.Code != "HOLIDAY_DATE_OUT_OF_PERIOD" {
			t.Errorf("code = %q, want HOLIDAY_DATE_OUT_OF_PERIOD", refusal.Code)
		}
	})
}
