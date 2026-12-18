package domain

import (
	"math"
	"strings"

	"github.com/shopspring/decimal"
)

// StandbyRateType is which of the profile's two standby percentages a day earns.
type StandbyRateType string

const (
	// StandbyRateWeekdaySaturday is the Monday–Saturday standby percentage.
	StandbyRateWeekdaySaturday StandbyRateType = "WEEKDAY_SATURDAY"
	// StandbyRateSundayHoliday is the Sunday/Holiday standby percentage.
	StandbyRateSundayHoliday StandbyRateType = "SUNDAY_HOLIDAY"
)

// WorkWindow is the hours the profile counts as work; standby outside them is claimable.
type WorkWindow struct {
	Start LocalTime
	End   LocalTime
}

// StandbyPeriod is an on-call period's wall-clock range.
type StandbyPeriod struct {
	Start LocalDateTime
	End   LocalDateTime
}

// RawStandbyHours is the raw hours for one day of a period. workingDay is already resolved: the
// date is one of the profile's working days and not a stored holiday.
//
// The calculation preserves the raw floating-point result until rounding to four decimal places.
// The rules: a full interior day is 24 hours; a period that starts on a day covers what is left of
// it (the hours outside the work window on a working day, the whole rest of the day otherwise); a
// period that ends on a day covers what came before it; and a period inside one day is simply the
// elapsed hours.
//
// Time is wall-clock throughout: a day here is 24 hours of the Amsterdam clock, including the March
// day that lasts 23 real hours and the October day that lasts 25.
func RawStandbyHours(period StandbyPeriod, day LocalDate, workingDay bool, window WorkWindow) float64 {
	start := period.Start
	end := period.End
	isStart := IsSameLocalDate(day, start.Date)
	isEnd := IsSameLocalDate(day, end.Date)

	if isStart && isEnd {
		startMinutes := start.Time.Hour*60 + start.Time.Minute
		endMinutes := end.Time.Hour*60 + end.Time.Minute

		return float64(endMinutes-startMinutes) / 60.0
	}

	if isStart {
		if !workingDay {
			return 24.0 - float64(start.Time.Hour) - float64(start.Time.Minute)/60.0
		}

		workStart := HoursAsDouble(window.Start)
		workEnd := HoursAsDouble(window.End)
		onCallStart := float64(start.Time.Hour) + float64(start.Time.Minute)/60.0
		preWork := math.Max(0.0, workStart-onCallStart)
		postWork := math.Max(0.0, 24.0-math.Max(onCallStart, workEnd))

		return preWork + postWork
	}

	if isEnd {
		if !workingDay {
			return float64(end.Time.Hour) + float64(end.Time.Minute)/60.0
		}

		workStart := HoursAsDouble(window.Start)
		workEnd := HoursAsDouble(window.End)
		onCallEnd := float64(end.Time.Hour) + float64(end.Time.Minute)/60.0
		preWork := math.Min(onCallEnd, workStart)
		postWork := math.Max(0.0, onCallEnd-workEnd)

		return preWork + postWork
	}

	return 24.0
}

// StandbyHours rounds the raw hours to four decimal places, producing values such as '7.0000' and
// '14.8333'. Call it with the raw hours after the cap.
func StandbyHours(rawHours float64) decimal.Decimal {
	return RoundHours(FromDouble(rawHours))
}

// workingDayCap is the maximum claimable hours for a working day in the middle of a period.
const workingDayCap = 15.0

// StandbyDayEntry is one date's standby entry in a period.
type StandbyDayEntry struct {
	Date     LocalDate
	DayLabel string
	Hours    decimal.Decimal
	RateType StandbyRateType
	Capped   bool
}

// StandbyDayEntries calculates every date the period covers, its label, the rate type and the
// hours, capped at 15 on a working day in the middle of the period (#494).
//
// Three rules are easy to miss:
//
//   - a stored holiday is not a working day, so it is 24 uncapped hours at the Sunday/Holiday rate
//     even when the date is a Monday the profile works;
//   - the cap needs all three of working day, not a boundary day, and more than 15 raw hours, so the
//     partial first and last days of a handover week keep their 7 and 9 hours;
//   - Sunday is always the Sunday/Holiday rate, but a Sunday the profile works is still capped when
//     it sits in the middle of a period.
func StandbyDayEntries(
	period StandbyPeriod,
	workingDays []DayOfWeek,
	holidayDates map[string]bool,
	window WorkWindow,
) ([]StandbyDayEntry, error) {
	var entries []StandbyDayEntry
	day := period.Start.Date

	for CompareLocalDates(day, period.End.Date) <= 0 {
		weekday := Weekday(day)
		holiday := holidayDates[FormatLocalDate(day)]
		workingDay := containsDay(workingDays, weekday) && !holiday
		partialDay := IsSameLocalDate(day, period.Start.Date) || IsSameLocalDate(day, period.End.Date)
		rawHours := RawStandbyHours(period, day, workingDay, window)
		capped := workingDay && !partialDay && rawHours > workingDayCap

		hours := rawHours
		if capped {
			hours = workingDayCap
		}

		rateType := StandbyRateWeekdaySaturday
		if holiday || weekday == Sunday {
			rateType = StandbyRateSundayHoliday
		}

		label := dayName(weekday)
		if holiday {
			label = "Holiday"
		}

		entries = append(entries, StandbyDayEntry{
			Date:     day,
			DayLabel: label,
			Hours:    StandbyHours(hours),
			RateType: rateType,
			Capped:   capped,
		})

		if CompareLocalDates(day, period.End.Date) == 0 {
			break
		}

		next, err := AddDays(day, 1)
		if err != nil {
			return nil, err
		}
		day = next
	}

	return entries, nil
}

func containsDay(days []DayOfWeek, day DayOfWeek) bool {
	for _, candidate := range days {
		if candidate == day {
			return true
		}
	}

	return false
}

// dayName mirrors DayOfWeek.getDisplayName(TextStyle.FULL, Locale.ENGLISH): 'MONDAY' becomes
// 'Monday'.
func dayName(day DayOfWeek) string {
	text := string(day)

	return strings.ToUpper(text[:1]) + strings.ToLower(text[1:])
}
