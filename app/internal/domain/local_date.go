package domain

import (
	"fmt"
	"regexp"
	"strconv"
)

// DayOfWeek is the contract's day name, matching the strings the store column holds.
type DayOfWeek string

const (
	Monday    DayOfWeek = "MONDAY"
	Tuesday   DayOfWeek = "TUESDAY"
	Wednesday DayOfWeek = "WEDNESDAY"
	Thursday  DayOfWeek = "THURSDAY"
	Friday    DayOfWeek = "FRIDAY"
	Saturday  DayOfWeek = "SATURDAY"
	Sunday    DayOfWeek = "SUNDAY"
)

// DaysOfWeek is calendar order, Monday first.
var DaysOfWeek = [...]DayOfWeek{
	Monday,
	Tuesday,
	Wednesday,
	Thursday,
	Friday,
	Saturday,
	Sunday,
}

// LocalDate is a calendar day as the 'YYYY-MM-DD' text a column holds. It is never an instant.
type LocalDate struct {
	Year  int
	Month int
	Day   int
}

var localDatePattern = regexp.MustCompile(`^([0-9]{4})-([0-9]{2})-([0-9]{2})$`)

var daysInMonthTable = [...]int{31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}

// NewLocalDate builds a date, rejecting one the calendar never had: 2026-02-30 fails instead of
// rolling over.
func NewLocalDate(year, month, day int) (LocalDate, error) {
	if err := requireInteger(year, 1, 9999, "year"); err != nil {
		return LocalDate{}, err
	}
	if err := requireInteger(month, 1, 12, "month"); err != nil {
		return LocalDate{}, err
	}
	if err := requireInteger(day, 1, DaysInMonth(year, month), "day"); err != nil {
		return LocalDate{}, err
	}

	return LocalDate{Year: year, Month: month, Day: day}, nil
}

// ParseLocalDate parses the stored form: exactly four year digits, two month and two day digits.
func ParseLocalDate(text string) (LocalDate, error) {
	match := localDatePattern.FindStringSubmatch(text)
	if match == nil {
		return LocalDate{}, fmt.Errorf("not an ISO local date: %s", strconv.Quote(text))
	}

	year, _ := strconv.Atoi(match[1])
	month, _ := strconv.Atoi(match[2])
	day, _ := strconv.Atoi(match[3])

	return NewLocalDate(year, month, day)
}

// FormatLocalDate is the stored form, 'YYYY-MM-DD'.
func FormatLocalDate(date LocalDate) string {
	return fmt.Sprintf("%04d-%02d-%02d", date.Year, date.Month, date.Day)
}

// AddDays moves calendar days, never 24-hour steps. A day here is a compensation day regardless of
// daylight saving.
func AddDays(date LocalDate, days int) (LocalDate, error) {
	return civilFromDays(daysFromCivil(date) + days)
}

// DaysBetween counts whole calendar days, unaffected by daylight saving.
func DaysBetween(from, to LocalDate) int {
	return daysFromCivil(to) - daysFromCivil(from)
}

// CompareLocalDates orders calendar dates chronologically.
func CompareLocalDates(left, right LocalDate) int {
	if left.Year != right.Year {
		return left.Year - right.Year
	}
	if left.Month != right.Month {
		return left.Month - right.Month
	}
	return left.Day - right.Day
}

// IsSameLocalDate reports whether two dates name the same day.
func IsSameLocalDate(left, right LocalDate) bool {
	return CompareLocalDates(left, right) == 0
}

// Weekday returns the contract's day name for a date. 1970-01-01 was a Thursday, index 3 when
// Monday is 0.
func Weekday(date LocalDate) DayOfWeek {
	index := ((daysFromCivil(date)+3)%7 + 7) % 7

	return DaysOfWeek[index]
}

// DaysInMonth returns the calendar length of a month.
func DaysInMonth(year, month int) int {
	if month == 2 && IsLeapYear(year) {
		return 29
	}
	if month < 1 || month > 12 {
		return 0
	}

	return daysInMonthTable[month-1]
}

// IsLeapYear applies the proleptic Gregorian leap-year rule.
func IsLeapYear(year int) bool {
	return (year%4 == 0 && year%100 != 0) || year%400 == 0
}

func requireInteger(value, minimum, maximum int, name string) error {
	if value < minimum || value > maximum {
		return fmt.Errorf("%s must be an integer between %d and %d: %d", name, minimum, maximum, value)
	}

	return nil
}

// daysFromCivil is Howard Hinnant's days_from_civil in the proleptic Gregorian calendar. Integer
// arithmetic from here on: no Date, no UTC, no local-time trap.
func daysFromCivil(date LocalDate) int {
	year := date.Year
	month := date.Month
	day := date.Day
	shiftedYear := year
	if month <= 2 {
		shiftedYear = year - 1
	}
	era := floorDiv(shiftedYear, 400)
	yearOfEra := shiftedYear - era*400
	shiftedMonth := month + 9
	if month > 2 {
		shiftedMonth = month - 3
	}
	dayOfYear := (153*shiftedMonth+2)/5 + day - 1
	dayOfEra := yearOfEra*365 + yearOfEra/4 - yearOfEra/100 + dayOfYear

	return era*146097 + dayOfEra - 719468
}

func civilFromDays(days int) (LocalDate, error) {
	shifted := days + 719468
	era := floorDiv(shifted, 146097)
	dayOfEra := shifted - era*146097
	yearOfEra := (dayOfEra - dayOfEra/1460 + dayOfEra/36524 - dayOfEra/146096) / 365
	year := yearOfEra + era*400
	dayOfYear := dayOfEra - (365*yearOfEra + yearOfEra/4 - yearOfEra/100)
	shiftedMonth := (5*dayOfYear + 2) / 153
	day := dayOfYear - (153*shiftedMonth+2)/5 + 1
	month := shiftedMonth + 3
	if shiftedMonth >= 10 {
		month = shiftedMonth - 9
	}
	if month <= 2 {
		year++
	}

	return NewLocalDate(year, month, day)
}

func floorDiv(value, divisor int) int {
	quotient := value / divisor
	if (value%divisor != 0) && ((value < 0) != (divisor < 0)) {
		quotient--
	}

	return quotient
}
