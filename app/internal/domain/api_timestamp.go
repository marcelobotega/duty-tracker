package domain

// FormatAPITimestamp formats a stored local date-time as the wire text: seconds always written,
// and a fraction only when the stored value had one.
func FormatAPITimestamp(stored string) (string, error) {
	value, err := ParseLocalDateTime(stored)
	if err != nil {
		return "", err
	}

	return FormatAPITimestampOf(value), nil
}

// FormatAPITimestampOf formats a value that was never stored, such as a calendar-preview event.
func FormatAPITimestampOf(value LocalDateTime) string {
	return FormatLocalDate(value.Date) + "T" + FormatLocalTimeWithSeconds(value.Time)
}
