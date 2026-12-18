package domain

import "strings"

// IncidentWindow is one incident's parsed values. The store's text is the use case's concern.
type IncidentWindow struct {
	Name          string
	StartDateTime LocalDateTime
	EndDateTime   LocalDateTime
}

// PeriodWindow is the range an incident has to sit inside, as its period states it.
type PeriodWindow struct {
	StartDateTime LocalDateTime
	EndDateTime   LocalDateTime
}

// ValidateIncidentFields checks an incident's fields before its period is looked up: the name is
// not blank and the end comes after the start. Working hours are deliberately absent: an incident
// inside them is a valid row, and the overtime calculation is what refuses it. There is no future
// rule either: an incident may sit anywhere inside its period, today or later.
func ValidateIncidentFields(incident IncidentWindow) error {
	if strings.TrimSpace(incident.Name) == "" {
		return NewInvalidIncidentError("name is required")
	}

	if CompareLocalDateTimes(incident.EndDateTime, incident.StartDateTime) <= 0 {
		return NewInvalidIncidentError(
			"Incident endDateTime must be at least 1 minute after startDateTime",
		)
	}

	return nil
}

// ValidateIncidentWindow checks both period bounds inclusively, reporting the start-bound failure
// first if both ends are outside the period.
func ValidateIncidentWindow(start, end LocalDateTime, period PeriodWindow) error {
	if !withinPeriod(start, period) {
		return NewInvalidIncidentError("Incident startDateTime must be within the on-call period")
	}

	if !withinPeriod(end, period) {
		return NewInvalidIncidentError("Incident endDateTime must be within the on-call period")
	}

	return nil
}

// RequirePositiveIncidentID refuses an id that cannot name a row as a field refusal, not a lookup
// that comes back empty.
func RequirePositiveIncidentID(id int) error {
	if id <= 0 {
		return NewInvalidIncidentError("Incident id must be a positive number")
	}

	return nil
}

// withinPeriod reports whether a timestamp falls between the period bounds, inclusively.
func withinPeriod(value LocalDateTime, period PeriodWindow) bool {
	return CompareLocalDateTimes(value, period.StartDateTime) >= 0 &&
		CompareLocalDateTimes(value, period.EndDateTime) <= 0
}
