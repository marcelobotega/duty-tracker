package domain

import "fmt"

// HolidayInput is what a screen may submit as a period's holiday set: a date and name, with the
// date in the store's text format ('YYYY-MM-DD').
type HolidayInput struct {
	Date string
	Name string
}

// HolidayRange is the period a holiday has to fall in, as the calendar days its timestamps name.
type HolidayRange struct {
	Start LocalDate
	End   LocalDate
}

// ValidateHolidays validates a complete holiday set. The range is inclusive at both ends: a period
// runs from one handover to the next, so its end date is half inside it. A date outside the range
// is refused before a repeat, and both refusals carry `holidays.<index>.date` field paths.
func ValidateHolidays(holidays []HolidayInput, periodRange HolidayRange) error {
	dates := make([]LocalDate, len(holidays))
	for index, holiday := range holidays {
		date, err := ParseLocalDate(holiday.Date)
		if err != nil {
			return err
		}
		dates[index] = date
	}

	message := fmt.Sprintf(
		"Holiday date must fall within the on-call period %s to %s",
		FormatLocalDate(periodRange.Start),
		FormatLocalDate(periodRange.End),
	)

	var outside []FieldIssue
	for index, date := range dates {
		if CompareLocalDates(date, periodRange.Start) < 0 ||
			CompareLocalDates(date, periodRange.End) > 0 {
			outside = append(outside, dateIssue(index, message))
		}
	}
	if len(outside) > 0 {
		return NewHolidayDateOutOfPeriodError(message, outside...)
	}

	seen := make(map[string]bool, len(dates))
	var repeated []FieldIssue
	for index, date := range dates {
		day := FormatLocalDate(date)
		if seen[day] {
			repeated = append(repeated, dateIssue(index, "Holiday already registered for this date"))
		}
		seen[day] = true
	}
	if len(repeated) > 0 {
		return NewHolidayAlreadyRegisteredError(repeated...)
	}

	return nil
}

func dateIssue(index int, message string) FieldIssue {
	return FieldIssue{Field: fmt.Sprintf("holidays.%d.date", index), Message: message}
}
