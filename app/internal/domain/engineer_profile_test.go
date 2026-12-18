package domain

import (
	"errors"
	"reflect"
	"testing"
)

func stringPtr(value string) *string { return &value }

func validProfileInput() ProfileInput {
	return ProfileInput{
		WorkingDays:   []DayOfWeek{Monday},
		WorkStartTime: stringPtr("09:00:00"),
		WorkEndTime:   stringPtr("17:00:00"),
	}
}

func resolveProfile(t *testing.T, input ProfileInput, existing *ProfileValues) ProfileValues {
	t.Helper()

	validated, err := ValidateProfileInput(input)
	if err != nil {
		t.Fatalf("ValidateProfileInput: %v", err)
	}
	values, err := ResolveProfileValues(validated, existing)
	if err != nil {
		t.Fatalf("ResolveProfileValues: %v", err)
	}

	return values
}

func profileRefusal(t *testing.T, input ProfileInput) *AppError {
	t.Helper()

	_, err := ValidateProfileInput(input)
	if err == nil {
		t.Fatalf("%+v was accepted, but the validator refused it", input)
	}
	var appErr *AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *AppError", err, err)
	}

	return appErr
}

func TestEngineerProfileRules(t *testing.T) {
	t.Run("applies the app defaults to a create that omits rate and percentages", appliesProfileDefaults)
	t.Run("keeps the scale the columns keep: two decimals of money, five of a percentage", keepsColumnScales)
	t.Run("falls back to the existing row for each value an update omits, and keeps them at their scale", fallsBackToExistingValues)
	t.Run("trims a feed URL, clears a blank one, and keeps the stored one when the request omits it", handlesProfileFeedURL)
	t.Run("reads the work window as times of day and refuses one that does not advance", readsWorkWindow)
	t.Run("reports the first fault in the validators' order", reportsFirstProfileFault)
	t.Run("refuses a rate of one and a percentage under the floor, each naming its field", refusesRateOneAndUnderFloor)
}

func appliesProfileDefaults(t *testing.T) {
	got := resolveProfile(t, validProfileInput(), nil)
	want := ProfileValues{
		WorkingDays:                           []DayOfWeek{Monday},
		WorkStartTime:                         "09:00:00",
		WorkEndTime:                           "17:00:00",
		HourlyRate:                            "1.00",
		StandbyWeekdaySaturdayPercentage:      "0.06700",
		StandbyWeekdaySundayHolidayPercentage: "0.08400",
		CalendarFeedURL:                       nil,
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got = %+v, want %+v", got, want)
	}
}

func keepsColumnScales(t *testing.T) {
	input := validProfileInput()
	input.HourlyRate = stringPtr("42.567")
	input.StandbyWeekdaySaturdayPercentage = stringPtr("0.0666666")
	input.StandbyWeekdaySundayHolidayPercentage = stringPtr("0.09")

	got := resolveProfile(t, input, nil)
	if got.HourlyRate != "42.57" || got.StandbyWeekdaySaturdayPercentage != "0.06667" ||
		got.StandbyWeekdaySundayHolidayPercentage != "0.09000" {
		t.Errorf("got = %+v", got)
	}
}

func fallsBackToExistingValues(t *testing.T) {
	existingInput := validProfileInput()
	existingInput.HourlyRate = stringPtr("50.00")
	existingInput.StandbyWeekdaySaturdayPercentage = stringPtr("0.07000")
	existingInput.StandbyWeekdaySundayHolidayPercentage = stringPtr("0.09000")
	existingInput.CalendarFeedURL = stringPtr("https://app.incident.io/feed/kept.ics")
	existing := resolveProfile(t, existingInput, nil)

	update := validProfileInput()
	update.WorkingDays = []DayOfWeek{Tuesday}
	got := resolveProfile(t, update, &existing)

	if !reflect.DeepEqual(got.WorkingDays, []DayOfWeek{Tuesday}) {
		t.Errorf("workingDays = %v", got.WorkingDays)
	}
	if got.HourlyRate != "50.00" || got.StandbyWeekdaySaturdayPercentage != "0.07000" ||
		got.StandbyWeekdaySundayHolidayPercentage != "0.09000" ||
		got.CalendarFeedURL == nil || *got.CalendarFeedURL != "https://app.incident.io/feed/kept.ics" {
		t.Errorf("got = %+v", got)
	}
}

func handlesProfileFeedURL(t *testing.T) {
	existingInput := validProfileInput()
	existingInput.CalendarFeedURL = stringPtr("https://app.incident.io/feed/kept.ics")
	existing := resolveProfile(t, existingInput, nil)

	trimmed := validProfileInput()
	trimmed.CalendarFeedURL = stringPtr("  https://app.incident.io/feed/new.ics ")
	if got := resolveProfile(t, trimmed, nil).CalendarFeedURL; got == nil || *got != "https://app.incident.io/feed/new.ics" {
		t.Errorf("trimmed feed = %v", got)
	}

	blank := validProfileInput()
	blank.CalendarFeedURL = stringPtr("   ")
	if got := resolveProfile(t, blank, &existing).CalendarFeedURL; got != nil {
		t.Errorf("blank feed = %q, want nil", *got)
	}

	omitted := resolveProfile(t, validProfileInput(), &existing)
	if omitted.CalendarFeedURL == nil || *omitted.CalendarFeedURL != "https://app.incident.io/feed/kept.ics" {
		t.Errorf("omitted feed = %v", omitted.CalendarFeedURL)
	}
}

func readsWorkWindow(t *testing.T) {
	short := validProfileInput()
	short.WorkStartTime = stringPtr("09:00")
	short.WorkEndTime = stringPtr("17:00")
	got := resolveProfile(t, short, nil)
	if got.WorkStartTime != "09:00:00" || got.WorkEndTime != "17:00:00" {
		t.Errorf("window = %s-%s", got.WorkStartTime, got.WorkEndTime)
	}

	seconds := validProfileInput()
	seconds.WorkStartTime = stringPtr("09:00:00")
	seconds.WorkEndTime = stringPtr("09:00:30")
	got = resolveProfile(t, seconds, nil)
	if got.WorkStartTime != "09:00:00" || got.WorkEndTime != "09:00:30" {
		t.Errorf("seconds window = %s-%s", got.WorkStartTime, got.WorkEndTime)
	}

	equal := validProfileInput()
	equal.WorkEndTime = stringPtr("09:00:00")
	if msg := profileRefusal(t, equal).Message; msg != "workEndTime must be after workStartTime" {
		t.Errorf("equal window message = %q", msg)
	}
	backwards := validProfileInput()
	backwards.WorkStartTime = stringPtr("17:00:00")
	backwards.WorkEndTime = stringPtr("09:00:00")
	if msg := profileRefusal(t, backwards).Message; msg != "workEndTime must be after workStartTime" {
		t.Errorf("backwards window message = %q", msg)
	}
	missingEnd := validProfileInput()
	missingEnd.WorkEndTime = nil
	err := profileRefusal(t, missingEnd)
	if err.Code != "INVALID_PROFILE" || len(err.Details) != 1 ||
		err.Details[0].Field != "workEndTime" ||
		err.Details[0].Message != "workEndTime must be after workStartTime" {
		t.Errorf("missing end refusal = %+v", err)
	}
}

func reportsFirstProfileFault(t *testing.T) {
	allWrong := ProfileInput{
		WorkingDays:                           []DayOfWeek{},
		WorkStartTime:                         stringPtr("17:00:00"),
		WorkEndTime:                           stringPtr("09:00:00"),
		HourlyRate:                            stringPtr("0.50"),
		StandbyWeekdaySaturdayPercentage:      stringPtr("0.0001"),
		StandbyWeekdaySundayHolidayPercentage: stringPtr("0.0001"),
		CalendarFeedURL:                       stringPtr("http://localhost/feed.ics"),
	}
	daysFixed := allWrong
	daysFixed.WorkingDays = []DayOfWeek{Monday}
	windowFixed := daysFixed
	windowFixed.WorkStartTime = stringPtr("09:00:00")
	windowFixed.WorkEndTime = stringPtr("17:00:00")
	rateFixed := windowFixed
	rateFixed.HourlyRate = stringPtr("2.00")
	percentagesFixed := rateFixed
	percentagesFixed.StandbyWeekdaySaturdayPercentage = stringPtr("0.06700")
	percentagesFixed.StandbyWeekdaySundayHolidayPercentage = stringPtr("0.08400")

	if err := profileRefusal(t, allWrong); err.Code != "INVALID_PROFILE" ||
		len(err.Details) != 1 || err.Details[0].Field != "workingDays" {
		t.Errorf("allWrong = %+v", err)
	}
	if err := profileRefusal(t, daysFixed); err.Code != "INVALID_PROFILE" ||
		len(err.Details) != 1 || err.Details[0].Field != "workEndTime" {
		t.Errorf("daysFixed = %+v", err)
	}
	if err := profileRefusal(t, windowFixed); err.Code != "INVALID_HOURLY_RATE" {
		t.Errorf("windowFixed code = %q", err.Code)
	}
	if err := profileRefusal(t, rateFixed); err.Code != "INVALID_STANDBY_PERCENTAGE" {
		t.Errorf("rateFixed code = %q", err.Code)
	}
	if err := profileRefusal(t, percentagesFixed); err.Code != "INVALID_CALENDAR_FEED_URL" {
		t.Errorf("percentagesFixed code = %q", err.Code)
	}
}

func refusesRateOneAndUnderFloor(t *testing.T) {
	rateOne := validProfileInput()
	rateOne.HourlyRate = stringPtr("1.00")
	err := profileRefusal(t, rateOne)
	if err.Code != "INVALID_HOURLY_RATE" || err.Message != "Hourly rate must be greater than 1" ||
		len(err.Details) != 1 || err.Details[0].Field != "hourlyRate" ||
		err.Details[0].Message != "Hourly rate must be greater than 1" {
		t.Errorf("rate one refusal = %+v", err)
	}

	underFloor := validProfileInput()
	underFloor.StandbyWeekdaySaturdayPercentage = stringPtr("0.0009")
	err = profileRefusal(t, underFloor)
	message := "standbyWeekdaySaturdayPercentage must be at least 0.001 when provided"
	if err.Code != "INVALID_STANDBY_PERCENTAGE" || err.Message != message ||
		len(err.Details) != 1 || err.Details[0].Field != "standbyWeekdaySaturdayPercentage" ||
		err.Details[0].Message != message {
		t.Errorf("floor refusal = %+v", err)
	}

	// 0.001 itself is allowed: the comparison is < 0.001, not <=.
	atFloor := validProfileInput()
	atFloor.StandbyWeekdaySaturdayPercentage = stringPtr("0.001")
	if got := resolveProfile(t, atFloor, nil).StandbyWeekdaySaturdayPercentage; got != "0.00100" {
		t.Errorf("at-floor percentage = %q, want 0.00100", got)
	}
}
