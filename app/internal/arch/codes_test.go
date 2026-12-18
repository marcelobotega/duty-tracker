package arch

import (
	"errors"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func TestEveryRefusalCodeIsEnumeratedInContract(t *testing.T) {
	refusals := []struct {
		name string
		err  error
	}{
		{"ProfileAlreadyExistsError", domain.NewProfileAlreadyExistsError()},
		{"ProfileNotFoundError", domain.NewProfileNotFoundError()},
		{"InvalidProfileError", domain.NewInvalidProfileError("invalid")},
		{"InvalidHourlyRateError", domain.NewInvalidHourlyRateError()},
		{"InvalidStandbyPercentageError", domain.NewInvalidStandbyPercentageError("invalid")},
		{"InvalidOnCallPeriodError", domain.NewInvalidOnCallPeriodError("invalid")},
		{"OnCallPeriodNotFoundError", domain.NewOnCallPeriodNotFoundError(1)},
		{"OnCallPeriodOverlapError", domain.NewOnCallPeriodOverlapError()},
		{"InvalidPaginationError", domain.NewInvalidPaginationError("invalid")},
		{"InvalidIncidentError", domain.NewInvalidIncidentError("invalid")},
		{"IncidentNotFoundError", domain.NewIncidentNotFoundError(1)},
		{"IncidentOverlapError", domain.NewIncidentOverlapError()},
		{"IncidentDuringWorkingHoursError", domain.NewIncidentDuringWorkingHoursError()},
		{"HolidayAlreadyRegisteredError", domain.NewHolidayAlreadyRegisteredError()},
		{"HolidayDateOutOfPeriodError", domain.NewHolidayDateOutOfPeriodError("invalid")},
		{"HolidayNotFoundError", domain.NewHolidayNotFoundError("invalid")},
		{"InvalidCompensationRateError", domain.NewInvalidCompensationRateError("invalid")},
		{"DuplicateCompensationRateError", domain.NewDuplicateCompensationRateError("invalid")},
		{"CompensationRateNotFoundError", domain.NewCompensationRateNotFoundError("invalid")},
		{"ProtectedCompensationRateError", domain.NewProtectedCompensationRateError(1)},
		{"CalendarFeedNotConfiguredError", domain.NewCalendarFeedNotConfiguredError()},
		{"InvalidCalendarFeedURL", domain.NewInvalidCalendarFeedURL("invalid")},
		{"CalendarFeedAuthenticationError", domain.NewCalendarFeedAuthenticationError()},
		{"CalendarFeedFetchError", domain.NewCalendarFeedFetchError("invalid")},
		{"CalendarFeedParseError", domain.NewCalendarFeedParseError("invalid")},
	}

	enumerated := make(map[contract.ErrorCode]bool, len(contract.ErrorCodes))
	for _, code := range contract.ErrorCodes {
		enumerated[code] = true
	}
	if len(enumerated) != len(contract.ErrorCodes) {
		t.Fatal("contract.ErrorCodes contains duplicates")
	}

	claimed := make(map[contract.ErrorCode]bool, len(refusals))
	for _, refusal := range refusals {
		var appErr *domain.AppError
		if !errors.As(refusal.err, &appErr) {
			t.Fatalf("%s is not a domain.AppError", refusal.name)
		}
		code := contract.ErrorCode(appErr.Code)
		if !enumerated[code] {
			t.Errorf("%s code %q is not enumerated in contract.ErrorCodes", refusal.name, appErr.Code)
		}
		if claimed[code] {
			t.Errorf("two refusal constructors claim code %q", appErr.Code)
		}
		claimed[code] = true
	}

	boundary := map[contract.ErrorCode]bool{
		contract.CodeValidationFailed: true,
		contract.CodeInternal:         true,
	}
	for _, code := range contract.ErrorCodes {
		if !boundary[code] && !claimed[code] {
			t.Errorf("contract code %q has no refusal constructor", code)
		}
	}
}
