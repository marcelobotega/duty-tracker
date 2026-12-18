package domain

import (
	"github.com/shopspring/decimal"
)

// OvertimeDayType is the day type the allowance-rate table is keyed by.
type OvertimeDayType string

const (
	// OvertimeDayWeekday is a working weekday's allowance slot.
	OvertimeDayWeekday OvertimeDayType = "WEEKDAY"
	// OvertimeDaySaturday is Saturday's allowance slot.
	OvertimeDaySaturday OvertimeDayType = "SATURDAY"
	// OvertimeDaySundayHoliday is Sunday's or a stored holiday's allowance slot.
	OvertimeDaySundayHoliday OvertimeDayType = "SUNDAY_HOLIDAY"
)

// The minutes in one wall-clock day, and the midnight split's divisor.
const minutesPerDay = 24 * 60

// OvertimeIncidentWindow is the incident's range, parsed. Only the wall-clock values matter; the
// zone never enters.
type OvertimeIncidentWindow struct {
	Start LocalDateTime
	End   LocalDateTime
}

// AllowanceRateSlot is one OVERTIME_ALLOWANCE row, as the store answers it and calculate reads it.
type AllowanceRateSlot struct {
	// OvertimeDayType is nil for a rate that covers no day type.
	OvertimeDayType *OvertimeDayType
	// TimeFrom is 'HH:MM:SS', or nil for a rate that covers the whole day.
	TimeFrom *string
	// TimeTo is 'HH:MM:SS', or nil for a rate that covers the whole day.
	TimeTo *string
	// Percentage is the exact decimal at NUMERIC(10,4): '50.0000'.
	Percentage string
}

// OvertimeContext holds the inputs shared by every incident in a period: the profile's work
// window, the period's holidays, and the allowance table. Batch callers load this once per period.
type OvertimeContext struct {
	WorkStart   LocalTime
	WorkEnd     LocalTime
	WorkingDays []DayOfWeek
	// HolidayDates holds 'YYYY-MM-DD' dates, so the domain compares text rather than object
	// identity.
	HolidayDates map[string]bool
	// AllowanceRates is every OVERTIME_ALLOWANCE row; calculate narrows it to the incident's day
	// type.
	AllowanceRates []AllowanceRateSlot
}

// OvertimeEntry is one overtime output line; a base line and its allowance line are separate
// entries.
type OvertimeEntry struct {
	Date     LocalDate
	TimeFrom LocalTime
	TimeTo   LocalTime
	// OvertimeHours is set on a base line: the hours claimed, at scale 4 and never zero.
	OvertimeHours *decimal.Decimal
	// AllowanceHours is set on an allowance line: the same hours the base line claimed.
	AllowanceHours *decimal.Decimal
	// AllowancePercentage is set on an allowance line: the slot's percentage, at its stored scale.
	AllowancePercentage *decimal.Decimal
	IsAllowanceEntry    bool
}

// ResolveOvertimeDayType answers the allowance slot a date belongs to: Sunday or a stored holiday
// is the Sunday/Holiday slot, Saturday its own, else weekday.
func ResolveOvertimeDayType(date LocalDate, holidayDates map[string]bool) OvertimeDayType {
	day := Weekday(date)

	if day == Sunday || holidayDates[FormatLocalDate(date)] {
		return OvertimeDaySundayHoliday
	}

	if day == Saturday {
		return OvertimeDaySaturday
	}

	return OvertimeDayWeekday
}

// CalculateOvertimeEntries splits incident ranges into overtime segments and applies the matching
// allowance rates (#495).
//
// An incident is first cut into the parts outside the profile's work window — the whole incident
// on a non-working day — and then each part is cut again at the allowance slots and at midnight.
// Every sub-segment claims at least one hour, rounded up on its own, which is why a 10-minute
// block either side of the hour is two hours while rounding the incident once would be one
// (`overtime-rounds-each-rate-row-up`). The rate follows the day the incident started, not the day
// a midnight split lands on: a Saturday 23:00–01:00 incident keeps Saturday's 50% after midnight,
// not Sunday's 100%.
//
// The allowance gaps stay base-only. A slot at 0% — weekday 06:00–18:00 — covers the segment but
// emits no allowance line, and an uncovered minute is a gap with no rate at all; either way the
// base line is there.
//
// An incident wholly inside the work window has no overtime segments and is refused with
// INCIDENT_DURING_WORKING_HOURS; logging the incident itself remains valid.
func CalculateOvertimeEntries(
	incident OvertimeIncidentWindow,
	context OvertimeContext,
) ([]OvertimeEntry, error) {
	incidentDate := incident.Start.Date
	workingDay := containsDay(context.WorkingDays, Weekday(incidentDate)) &&
		!context.HolidayDates[FormatLocalDate(incidentDate)]
	dayType := ResolveOvertimeDayType(incidentDate, context.HolidayDates)
	segments := overtimeSegments(incident, context.WorkStart, context.WorkEnd, workingDay)

	if len(segments) == 0 {
		return nil, NewIncidentDuringWorkingHoursError()
	}

	allowanceRates := make([]AllowanceRateSlot, 0, len(context.AllowanceRates))
	for _, rate := range context.AllowanceRates {
		if rate.OvertimeDayType != nil && *rate.OvertimeDayType == dayType {
			allowanceRates = append(allowanceRates, rate)
		}
	}

	entries := make([]OvertimeEntry, 0)
	for _, segment := range segments {
		for _, split := range splitAtMidnight(segment.from, segment.to) {
			subs, err := subSegments(split.from, split.to, allowanceRates)
			if err != nil {
				return nil, err
			}
			for _, sub := range subs {
				if err := appendOvertimeEntry(incidentDate, sub, allowanceRates, &entries); err != nil {
					return nil, err
				}
			}
		}
	}

	return entries, nil
}

type minuteSegment struct {
	from int
	to   int
}

// overtimeSegments is the parts of the incident outside the work window; the whole incident on a
// non-working day.
func overtimeSegments(
	incident OvertimeIncidentWindow,
	workStart LocalTime,
	workEnd LocalTime,
	workingDay bool,
) []minuteSegment {
	startMin := MinutesOfDay(incident.Start.Time)
	endMin := MinutesOfDay(incident.End.Time)

	if endMin <= startMin {
		endMin += minutesPerDay
	}

	if !workingDay {
		return []minuteSegment{{startMin, endMin}}
	}

	workStartMin := MinutesOfDay(workStart)
	workEndMin := MinutesOfDay(workEnd)
	var segments []minuteSegment

	if startMin < workStartMin {
		segmentEnd := min(workStartMin, endMin)
		if segmentEnd > startMin {
			segments = append(segments, minuteSegment{startMin, segmentEnd})
		}
	}

	if endMin > workEndMin {
		segmentStart := max(workEndMin, startMin)
		if endMin > segmentStart {
			segments = append(segments, minuteSegment{segmentStart, endMin})
		}
	}

	return segments
}

// splitAtMidnight produces one segment per civil day: an incident that crosses midnight pays each
// day's own line.
func splitAtMidnight(from, to int) []minuteSegment {
	var result []minuteSegment
	current := from

	for current < to {
		nextMidnight := (floorDiv(current, minutesPerDay) + 1) * minutesPerDay
		end := min(nextMidnight, to)

		result = append(result, minuteSegment{current, end})
		current = end
	}

	return result
}

// subSegment is a segment and the index of the rate that covers it, or -1 for an uncovered gap.
type subSegment struct {
	from      int
	to        int
	rateIndex int
}

// subSegments covers the segment with the day type's slots, then answers every covered slot and
// every gap. The slots are taken in the order the table returned them, which is also the order the
// entries come out in.
func subSegments(from, to int, allowanceRates []AllowanceRateSlot) ([]subSegment, error) {
	duration := to - from
	covered := make([]bool, duration)
	var result []subSegment

	for index, rate := range allowanceRates {
		rateFromText := "00:00:00"
		if rate.TimeFrom != nil {
			rateFromText = *rate.TimeFrom
		}
		parsedFrom, err := ParseLocalTime(rateFromText)
		if err != nil {
			return nil, err
		}
		rateFrom := MinutesOfDay(parsedFrom)

		rateToText := "00:00:00"
		if rate.TimeTo != nil {
			rateToText = *rate.TimeTo
		}
		parsedTo, err := ParseLocalTime(rateToText)
		if err != nil {
			return nil, err
		}
		rateTo := MinutesOfDay(parsedTo)

		if rateTo <= rateFrom {
			rateTo += minutesPerDay
		}

		overlapFrom := max(from, rateFrom)
		overlapTo := min(to, rateTo)

		if overlapFrom >= overlapTo {
			overlapFrom = max(from, rateFrom+minutesPerDay)
			overlapTo = min(to, rateTo+minutesPerDay)
		}

		if overlapFrom < overlapTo {
			result = append(result, subSegment{overlapFrom, overlapTo, index})

			start := max(0, overlapFrom-from)
			end := min(len(covered), overlapTo-from)
			for minute := start; minute < end; minute++ {
				covered[minute] = true
			}
		}
	}

	gapStart := -1
	for minute := 0; minute <= len(covered); minute++ {
		inGap := minute < len(covered) && !covered[minute]
		if inGap && gapStart == -1 {
			gapStart = minute
		} else if !inGap && gapStart != -1 {
			result = append(result, subSegment{from + gapStart, from + minute, -1})
			gapStart = -1
		}
	}

	return result, nil
}

// appendOvertimeEntry appends the base line always, and the allowance line only for a slot above
// 0%. The claimed hours are the same on both, because MyHR claims the base hours and the allowance
// is a percentage on top of them.
func appendOvertimeEntry(
	incidentDate LocalDate,
	sub subSegment,
	allowanceRates []AllowanceRateSlot,
	entries *[]OvertimeEntry,
) error {
	hours, err := ClaimableOvertimeHours(sub.to - sub.from)
	if err != nil {
		return err
	}

	date, err := AddDays(incidentDate, floorDiv(sub.from, minutesPerDay))
	if err != nil {
		return err
	}

	timeFrom := overtimeTimeOf(sub.from)
	timeTo := overtimeTimeOf(sub.to)

	overtimeHours := hours
	*entries = append(*entries, OvertimeEntry{
		Date:                date,
		TimeFrom:            timeFrom,
		TimeTo:              timeTo,
		OvertimeHours:       &overtimeHours,
		AllowanceHours:      nil,
		AllowancePercentage: nil,
		IsAllowanceEntry:    false,
	})

	if sub.rateIndex < 0 {
		return nil
	}

	percentage, err := FromStored(allowanceRates[sub.rateIndex].Percentage)
	if err != nil {
		return err
	}

	if percentage.GreaterThan(decimal.Zero) {
		allowanceHours := hours
		allowancePercentage := percentage
		*entries = append(*entries, OvertimeEntry{
			Date:                date,
			TimeFrom:            timeFrom,
			TimeTo:              timeTo,
			OvertimeHours:       nil,
			AllowanceHours:      &allowanceHours,
			AllowancePercentage: &allowancePercentage,
			IsAllowanceEntry:    true,
		})
	}

	return nil
}

// overtimeTimeOf is fromMinutes, at the day's own resolution: minute 1440 is 00:00 on the next
// date.
func overtimeTimeOf(minutes int) LocalTime {
	withinDay := ((minutes % minutesPerDay) + minutesPerDay) % minutesPerDay

	return LocalTime{Hour: (withinDay / 60) % 24, Minute: withinDay % 60}
}
