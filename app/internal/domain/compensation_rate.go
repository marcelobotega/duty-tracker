package domain

import (
	"fmt"

	"github.com/shopspring/decimal"
)

// CreatedRateCategory is the category assigned to every newly created allowance slot.
const CreatedRateCategory = "OVERTIME_ALLOWANCE"

// RateInput is the editable values of a create, as the boundary parsed them.
type RateInput struct {
	OvertimeDayType *string
	Label           string
	TimeFrom        *string
	TimeTo          *string
	Percentage      string
}

// ValidatedRateInput is the create request after the field rules have run: the slot is in the
// boundary's minute spelling and the percentage is at the column's four-place scale.
type ValidatedRateInput struct {
	OvertimeDayType string
	Label           string
	TimeFrom        string
	TimeTo          string
	Percentage      string
}

// maxRatePercentage is the largest value NUMERIC(10,4) can hold: ten digits, four after the point.
var maxRatePercentage = decimal.NewFromInt(1_000_000)

// ValidateRateInput validates a new rate, checking required fields first.
func ValidateRateInput(input RateInput) (ValidatedRateInput, error) {
	if input.OvertimeDayType == nil {
		return ValidatedRateInput{}, NewInvalidCompensationRateError(
			"overtimeDayType is required",
			"overtimeDayType",
		)
	}

	if input.TimeFrom == nil || input.TimeTo == nil {
		return ValidatedRateInput{}, NewInvalidCompensationRateError(
			"timeFrom and timeTo are required",
			"timeFrom",
		)
	}

	timeFrom, err := BoundarySlot(*input.TimeFrom)
	if err != nil {
		return ValidatedRateInput{}, err
	}
	timeTo, err := BoundarySlot(*input.TimeTo)
	if err != nil {
		return ValidatedRateInput{}, err
	}
	percentage, err := RatePercentage(input.Percentage)
	if err != nil {
		return ValidatedRateInput{}, err
	}

	return ValidatedRateInput{
		OvertimeDayType: *input.OvertimeDayType,
		Label:           input.Label,
		TimeFrom:        timeFrom,
		TimeTo:          timeTo,
		Percentage:      percentage,
	}, nil
}

// ValidateRatePercentage refuses a negative percentage, then rounds it to four decimal places.
// The boundary's exact-decimal rule refuses a sign as well, so this also protects callers inside
// the app.
func ValidateRatePercentage(text string) (string, error) {
	value, err := FromStored(text)
	if err != nil {
		return "", err
	}
	if value.IsNegative() {
		return "", NewInvalidCompensationRateError("percentage must be >= 0", "percentage")
	}

	return RatePercentage(text)
}

// RatePercentage rounds a percentage to four decimal places and enforces the supported range of
// less than one million. The range check runs on the rounded value, because 999999.99995 rounds
// to one million and is therefore out of range.
func RatePercentage(text string) (string, error) {
	value, err := FromStored(text)
	if err != nil {
		return "", err
	}
	rounded := RoundRatePercentage(value)

	if rounded.Abs().GreaterThanOrEqual(maxRatePercentage) {
		return "", NewInvalidCompensationRateError(
			"percentage must be less than 1000000",
			"percentage",
		)
	}

	return Format(rounded, RatePercentageScale), nil
}

// StoredSlot is a slot in the text the column holds: '22:30' becomes '22:30:00'.
func StoredSlot(text string) (string, error) {
	parsed, err := ParseLocalTime(text)
	if err != nil {
		return "", err
	}

	return FormatLocalTimeWithSeconds(parsed), nil
}

// BoundarySlot is a slot in the text the boundary carries: the column's '22:30:00' and a
// request's '22:30' both become '22:30', the boundary's minute-precision form.
func BoundarySlot(text string) (string, error) {
	parsed, err := ParseLocalTime(text)
	if err != nil {
		return "", err
	}

	return FormatLocalTime(parsed), nil
}

// IsSameSlot reports whether a stored row is the slot a payload names. The column's '18:00:00'
// and a request's '18:00' are the same slot; comparing the raw text would miss the duplicate.
func IsSameSlot(rowTimeFrom, rowTimeTo *string, from, to string) (bool, error) {
	if rowTimeFrom == nil || rowTimeTo == nil {
		return false, nil
	}

	storedFrom, err := ParseLocalTime(*rowTimeFrom)
	if err != nil {
		return false, err
	}
	storedTo, err := ParseLocalTime(*rowTimeTo)
	if err != nil {
		return false, err
	}
	requestFrom, err := ParseLocalTime(from)
	if err != nil {
		return false, err
	}
	requestTo, err := ParseLocalTime(to)
	if err != nil {
		return false, err
	}

	return CompareLocalTimes(storedFrom, requestFrom) == 0 &&
		CompareLocalTimes(storedTo, requestTo) == 0, nil
}

// DuplicateRateError formats the duplicate-rate message with minute-precision slot boundaries.
func DuplicateRateError(overtimeDayType, timeFrom, timeTo string) (*AppError, error) {
	from, err := BoundarySlot(timeFrom)
	if err != nil {
		return nil, err
	}
	to, err := BoundarySlot(timeTo)
	if err != nil {
		return nil, err
	}

	return NewDuplicateCompensationRateError(fmt.Sprintf(
		"An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=%s timeFrom=%s timeTo=%s",
		overtimeDayType, from, to,
	)), nil
}
