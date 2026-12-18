package domain

import (
	"errors"
	"reflect"
	"testing"
)

func rateInput() RateInput {
	return RateInput{
		OvertimeDayType: stringPtr("WEEKDAY"),
		Label:           "Weekday 22:30-22:45",
		TimeFrom:        stringPtr("22:30"),
		TimeTo:          stringPtr("22:45"),
		Percentage:      "62.5",
	}
}

func rateRefusal(t *testing.T, err error) *AppError {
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

func TestCompensationRateRules(t *testing.T) {
	t.Run("answers a slot in the boundary's minutes and a percentage at the column's scale", validatesRateInput)
	t.Run("refuses a missing overtimeDayType first, with the app message", refusesMissingDayType)
	t.Run("refuses a payload without both slot boundaries", refusesMissingSlotBoundaries)
	t.Run("rounds a percentage at NUMERIC(10,4), so a create answers the column's value", roundsPercentage)
	t.Run("refuses a percentage the column could not hold, measured after rounding", refusesOversizedPercentage)
	t.Run("refuses a negative percentage, the update validator's one field rule", refusesNegativePercentage)
	t.Run("keeps one slot in two spellings: the column's seconds and the boundary's minutes", keepsSlotSpellings)
	t.Run("compares slots as times, not as text", comparesSlotsAsTimes)
	t.Run("writes the duplicate message the app exception carried", writesDuplicateMessage)
}

func validatesRateInput(t *testing.T) {
	got, err := ValidateRateInput(rateInput())
	if err != nil {
		t.Fatalf("ValidateRateInput: %v", err)
	}
	want := ValidatedRateInput{
		OvertimeDayType: "WEEKDAY",
		Label:           "Weekday 22:30-22:45",
		TimeFrom:        "22:30",
		TimeTo:          "22:45",
		Percentage:      "62.5000",
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got = %+v, want %+v", got, want)
	}
}

func refusesMissingDayType(t *testing.T) {
	input := rateInput()
	input.OvertimeDayType = nil
	_, err := ValidateRateInput(input)
	refusal := rateRefusal(t, err)
	if refusal.Code != "INVALID_COMPENSATION_RATE" ||
		refusal.Message != "overtimeDayType is required" ||
		!reflect.DeepEqual(refusal.Details, []FieldIssue{{
			Field:   "overtimeDayType",
			Message: "overtimeDayType is required",
		}}) {
		t.Errorf("refusal = %+v", refusal)
	}
}

func refusesMissingSlotBoundaries(t *testing.T) {
	input := rateInput()
	input.TimeTo = nil
	_, err := ValidateRateInput(input)
	refusal := rateRefusal(t, err)
	if refusal.Message != "timeFrom and timeTo are required" ||
		!reflect.DeepEqual(refusal.Details, []FieldIssue{{
			Field:   "timeFrom",
			Message: "timeFrom and timeTo are required",
		}}) {
		t.Errorf("refusal = %+v", refusal)
	}
}

func roundsPercentage(t *testing.T) {
	cases := map[string]string{
		"62.5":     "62.5000",
		"62.12345": "62.1235",
		"0":        "0.0000",
	}
	for input, want := range cases {
		got, err := RatePercentage(input)
		if err != nil {
			t.Fatalf("RatePercentage(%q): %v", input, err)
		}
		if got != want {
			t.Errorf("RatePercentage(%q) = %q, want %q", input, got, want)
		}
	}
}

func refusesOversizedPercentage(t *testing.T) {
	got, err := RatePercentage("999999.9999")
	if err != nil || got != "999999.9999" {
		t.Fatalf("RatePercentage(999999.9999) = (%q, %v), want 999999.9999", got, err)
	}

	_, err = RatePercentage("999999.99995")
	refusal := rateRefusal(t, err)
	if refusal.Message != "percentage must be less than 1000000" ||
		!reflect.DeepEqual(refusal.Details, []FieldIssue{{
			Field:   "percentage",
			Message: "percentage must be less than 1000000",
		}}) {
		t.Errorf("refusal = %+v", refusal)
	}

	_, err = RatePercentage("1000000")
	if refusal := rateRefusal(t, err); refusal.Code != "INVALID_COMPENSATION_RATE" {
		t.Errorf("code = %q, want INVALID_COMPENSATION_RATE", refusal.Code)
	}
}

func refusesNegativePercentage(t *testing.T) {
	_, err := ValidateRatePercentage("-0.0001")
	refusal := rateRefusal(t, err)
	if refusal.Code != "INVALID_COMPENSATION_RATE" ||
		refusal.Message != "percentage must be >= 0" ||
		!reflect.DeepEqual(refusal.Details, []FieldIssue{{
			Field:   "percentage",
			Message: "percentage must be >= 0",
		}}) {
		t.Errorf("refusal = %+v", refusal)
	}

	got, err := ValidateRatePercentage("0.0000")
	if err != nil || got != "0.0000" {
		t.Errorf("ValidateRatePercentage(0.0000) = (%q, %v), want 0.0000", got, err)
	}
}

func keepsSlotSpellings(t *testing.T) {
	stored, err := StoredSlot("22:30")
	if err != nil || stored != "22:30:00" {
		t.Errorf("StoredSlot(22:30) = (%q, %v), want 22:30:00", stored, err)
	}
	boundary, err := BoundarySlot("22:30:00")
	if err != nil || boundary != "22:30" {
		t.Errorf("BoundarySlot(22:30:00) = (%q, %v), want 22:30", boundary, err)
	}
}

func comparesSlotsAsTimes(t *testing.T) {
	storedFrom, storedTo := "18:00:00", "19:00:00"
	same, err := IsSameSlot(&storedFrom, &storedTo, "18:00", "19:00")
	if err != nil || !same {
		t.Errorf("same slot = (%v, %v), want true", same, err)
	}
	different, err := IsSameSlot(&storedFrom, &storedTo, "18:30", "19:00")
	if err != nil || different {
		t.Errorf("different slot = (%v, %v), want false", different, err)
	}
	nullSlots, err := IsSameSlot(nil, nil, "18:00", "19:00")
	if err != nil || nullSlots {
		t.Errorf("null slots = (%v, %v), want false", nullSlots, err)
	}
}

func writesDuplicateMessage(t *testing.T) {
	refusal, err := DuplicateRateError("WEEKDAY", "18:00", "19:00")
	if err != nil {
		t.Fatal(err)
	}
	if refusal.Message != "An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=18:00 timeTo=19:00" {
		t.Errorf("message = %q", refusal.Message)
	}
	if refusal.Code != "DUPLICATE_COMPENSATION_RATE" {
		t.Errorf("code = %q", refusal.Code)
	}
}
