package domain

import (
	"encoding/json"
	"errors"
	"testing"
)

type errorCase struct {
	err     error
	code    string
	message string
}

func errorCases() []errorCase {
	return []errorCase{
		{NewProfileAlreadyExistsError(), "PROFILE_ALREADY_EXISTS", "An engineer profile already exists"},
		{NewProfileAlreadyExistsError("An engineer profile already exists"), "PROFILE_ALREADY_EXISTS", "An engineer profile already exists"},
		{NewProfileNotFoundError(), "PROFILE_MISSING", "No engineer profile found to delete"},
		{NewProfileNotFoundError("EngineerProfile not found"), "PROFILE_MISSING", "EngineerProfile not found"},
		{NewInvalidProfileError("At least one working day must be specified"), "INVALID_PROFILE", "At least one working day must be specified"},
		{NewInvalidHourlyRateError(), "INVALID_HOURLY_RATE", "Hourly rate must be greater than 1"},
		{NewInvalidStandbyPercentageError("must be between 0 and 100"), "INVALID_STANDBY_PERCENTAGE", "must be between 0 and 100"},
		{NewInvalidOnCallPeriodError("endDateTime must be after startDateTime"), "INVALID_ON_CALL_PERIOD", "endDateTime must be after startDateTime"},
		{NewOnCallPeriodNotFoundError(7), "ON_CALL_PERIOD_MISSING", "On-call period not found: 7"},
		{NewOnCallPeriodOverlapError(), "ON_CALL_PERIOD_OVERLAP", "The requested period overlaps with an existing on-call period."},
		{NewInvalidPaginationError("Page size must be at least 1."), "INVALID_PAGINATION", "Page size must be at least 1."},
		{NewInvalidIncidentError("name is required"), "INVALID_INCIDENT", "name is required"},
		{NewIncidentNotFoundError(12), "INCIDENT_MISSING", "Incident not found: 12"},
		{NewIncidentOverlapError(), "INCIDENT_OVERLAP", "Incident overlaps with an existing incident in the same on-call period"},
		{NewIncidentDuringWorkingHoursError(), "INCIDENT_DURING_WORKING_HOURS", "All hours fall within working hours"},
		{NewHolidayAlreadyRegisteredError(), "HOLIDAY_ALREADY_REGISTERED", "Holiday already registered for this date"},
		{NewHolidayNotFoundError("Holiday not found: 2026-12-05"), "HOLIDAY_MISSING", "Holiday not found: 2026-12-05"},
		{
			NewHolidayDateOutOfPeriodError("Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08"),
			"HOLIDAY_DATE_OUT_OF_PERIOD",
			"Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08",
		},
		{NewInvalidCompensationRateError("overtimeDayType is required"), "INVALID_COMPENSATION_RATE", "overtimeDayType is required"},
		{NewDuplicateCompensationRateError("rate already exists"), "DUPLICATE_COMPENSATION_RATE", "rate already exists"},
		{NewCompensationRateNotFoundError("No compensation rate found for: OVERTIME_BASE"), "COMPENSATION_RATE_MISSING", "No compensation rate found for: OVERTIME_BASE"},
		{
			NewProtectedCompensationRateError(3),
			"PROTECTED_COMPENSATION_RATE",
			"Compensation rate 3 is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted",
		},
		{NewCalendarFeedNotConfiguredError(), "CALENDAR_FEED_NOT_CONFIGURED", "No calendar feed URL is configured in the engineer profile"},
		{NewInvalidCalendarFeedURL("Calendar feed URL must use HTTPS"), "INVALID_CALENDAR_FEED_URL", "Calendar feed URL must use HTTPS"},
		{
			NewCalendarFeedAuthenticationError(),
			"CALENDAR_FEED_AUTHENTICATION",
			"The calendar feed URL was rejected by the upstream server. Please check the URL in your profile.",
		},
		{NewCalendarFeedFetchError("Calendar feed upstream returned HTTP 500"), "CALENDAR_FEED_FETCH", "Calendar feed upstream returned HTTP 500"},
		{NewCalendarFeedParseError("Failed to parse calendar feed: bad VEVENT"), "CALENDAR_FEED_PARSE", "Failed to parse calendar feed: bad VEVENT"},
	}
}

func TestDomainErrors(t *testing.T) {
	for _, tc := range errorCases() {
		t.Run(tc.code+": "+tc.message, func(t *testing.T) {
			assertDomainError(t, tc)
		})
	}

	t.Run("keeps the protected rate id it exposes", keepsProtectedRateID)
	t.Run("keeps the cause a parse failure carries", keepsParseCause)
	t.Run("wraps field issues on input refusals", wrapsFieldIssues)
	t.Run("serialises the wire shape {code, message, details} without the cause", serialisesWireShape)
	t.Run("wraps validation issues as VALIDATION_FAILED", wrapsValidationIssues)
}

func assertDomainError(t *testing.T, tc errorCase) {
	t.Helper()

	var appErr *AppError
	if !errors.As(tc.err, &appErr) {
		t.Fatalf("%T is not an AppError", tc.err)
	}
	if appErr.Code != tc.code {
		t.Errorf("Code = %q, want %q", appErr.Code, tc.code)
	}
	if appErr.Message != tc.message {
		t.Errorf("Message = %q, want %q", appErr.Message, tc.message)
	}
	if tc.err.Error() != tc.message {
		t.Errorf("Error() = %q, want %q", tc.err.Error(), tc.message)
	}
}

func keepsProtectedRateID(t *testing.T) {
	err := NewProtectedCompensationRateError(3)
	if err.CompensationRateID != 3 {
		t.Errorf("CompensationRateID = %d, want 3", err.CompensationRateID)
	}
}

func keepsParseCause(t *testing.T) {
	cause := errors.New("unexpected end of file")
	err := NewCalendarFeedParseError("Failed to parse calendar feed", cause)
	if !errors.Is(err, cause) {
		t.Errorf("errors.Is(err, cause) = false")
	}
	if err.Cause != cause {
		t.Errorf("Cause = %v, want %v", err.Cause, cause)
	}
}

func wrapsFieldIssues(t *testing.T) {
	err := NewInvalidProfileError("At least one working day must be specified", "workingDays")
	if len(err.Details) != 1 || err.Details[0].Field != "workingDays" ||
		err.Details[0].Message != "At least one working day must be specified" {
		t.Errorf("Details = %+v", err.Details)
	}

	rateErr := NewInvalidHourlyRateError("", "hourlyRate")
	if rateErr.Message != "Hourly rate must be greater than 1" ||
		len(rateErr.Details) != 1 || rateErr.Details[0].Field != "hourlyRate" ||
		rateErr.Details[0].Message != rateErr.Message {
		t.Errorf("hourly rate error = %+v", rateErr)
	}

	details := []FieldIssue{{Field: "holidays.1.date", Message: "outside"}}
	holidayErr := NewHolidayDateOutOfPeriodError("outside", details...)
	if len(holidayErr.Details) != 1 || holidayErr.Details[0].Field != "holidays.1.date" {
		t.Errorf("Details = %+v", holidayErr.Details)
	}
}

func serialisesWireShape(t *testing.T) {
	issues := []FieldIssue{{Field: "workingDays", Message: "required"}}
	err := NewInvalidProfileError("required", "workingDays")
	err.Details = issues
	payload, marshalErr := json.Marshal(err)
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	if got := string(payload); got != `{"code":"INVALID_PROFILE","message":"required","details":[{"field":"workingDays","message":"required"}]}` {
		t.Errorf("json = %s", got)
	}

	plain := NewOnCallPeriodOverlapError()
	payload, marshalErr = json.Marshal(plain)
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	if got := string(payload); got != `{"code":"ON_CALL_PERIOD_OVERLAP","message":"The requested period overlaps with an existing on-call period."}` {
		t.Errorf("json = %s", got)
	}
}

func wrapsValidationIssues(t *testing.T) {
	issue := FieldIssue{Field: "startDateTime", Message: "Expected a wall-clock YYYY-MM-DDTHH:MM"}
	err := NewValidationError(issue)
	if err.Code != "VALIDATION_FAILED" || err.Message != "The request did not pass validation." {
		t.Errorf("validation error = %+v", err)
	}
	if len(err.Details) != 1 || err.Details[0] != issue {
		t.Errorf("Details = %+v", err.Details)
	}
}
