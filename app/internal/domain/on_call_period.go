package domain

// ValidateOnCallPeriod checks the period rules that do not need the store: the end comes after
// the start, and the period lasts at least one whole hour. The order matters — a range that ends
// before it starts fails the first check, so the second never answers with its own message.
func ValidateOnCallPeriod(start, end LocalDateTime) error {
	if CompareLocalDateTimes(end, start) <= 0 {
		return NewInvalidOnCallPeriodError("endDateTime must be after startDateTime")
	}

	if HoursBetween(start, end) < 1 {
		return NewInvalidOnCallPeriodError("Period must be at least 1 hour")
	}

	return nil
}

// HoursBetween counts whole elapsed wall-clock hours, truncated: 3,599 seconds is 0 hours and
// 3,600 is 1. A period spanning the March clock change is neither an hour short nor the October
// one an hour long, because the count is civil rather than absolute time.
func HoursBetween(start, end LocalDateTime) int {
	seconds := DaysBetween(start.Date, end.Date)*86_400 + secondsOfDay(end) - secondsOfDay(start)

	return seconds / 3600
}

// secondsOfDay ignores any fractional second, matching the store's minute precision.
func secondsOfDay(value LocalDateTime) int {
	return value.Time.Hour*3600 + value.Time.Minute*60 + value.Time.Second
}
