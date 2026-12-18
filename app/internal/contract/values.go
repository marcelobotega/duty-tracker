package contract

import (
	"errors"
	"regexp"
	"strconv"
)

// The stored/wire text formats the contract promises. These validate the shape and the calendar
// value; parsing the value into a domain value object is internal/domain's job.

var (
	decimalStringPattern  = regexp.MustCompile(`^[0-9]+\.[0-9]+$`)
	timeOfDayPattern      = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$`)
	slotTimePattern       = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
	wallClockPattern      = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$`)
	localDatePattern      = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`)
	apiTimestampPattern   = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?$`)
	wallClockPartsPattern = regexp.MustCompile(`^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.[0-9]{1,9})?)?$`)
	localDatePartsPattern = regexp.MustCompile(`^([0-9]{4})-([0-9]{2})-([0-9]{2})$`)
)

// ValidateDecimalString accepts an exact decimal, never a float: "1.00", "0.06700".
func ValidateDecimalString(text string) error {
	if !decimalStringPattern.MatchString(text) {
		return validationError("Expected an exact decimal, such as 1.00")
	}

	return nil
}

// ValidateSlotTime accepts a rate slot boundary: "22:30".
func ValidateSlotTime(text string) error {
	if !slotTimePattern.MatchString(text) {
		return validationError("Expected HH:mm")
	}

	return nil
}

// ValidateTimeOfDay accepts a stored time of day: "09:00:00".
func ValidateTimeOfDay(text string) error {
	if !timeOfDayPattern.MatchString(text) {
		return validationError("Expected HH:MM:SS")
	}

	return nil
}

// ValidateWallClockTimestamp accepts a stored timestamp: "2025-12-01T14:00".
func ValidateWallClockTimestamp(text string) error {
	if !wallClockPattern.MatchString(text) {
		return validationError("Expected a wall-clock YYYY-MM-DDTHH:MM")
	}

	if !isExistingWallClock(text) {
		return validationError("Expected a date and a time of day that exist")
	}

	return nil
}

// ValidateLocalDateString accepts a stored calendar day: "2025-12-01".
func ValidateLocalDateString(text string) error {
	if !localDatePattern.MatchString(text) {
		return validationError("Expected YYYY-MM-DD")
	}

	if !isExistingDate(text) {
		return validationError("Expected a day that exists")
	}

	return nil
}

// ValidateAPITimestamp accepts a timestamp as an operation answers it: seconds included.
func ValidateAPITimestamp(text string) error {
	if !apiTimestampPattern.MatchString(text) {
		return validationError("Expected a wall-clock YYYY-MM-DDTHH:MM:SS")
	}

	if !isExistingWallClock(text) {
		return validationError("Expected a date and a time of day that exist")
	}

	return nil
}

func validationError(message string) error {
	return errors.New(message)
}

func isExistingDate(text string) bool {
	match := localDatePartsPattern.FindStringSubmatch(text)
	if match == nil {
		return false
	}

	return exists(atoi(match[1]), atoi(match[2]), atoi(match[3]))
}

func isExistingWallClock(text string) bool {
	match := wallClockPartsPattern.FindStringSubmatch(text)
	if match == nil {
		return false
	}

	year := atoi(match[1])
	month := atoi(match[2])
	day := atoi(match[3])
	hour := atoi(match[4])
	minute := atoi(match[5])
	second := 0
	if match[6] != "" {
		second = atoi(match[6])
	}

	return exists(year, month, day) && hour < 24 && minute < 60 && second < 60
}

func exists(year, month, day int) bool {
	if month < 1 || month > 12 || day < 1 {
		return false
	}

	length := daysInMonth[month-1]
	if month == 2 && isLeapYear(year) {
		length = 29
	}

	return day <= length
}

var daysInMonth = [...]int{31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}

func isLeapYear(year int) bool {
	return (year%4 == 0 && year%100 != 0) || year%400 == 0
}

func atoi(text string) int {
	value, _ := strconv.Atoi(text)

	return value
}
