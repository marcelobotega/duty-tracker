package domain

import (
	"errors"
	"strings"
	"time"
)

// CalendarFeedEvent is one VEVENT occurrence: the summary and the wall-clock range it covers.
type CalendarFeedEvent struct {
	Summary       string
	StartDateTime LocalDateTime
	EndDateTime   LocalDateTime
	SeriesUID     string
	RecurrenceID  string
}

// FeedKey is this event's sync identity: its series UID plus recurrence ID.
func (event CalendarFeedEvent) FeedKey() string {
	return event.SeriesUID + "|" + event.RecurrenceID
}

// MaxParsedEvents is the maximum number of occurrences returned for one feed.
const MaxParsedEvents = 1000

const recurrenceIDProperty = "recurrence-id"

// RecurrenceYearsBack and RecurrenceYearsForward bound the recurrence window around the clock.
const (
	RecurrenceYearsBack    = 1
	RecurrenceYearsForward = 10
)

var highFrequencyRules = map[string]bool{
	"SECONDLY": true,
	"MINUTELY": true,
	"HOURLY":   true,
}

// AddWallClockYears adds calendar years, clamping the day to the month's last day. A window that
// starts on 29 February therefore remains in February.
func AddWallClockYears(value LocalDateTime, years int) LocalDateTime {
	year := value.Date.Year + years
	day := value.Date.Day
	if limit := DaysInMonth(year, value.Date.Month); day > limit {
		day = limit
	}

	return LocalDateTime{
		Date: LocalDate{Year: year, Month: value.Date.Month, Day: day},
		Time: value.Time,
	}
}

// ParseCalendarFeed parses an ICS document into the events proposed by the calendar-feed preview.
//
// All-day events are dropped, sub-daily recurrence rules are dropped before expansion, the
// recurrence window is now − 1 year … now + 10 years, the result is capped at a thousand
// occurrences in feed order, and a RECURRENCE-ID override replaces its occurrence when it shares
// the master's UID.
func ParseCalendarFeed(ics string, clock Clock) ([]CalendarFeedEvent, error) {
	now := BusinessWallClockWithSeconds(clock.NowInstant())
	windowStart := AddWallClockYears(now, -RecurrenceYearsBack)
	windowEnd := AddWallClockYears(now, RecurrenceYearsForward)

	calendar, err := parseICS(ics)
	if err != nil {
		return nil, wrapCalendarFeedParseError(err)
	}

	vevents := calendar.subcomponentsNamed("vevent")
	events := make([]CalendarFeedEvent, 0)

	for _, component := range vevents {
		if len(events) == MaxParsedEvents {
			break
		}

		occurrences, err := occurrencesOf(
			component,
			vevents,
			windowStart,
			windowEnd,
			MaxParsedEvents-len(events),
		)
		if err != nil {
			return nil, wrapCalendarFeedParseError(err)
		}

		events = append(events, occurrences...)
	}

	return events, nil
}

func wrapCalendarFeedParseError(err error) error {
	var appErr *AppError
	if errors.As(err, &appErr) && appErr.Code == "CALENDAR_FEED_PARSE" {
		return err
	}

	return NewCalendarFeedParseError("Failed to parse calendar feed: "+err.Error(), err)
}

func occurrencesOf(
	component *icalComponent,
	vevents []*icalComponent,
	windowStart LocalDateTime,
	windowEnd LocalDateTime,
	remaining int,
) ([]CalendarFeedEvent, error) {
	dtstart, ok, err := occurrenceStart(component)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, nil
	}

	summary := component.textValue("summary")
	overrides := sameSeriesOverrides(component, vevents)
	expansion, err := newEventExpansion(component, dtstart)
	if err != nil {
		return nil, err
	}

	occurrences := make([]CalendarFeedEvent, 0)
	for len(occurrences) < remaining {
		next, ok, err := expansion.next()
		if err != nil {
			return nil, err
		}
		if !ok {
			break
		}

		// The expansion is ordered by recurrence id, so the window bound is on that id: an override
		// that moved one occurrence far ahead must not end the series for the ones after it.
		if CompareLocalDateTimes(wallClockOf(next), windowEnd) >= 0 {
			break
		}

		details, err := occurrenceDetails(component, next, summary, overrides)
		if err != nil {
			return nil, err
		}

		if CompareLocalDateTimes(details.StartDateTime, windowStart) >= 0 {
			occurrences = append(occurrences, details)
		}
	}

	return occurrences, nil
}

func occurrenceStart(component *icalComponent) (icalTime, bool, error) {
	if isCancelled(component) {
		return icalTime{}, false, nil
	}

	dtstartProperty := component.firstProperty("dtstart")
	if dtstartProperty == nil {
		return icalTime{}, false, nil
	}

	dtstart, err := parseICALTimeProperty(*dtstartProperty)
	if err != nil {
		return icalTime{}, false, err
	}
	if dtstart.isDate {
		return icalTime{}, false, nil
	}
	highFrequency, err := hasHighFrequencyRule(component)
	if err != nil {
		return icalTime{}, false, err
	}
	if highFrequency {
		return icalTime{}, false, nil
	}

	// A standalone RECURRENCE-ID component is an exception, not a series; ICAL.Event never expands
	// it because it has no recurrence rule or dates of its own.
	if component.hasProperty(recurrenceIDProperty) &&
		!component.hasProperty("rrule") &&
		!component.hasProperty("rdate") {
		return icalTime{}, false, nil
	}

	return dtstart, true, nil
}

func hasHighFrequencyRule(component *icalComponent) (bool, error) {
	ruleProperty := component.firstProperty("rrule")
	if ruleProperty == nil {
		return false, nil
	}

	rule, err := parseICalRecur(ruleProperty.value)
	if err != nil {
		// Report the malformed rule the way ical.js does: its lazy property read throws here.
		return false, err
	}

	return highFrequencyRules[rule.freq], nil
}

func sameSeriesOverrides(component *icalComponent, vevents []*icalComponent) []*icalComponent {
	if component.parent == nil || component.hasProperty(recurrenceIDProperty) {
		return nil
	}
	uidProperty := component.firstProperty("uid")
	if uidProperty == nil {
		return nil
	}
	uid := uidProperty.value
	if uid == "" {
		return nil
	}

	overrides := make([]*icalComponent, 0)
	for _, candidate := range vevents {
		if candidate == component || isCancelled(candidate) || !candidate.hasProperty(recurrenceIDProperty) {
			continue
		}
		candidateUID := candidate.firstProperty("uid")
		if candidateUID != nil && candidateUID.value == uid {
			overrides = append(overrides, candidate)
		}
	}

	return overrides
}

func occurrenceDetails(
	master *icalComponent,
	recurrenceStart icalTime,
	summary string,
	overrides []*icalComponent,
) (CalendarFeedEvent, error) {
	override := matchingOverride(recurrenceStart, overrides)
	seriesUID := ""
	if uid := master.firstProperty("uid"); uid != nil {
		seriesUID = uid.value
	}
	recurrenceID := ""
	if master.hasProperty("rrule") || master.hasProperty("rdate") {
		recurrenceID = recurrenceIDText(recurrenceStart)
	}

	if override != nil {
		recurrenceIDTime, err := icalTimeOfProperty(override, recurrenceIDProperty)
		if err != nil {
			return CalendarFeedEvent{}, err
		}
		recurrenceID = recurrenceIDText(recurrenceIDTime)

		start, err := icalTimeOfProperty(override, "dtstart")
		if err != nil {
			return CalendarFeedEvent{}, err
		}
		end, err := eventEnd(*override, start)
		if err != nil {
			return CalendarFeedEvent{}, err
		}
		overrideSummary := summary
		if override.hasProperty("summary") {
			overrideSummary = override.textValue("summary")
		}

		return CalendarFeedEvent{
			Summary:       overrideSummary,
			StartDateTime: wallClockOf(start),
			EndDateTime:   wallClockOf(end),
			SeriesUID:     seriesUID,
			RecurrenceID:  recurrenceID,
		}, nil
	}

	masterStart, err := icalTimeOfProperty(master, "dtstart")
	if err != nil {
		return CalendarFeedEvent{}, err
	}
	duration, err := eventDuration(*master, masterStart)
	if err != nil {
		return CalendarFeedEvent{}, err
	}
	end := addDuration(recurrenceStart, duration)

	return CalendarFeedEvent{
		Summary:       summary,
		StartDateTime: wallClockOf(recurrenceStart),
		EndDateTime:   wallClockOf(end),
		SeriesUID:     seriesUID,
		RecurrenceID:  recurrenceID,
	}, nil
}

func isCancelled(component *icalComponent) bool {
	status := component.firstProperty("status")
	return status != nil && strings.EqualFold(strings.TrimSpace(status.value), "CANCELLED")
}

func recurrenceIDText(value icalTime) string {
	wallClock := wallClockOf(value)
	wallClock.Time.Second = 0
	return FormatLocalDateTime(wallClock)
}

func matchingOverride(recurrenceStart icalTime, overrides []*icalComponent) *icalComponent {
	// ical.js stores exceptions by recurrence id, so a later exception with the same id wins.
	for i := len(overrides) - 1; i >= 0; i-- {
		override := overrides[i]
		property := override.firstProperty(recurrenceIDProperty)
		if property == nil {
			continue
		}
		recurrenceID, err := parseICALTimeProperty(*property)
		if err != nil {
			continue
		}
		if sameICalTime(recurrenceID, recurrenceStart) {
			return override
		}
	}

	return nil
}

func icalTimeOfProperty(component *icalComponent, name string) (icalTime, error) {
	property := component.firstProperty(name)
	if property == nil {
		return icalTime{}, newICSparseError("missing " + name)
	}

	return parseICALTimeProperty(*property)
}

func sameICalTime(left, right icalTime) bool {
	if left.zone != nil && right.zone != nil {
		return left.toInstant().Equal(right.toInstant())
	}

	return CompareLocalDateTimes(wallClockOf(left), wallClockOf(right)) == 0
}

// icalTime is a parsed ICS date or date-time. A nil zone is a floating wall clock; UTC and a TZID
// carry a real location and are converted through Europe/Amsterdam when read.
type icalTime struct {
	date   LocalDate
	time   LocalTime
	zone   *time.Location
	isDate bool
}

func (value icalTime) toInstant() time.Time {
	location := value.zone
	if location == nil {
		location = time.UTC
	}

	return time.Date(
		value.date.Year,
		time.Month(value.date.Month),
		value.date.Day,
		value.time.Hour,
		value.time.Minute,
		value.time.Second,
		0,
		location,
	)
}

func (value icalTime) localDateTime() LocalDateTime {
	return LocalDateTime{Date: value.date, Time: value.time}
}

func wallClockOf(value icalTime) LocalDateTime {
	if value.zone == nil {
		return value.localDateTime()
	}

	return BusinessWallClockWithSeconds(value.toInstant())
}

func compareICalTimes(left, right icalTime) int {
	if left.zone != nil && right.zone != nil {
		leftInstant := left.toInstant()
		rightInstant := right.toInstant()
		switch {
		case leftInstant.Before(rightInstant):
			return -1
		case leftInstant.After(rightInstant):
			return 1
		default:
			return 0
		}
	}

	return CompareLocalDateTimes(wallClockOf(left), wallClockOf(right))
}
