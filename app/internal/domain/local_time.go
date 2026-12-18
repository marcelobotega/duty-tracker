package domain

import (
	"fmt"
	"regexp"
	"strconv"
)

// LocalTime is a wall-clock time-of-day as the 'HH:MM:SS' text a column holds: no offset, no zone,
// no instant. Fraction keeps any digits after the second exactly as written, up to nanoseconds.
type LocalTime struct {
	Hour     int
	Minute   int
	Second   int
	Fraction string
}

const nanosecondDigits = 9

var localTimePattern = regexp.MustCompile(`^([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{1,9}))?)?$`)

var fractionPattern = regexp.MustCompile(`^[0-9]{1,9}$`)

// NewLocalTime builds a time of day, rejecting 24:00 and 09:60 rather than normalising them.
func NewLocalTime(hour, minute, second int, fraction string) (LocalTime, error) {
	if err := requireInteger(hour, 0, 23, "hour"); err != nil {
		return LocalTime{}, err
	}
	if err := requireInteger(minute, 0, 59, "minute"); err != nil {
		return LocalTime{}, err
	}
	if err := requireInteger(second, 0, 59, "second"); err != nil {
		return LocalTime{}, err
	}
	if fraction != "" && !fractionPattern.MatchString(fraction) {
		return LocalTime{}, fmt.Errorf("fraction must be 1 to 9 digits: %s", strconv.Quote(fraction))
	}

	return LocalTime{Hour: hour, Minute: minute, Second: second, Fraction: fraction}, nil
}

// ParseLocalTime parses 'HH:MM', 'HH:MM:SS', or 'HH:MM:SS.fffffffff'.
func ParseLocalTime(text string) (LocalTime, error) {
	match := localTimePattern.FindStringSubmatch(text)
	if match == nil {
		return LocalTime{}, fmt.Errorf("not an ISO local time: %s", strconv.Quote(text))
	}

	hour, _ := strconv.Atoi(match[1])
	minute, _ := strconv.Atoi(match[2])
	second := 0
	if match[3] != "" {
		second, _ = strconv.Atoi(match[3])
	}

	return NewLocalTime(hour, minute, second, match[4])
}

// FormatLocalTime formats as 'HH:MM' when there are no seconds, or 'HH:MM:SS.fff' when there are.
func FormatLocalTime(time LocalTime) string {
	return formatLocalTime(time, false)
}

// FormatLocalTimeWithSeconds always writes seconds, which is the form the time columns store.
func FormatLocalTimeWithSeconds(time LocalTime) string {
	return formatLocalTime(time, true)
}

func formatLocalTime(time LocalTime, withSeconds bool) string {
	base := fmt.Sprintf("%02d:%02d", time.Hour, time.Minute)
	if !withSeconds && time.Second == 0 && time.Fraction == "" {
		return base
	}

	fraction := ""
	if time.Fraction != "" {
		fraction = "." + time.Fraction
	}

	return fmt.Sprintf("%s:%02d%s", base, time.Second, fraction)
}

// MinutesOfDay returns the minute of the day, ignoring seconds.
func MinutesOfDay(time LocalTime) int {
	return time.Hour*60 + time.Minute
}

// HoursAsDouble converts to decimal hours using the same hour + minute / 60.0 expression as the
// standby-hours calculation. Seconds are ignored.
func HoursAsDouble(time LocalTime) float64 {
	return float64(time.Hour) + float64(time.Minute)/60.0
}

// CompareLocalTimes compares times by their components. Fractions compare at nanosecond precision.
func CompareLocalTimes(left, right LocalTime) int {
	if left.Hour != right.Hour {
		return left.Hour - right.Hour
	}
	if left.Minute != right.Minute {
		return left.Minute - right.Minute
	}
	if left.Second != right.Second {
		return left.Second - right.Second
	}

	return compareFractions(left.Fraction, right.Fraction)
}

func compareFractions(left, right string) int {
	paddedLeft := padEnd(left, nanosecondDigits)
	paddedRight := padEnd(right, nanosecondDigits)

	switch {
	case paddedLeft < paddedRight:
		return -1
	case paddedLeft > paddedRight:
		return 1
	default:
		return 0
	}
}

func padEnd(text string, width int) string {
	for len(text) < width {
		text += "0"
	}

	return text
}
