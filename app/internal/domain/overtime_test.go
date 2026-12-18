package domain

import (
	"errors"
	"fmt"
	"reflect"
	"testing"

	"github.com/shopspring/decimal"
)

func TestOvertimeSegmentCalculation(t *testing.T) {
	mondayToFriday := []DayOfWeek{Monday, Tuesday, Wednesday, Thursday, Friday}

	stringPtr := func(value string) *string {
		return &value
	}
	dayTypePtr := func(value OvertimeDayType) *OvertimeDayType {
		return &value
	}

	// The seed's 24 hourly slots, per day type: 50/0/35/50 for a weekday, 50/75 for Saturday,
	// 100 for Sunday.
	hourlySlots := func(
		dayType OvertimeDayType,
		percentageOfHour func(hour int) string,
	) []AllowanceRateSlot {
		slots := make([]AllowanceRateSlot, 0, 24)
		for hour := 0; hour < 24; hour++ {
			slots = append(slots, AllowanceRateSlot{
				OvertimeDayType: dayTypePtr(dayType),
				TimeFrom:        stringPtr(fmt.Sprintf("%02d:00:00", hour)),
				TimeTo:          stringPtr(fmt.Sprintf("%02d:00:00", (hour+1)%24)),
				Percentage:      percentageOfHour(hour),
			})
		}
		return slots
	}

	weekdaySlots := hourlySlots(OvertimeDayWeekday, func(hour int) string {
		switch {
		case hour < 6:
			return "50.0000"
		case hour < 18:
			return "0.0000"
		case hour < 22:
			return "35.0000"
		default:
			return "50.0000"
		}
	})
	saturdaySlots := hourlySlots(OvertimeDaySaturday, func(hour int) string {
		if hour < 22 {
			return "50.0000"
		}
		return "75.0000"
	})
	sundaySlots := hourlySlots(OvertimeDaySundayHoliday, func(int) string {
		return "100.0000"
	})

	context := func() OvertimeContext {
		allowanceRates := make([]AllowanceRateSlot, 0, len(weekdaySlots)+len(saturdaySlots)+len(sundaySlots))
		allowanceRates = append(allowanceRates, weekdaySlots...)
		allowanceRates = append(allowanceRates, saturdaySlots...)
		allowanceRates = append(allowanceRates, sundaySlots...)

		return OvertimeContext{
			WorkStart:      mustTime(t, "09:00:00"),
			WorkEnd:        mustTime(t, "17:00:00"),
			WorkingDays:    mondayToFriday,
			HolidayDates:   map[string]bool{},
			AllowanceRates: allowanceRates,
		}
	}

	incident := func(start, end string) OvertimeIncidentWindow {
		return OvertimeIncidentWindow{Start: mustDateTime(t, start), End: mustDateTime(t, end)}
	}

	type overtimeRow struct {
		Date       string
		TimeFrom   string
		TimeTo     string
		Hours      string
		Percentage *string
		Allowance  bool
	}

	rows := func(entries []OvertimeEntry) []overtimeRow {
		result := make([]overtimeRow, len(entries))
		for i, entry := range entries {
			var hours *decimal.Decimal
			if entry.IsAllowanceEntry {
				hours = entry.AllowanceHours
			} else {
				hours = entry.OvertimeHours
			}
			if hours == nil {
				t.Fatalf("entry %d has no claimed hours", i)
			}
			var percentage *string
			if entry.AllowancePercentage != nil {
				formatted := Format(*entry.AllowancePercentage, 4)
				percentage = &formatted
			}
			result[i] = overtimeRow{
				Date:       FormatLocalDate(entry.Date),
				TimeFrom:   FormatLocalTimeWithSeconds(entry.TimeFrom),
				TimeTo:     FormatLocalTimeWithSeconds(entry.TimeTo),
				Hours:      Format(*hours, HoursScale),
				Percentage: percentage,
				Allowance:  entry.IsAllowanceEntry,
			}
		}
		return result
	}

	mustEntries := func(start, end string, ctx OvertimeContext) []OvertimeEntry {
		t.Helper()
		entries, err := CalculateOvertimeEntries(incident(start, end), ctx)
		if err != nil {
			t.Fatalf("CalculateOvertimeEntries: %v", err)
		}
		return entries
	}

	// `overtime-weekday-before-working-hours`: one base and one allowance line per hourly rate row.
	t.Run("splits a weekday incident into a base and an allowance line per slot", func(t *testing.T) {
		got := rows(mustEntries("2025-12-01T04:00", "2025-12-01T06:00", context()))
		want := []overtimeRow{
			{"2025-12-01", "04:00:00", "05:00:00", "1.0000", nil, false},
			{"2025-12-01", "04:00:00", "05:00:00", "1.0000", stringPtr("50.0000"), true},
			{"2025-12-01", "05:00:00", "06:00:00", "1.0000", nil, false},
			{"2025-12-01", "05:00:00", "06:00:00", "1.0000", stringPtr("50.0000"), true},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("rows = %+v, want %+v", got, want)
		}
	})

	// `overtime-saturday-two-allowance-slots`: the 50% row, then the 75% one, each rounded up on
	// its own.
	t.Run("crosses two Saturday slots without merging them", func(t *testing.T) {
		got := rows(mustEntries("2025-12-06T21:00", "2025-12-06T23:30", context()))
		formatted := make([]string, len(got))
		for i, row := range got {
			percentage := "null"
			if row.Percentage != nil {
				percentage = *row.Percentage
			}
			formatted[i] = fmt.Sprintf("%s-%s %s", row.TimeFrom, row.TimeTo, percentage)
		}
		want := []string{
			"21:00:00-22:00:00 null",
			"21:00:00-22:00:00 50.0000",
			"22:00:00-23:00:00 null",
			"22:00:00-23:00:00 75.0000",
			"23:00:00-23:30:00 null",
			"23:00:00-23:30:00 75.0000",
		}
		if !reflect.DeepEqual(formatted, want) {
			t.Errorf("rows = %v, want %v", formatted, want)
		}
	})

	// `overtime-rounds-each-rate-row-up`: 10 minutes either side of the hour is 2 hours, not 1.
	t.Run("rounds each sub-segment up to a whole hour on its own", func(t *testing.T) {
		entries := mustEntries("2025-12-01T04:50", "2025-12-01T05:10", context())
		var hours []string
		for _, row := range rows(entries) {
			if !row.Allowance {
				hours = append(hours, row.Hours)
			}
		}
		want := []string{"1.0000", "1.0000"}
		if !reflect.DeepEqual(hours, want) {
			t.Errorf("hours = %v, want %v", hours, want)
		}
	})

	// `overtime-crosses-midnight`: the Saturday rates survive midnight, and the date moves on.
	t.Run("splits at midnight and keeps the day the incident started", func(t *testing.T) {
		got := rows(mustEntries("2025-12-06T23:00", "2025-12-07T01:00", context()))
		want := []overtimeRow{
			{"2025-12-06", "23:00:00", "00:00:00", "1.0000", nil, false},
			{"2025-12-06", "23:00:00", "00:00:00", "1.0000", stringPtr("75.0000"), true},
			{"2025-12-07", "00:00:00", "01:00:00", "1.0000", nil, false},
			{"2025-12-07", "00:00:00", "01:00:00", "1.0000", stringPtr("50.0000"), true},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("rows = %+v, want %+v", got, want)
		}
	})

	// `overtime-uses-the-profile-work-window`: a 0% slot emits the base line and no allowance line.
	t.Run("emits no allowance line for a 0% slot", func(t *testing.T) {
		ctx := context()
		ctx.WorkStart = mustTime(t, "08:00:00")
		ctx.WorkEnd = mustTime(t, "16:00:00")
		got := rows(mustEntries("2025-12-01T15:00", "2025-12-01T17:00", ctx))
		want := []overtimeRow{
			{"2025-12-01", "16:00:00", "17:00:00", "1.0000", nil, false},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("rows = %+v, want %+v", got, want)
		}
	})

	// An incident wholly inside the work window has no segments and is refused.
	t.Run("refuses an incident that falls entirely inside working hours", func(t *testing.T) {
		_, err := CalculateOvertimeEntries(incident("2025-12-01T10:00", "2025-12-01T12:00"), context())
		var appErr *AppError
		if !errors.As(err, &appErr) {
			t.Fatalf("error = %v, want *AppError", err)
		}
		if appErr.Code != "INCIDENT_DURING_WORKING_HOURS" ||
			appErr.Message != "All hours fall within working hours" {
			t.Errorf("error = %+v", appErr)
		}
	})

	// A non-working day is the whole incident, priced by that day's own slots.
	t.Run("pays the whole incident on a non-working day at that day’s rates", func(t *testing.T) {
		got := rows(mustEntries("2025-12-06T09:00", "2025-12-06T10:30", context()))
		want := []overtimeRow{
			{"2025-12-06", "09:00:00", "10:00:00", "1.0000", nil, false},
			{"2025-12-06", "09:00:00", "10:00:00", "1.0000", stringPtr("50.0000"), true},
			{"2025-12-06", "10:00:00", "10:30:00", "1.0000", nil, false},
			{"2025-12-06", "10:00:00", "10:30:00", "1.0000", stringPtr("50.0000"), true},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("rows = %+v, want %+v", got, want)
		}
	})

	t.Run("uses the Sunday/Holiday slots on a holiday, whatever weekday it falls on", func(t *testing.T) {
		ctx := context()
		ctx.HolidayDates = map[string]bool{"2025-12-02": true}
		got := rows(mustEntries("2025-12-02T04:00", "2025-12-02T05:00", ctx))
		percentages := make([]string, len(got))
		for i, row := range got {
			if row.Percentage == nil {
				percentages[i] = "null"
			} else {
				percentages[i] = *row.Percentage
			}
		}
		want := []string{"null", "100.0000"}
		if !reflect.DeepEqual(percentages, want) {
			t.Errorf("percentages = %v, want %v", percentages, want)
		}
	})
}
