package domain

import (
	"fmt"
	"strconv"
	"strings"
)

// LocalDateTime is a Europe/Amsterdam wall-clock date-time as the timestamp columns hold. It is
// never an instant: nothing here converts across a daylight-saving boundary.
type LocalDateTime struct {
	Date LocalDate
	Time LocalTime
}

// NewLocalDateTime pairs a date and a time.
func NewLocalDateTime(date LocalDate, time LocalTime) LocalDateTime {
	return LocalDateTime{Date: date, Time: time}
}

// ParseLocalDateTime parses 'YYYY-MM-DDTHH:MM', 'YYYY-MM-DDTHH:MM:SS', or
// 'YYYY-MM-DDTHH:MM:SS.fffffffff'.
func ParseLocalDateTime(text string) (LocalDateTime, error) {
	separator := strings.IndexByte(text, 'T')
	if separator != 10 {
		return LocalDateTime{}, fmt.Errorf("not an ISO local date-time: %s", strconv.Quote(text))
	}

	date, err := ParseLocalDate(text[:separator])
	if err != nil {
		return LocalDateTime{}, err
	}

	time, err := ParseLocalTime(text[separator+1:])
	if err != nil {
		return LocalDateTime{}, err
	}

	return NewLocalDateTime(date, time), nil
}

// FormatLocalDateTime formats the date followed by the time, omitting seconds when it has none.
func FormatLocalDateTime(value LocalDateTime) string {
	return FormatLocalDate(value.Date) + "T" + FormatLocalTime(value.Time)
}

// CompareLocalDateTimes compares wall-clock date and time values themselves.
func CompareLocalDateTimes(left, right LocalDateTime) int {
	if diff := CompareLocalDates(left.Date, right.Date); diff != 0 {
		return diff
	}

	return CompareLocalTimes(left.Time, right.Time)
}

// IsSameLocalDateTime reports whether two wall-clock values name the same date-time.
func IsSameLocalDateTime(left, right LocalDateTime) bool {
	return CompareLocalDateTimes(left, right) == 0
}

// DateOf returns the date part.
func DateOf(value LocalDateTime) LocalDate {
	return value.Date
}

// TimeOf returns the time part.
func TimeOf(value LocalDateTime) LocalTime {
	return value.Time
}
