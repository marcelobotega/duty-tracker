package domain

import (
	"reflect"
	"testing"
	"time"
)

func TestStandbyHours(t *testing.T) {
	workWindow := WorkWindow{Start: mustTime(t, "09:00:00"), End: mustTime(t, "17:00:00")}

	period := func(start, end string) StandbyPeriod {
		return StandbyPeriod{Start: mustDateTime(t, start), End: mustDateTime(t, end)}
	}
	hours := func(raw float64) string {
		return Format(StandbyHours(raw), HoursScale)
	}
	dayHours := func(standby StandbyPeriod, day string, workingDay bool) string {
		return hours(RawStandbyHours(standby, mustDate(t, day), workingDay, workWindow))
	}
	totalHours := func(standby StandbyPeriod, workingDays []DayOfWeek) float64 {
		days := DaysBetween(standby.Start.Date, standby.End.Date)
		total := 0.0
		for offset := 0; offset <= days; offset++ {
			day, err := AddDays(standby.Start.Date, offset)
			if err != nil {
				t.Fatal(err)
			}
			weekday := Weekday(day)
			workingDay := false
			for _, candidate := range workingDays {
				if candidate == weekday {
					workingDay = true
					break
				}
			}
			total += RawStandbyHours(standby, day, workingDay, workWindow)
		}
		return total
	}
	civilDayHours := func(day, fromOffset, toOffset string) int {
		nextDate, err := AddDays(mustDate(t, day), 1)
		if err != nil {
			t.Fatal(err)
		}
		next := FormatLocalDate(nextDate)
		from, err := time.Parse(time.RFC3339, day+"T00:00:00"+fromOffset)
		if err != nil {
			t.Fatal(err)
		}
		to, err := time.Parse(time.RFC3339, next+"T00:00:00"+toOffset)
		if err != nil {
			t.Fatal(err)
		}
		return int(to.Sub(from).Hours())
	}

	// `standby-single-day-period`: a period that starts and ends on one day is the elapsed hours.
	t.Run("is the elapsed hours when the period sits inside one day", func(t *testing.T) {
		standby := period("2025-12-03T08:00", "2025-12-03T18:00")
		if got := dayHours(standby, "2025-12-03", true); got != "10.0000" {
			t.Errorf("hours = %s, want 10.0000", got)
		}
	})

	// `standby-full-week-mon-to-fri`: a Monday 14:00 to Monday 14:00 week.
	t.Run("is the part of the first day outside the work window", func(t *testing.T) {
		standby := period("2025-12-01T14:00", "2025-12-08T14:00")
		if got := dayHours(standby, "2025-12-01", true); got != "7.0000" {
			t.Errorf("hours = %s, want 7.0000", got)
		}
	})

	t.Run("is the part of the last day before the work window", func(t *testing.T) {
		standby := period("2025-12-01T14:00", "2025-12-08T14:00")
		if got := dayHours(standby, "2025-12-08", true); got != "9.0000" {
			t.Errorf("hours = %s, want 9.0000", got)
		}
	})

	t.Run("is a whole day in the middle, before the caller applies the 15-hour cap (#494)", func(t *testing.T) {
		standby := period("2025-12-01T14:00", "2025-12-08T14:00")
		if got := dayHours(standby, "2025-12-02", true); got != "24.0000" {
			t.Errorf("hours = %s, want 24.0000", got)
		}
		if got := dayHours(standby, "2025-12-06", false); got != "24.0000" {
			t.Errorf("hours = %s, want 24.0000", got)
		}
	})

	// `standby-part-time-tuesday-to-saturday`: the boundary Mondays are non-working days.
	t.Run("is the rest of the day when a boundary day is not a working day", func(t *testing.T) {
		standby := period("2025-12-01T14:00", "2025-12-08T14:00")
		if got := dayHours(standby, "2025-12-01", false); got != "10.0000" {
			t.Errorf("hours = %s, want 10.0000", got)
		}
		if got := dayHours(standby, "2025-12-08", false); got != "14.0000" {
			t.Errorf("hours = %s, want 14.0000", got)
		}
	})

	t.Run("goes through the double-then-decimal path for handovers at a minute past the hour", func(t *testing.T) {
		standby := period("2026-01-05T08:10", "2026-01-19T17:20")
		if got := dayHours(standby, "2026-01-05", true); got != "7.8333" {
			t.Errorf("hours = %s, want 7.8333", got)
		}
		if got := dayHours(standby, "2026-01-19", true); got != "9.3333" {
			t.Errorf("hours = %s, want 9.3333", got)
		}
		if got := dayHours(period("2026-01-05T09:10", "2026-01-06T00:00"), "2026-01-05", false); got != "14.8333" {
			t.Errorf("hours = %s, want 14.8333", got)
		}
	})

	t.Run("across daylight saving", func(t *testing.T) {
		workingDays := []DayOfWeek{Monday, Tuesday, Wednesday, Thursday, Friday}

		t.Run("pays a whole day on the 23-hour spring-forward Sunday", func(t *testing.T) {
			standby := period("2026-03-28T22:00", "2026-03-30T06:00")
			if got := civilDayHours("2026-03-29", "+01:00", "+02:00"); got != 23 {
				t.Errorf("civil day hours = %d, want 23", got)
			}
			if got := Weekday(mustDate(t, "2026-03-29")); got != Sunday {
				t.Errorf("weekday = %s, want SUNDAY", got)
			}
			if got := dayHours(standby, "2026-03-29", false); got != "24.0000" {
				t.Errorf("hours = %s, want 24.0000", got)
			}
			if got := totalHours(standby, workingDays); got != 32 {
				t.Errorf("total hours = %v, want 32", got)
			}
		})

		t.Run("pays a whole day on the 25-hour autumn-back Sunday", func(t *testing.T) {
			standby := period("2026-10-24T22:00", "2026-10-26T06:00")
			if got := civilDayHours("2026-10-25", "+02:00", "+01:00"); got != 25 {
				t.Errorf("civil day hours = %d, want 25", got)
			}
			if got := Weekday(mustDate(t, "2026-10-25")); got != Sunday {
				t.Errorf("weekday = %s, want SUNDAY", got)
			}
			if got := dayHours(standby, "2026-10-25", false); got != "24.0000" {
				t.Errorf("hours = %s, want 24.0000", got)
			}
			if got := totalHours(standby, workingDays); got != 32 {
				t.Errorf("total hours = %v, want 32", got)
			}
		})

		t.Run("walks both DST weekends without losing or gaining an hour", func(t *testing.T) {
			spring := period("2026-03-28T22:00", "2026-03-30T06:00")
			autumn := period("2026-10-24T22:00", "2026-10-26T06:00")

			springTotal := totalHours(spring, workingDays)
			autumnTotal := totalHours(autumn, workingDays)
			if springTotal != 32 || autumnTotal != 32 {
				t.Errorf("totals = [%v %v], want [32 32]", springTotal, autumnTotal)
			}
			if a, b := dayHours(spring, "2026-03-28", false), dayHours(autumn, "2026-10-24", false); a != b {
				t.Errorf("start days = %s vs %s, want equal", a, b)
			}
			if a, b := dayHours(spring, "2026-03-30", true), dayHours(autumn, "2026-10-26", true); a != b {
				t.Errorf("end days = %s vs %s, want equal", a, b)
			}
		})
	})
}

func TestStandbyDayEntries(t *testing.T) {
	workWindow := WorkWindow{Start: mustTime(t, "09:00:00"), End: mustTime(t, "17:00:00")}
	workingDays := []DayOfWeek{Monday, Tuesday, Wednesday, Thursday, Friday}

	type row struct {
		Date     string
		DayLabel string
		Hours    string
		RateType StandbyRateType
		Capped   bool
	}

	entries := func(start, end string, days []DayOfWeek, holidays ...string) []row {
		t.Helper()
		holidayDates := make(map[string]bool, len(holidays))
		for _, holiday := range holidays {
			holidayDates[holiday] = true
		}
		got, err := StandbyDayEntries(
			StandbyPeriod{Start: mustDateTime(t, start), End: mustDateTime(t, end)},
			days,
			holidayDates,
			workWindow,
		)
		if err != nil {
			t.Fatalf("StandbyDayEntries: %v", err)
		}
		rows := make([]row, len(got))
		for i, entry := range got {
			rows[i] = row{
				Date:     FormatLocalDate(entry.Date),
				DayLabel: entry.DayLabel,
				Hours:    Format(entry.Hours, HoursScale),
				RateType: entry.RateType,
				Capped:   entry.Capped,
			}
		}
		return rows
	}

	// `standby-full-week-mon-to-fri`: the cap, the two uncapped weekend days, both rate types.
	t.Run("caps an interior working day at 15 and reports the cap", func(t *testing.T) {
		week := entries("2025-12-01T14:00", "2025-12-08T14:00", workingDays)
		if len(week) != 8 {
			t.Fatalf("len(week) = %d, want 8", len(week))
		}
		cases := []struct {
			index int
			want  row
		}{
			{0, row{"2025-12-01", "Monday", "7.0000", StandbyRateWeekdaySaturday, false}},
			{1, row{"2025-12-02", "Tuesday", "15.0000", StandbyRateWeekdaySaturday, true}},
			{5, row{"2025-12-06", "Saturday", "24.0000", StandbyRateWeekdaySaturday, false}},
			{6, row{"2025-12-07", "Sunday", "24.0000", StandbyRateSundayHoliday, false}},
			{7, row{"2025-12-08", "Monday", "9.0000", StandbyRateWeekdaySaturday, false}},
		}
		for _, tc := range cases {
			if !reflect.DeepEqual(week[tc.index], tc.want) {
				t.Errorf("week[%d] = %+v, want %+v", tc.index, week[tc.index], tc.want)
			}
		}
	})

	// `standby-holiday-removes-the-15-hour-cap`: a holiday is 24 hours at the Sunday/Holiday rate.
	t.Run("turns a working-day holiday into an uncapped Sunday/Holiday day", func(t *testing.T) {
		week := entries("2025-12-01T14:00", "2025-12-08T14:00", workingDays, "2025-12-02")
		want := row{"2025-12-02", "Holiday", "24.0000", StandbyRateSundayHoliday, false}
		if len(week) < 2 || !reflect.DeepEqual(week[1], want) {
			t.Errorf("week[1] = %+v, want %+v", week[1], want)
		}
	})

	// The `doc/` disagreement the fixtures record: a Sunday the profile works is capped like any day.
	t.Run("caps a Sunday the profile works, at the Sunday/Holiday rate", func(t *testing.T) {
		week := entries("2025-12-01T14:00", "2025-12-08T14:00", []DayOfWeek{Saturday, Sunday})
		want := row{"2025-12-07", "Sunday", "15.0000", StandbyRateSundayHoliday, true}
		if len(week) < 7 || !reflect.DeepEqual(week[6], want) {
			t.Errorf("week[6] = %+v, want %+v", week[6], want)
		}
	})

	// `standby-weekend-shift-worker`: a non-working weekday is 24 hours on the Monday–Saturday rate.
	t.Run("pays a non-working weekday 24 hours on the Monday–Saturday rate", func(t *testing.T) {
		week := entries("2025-12-01T14:00", "2025-12-08T14:00", []DayOfWeek{Saturday, Sunday})
		want := row{"2025-12-02", "Tuesday", "24.0000", StandbyRateWeekdaySaturday, false}
		if len(week) < 2 || !reflect.DeepEqual(week[1], want) {
			t.Errorf("week[1] = %+v, want %+v", week[1], want)
		}
	})

	// `standby-single-day-period`: a period inside one day is the elapsed hours, cap or no cap.
	t.Run("keeps a single-day period at its elapsed hours", func(t *testing.T) {
		got := entries("2025-12-03T08:00", "2025-12-03T18:00", workingDays)
		want := []row{{"2025-12-03", "Wednesday", "10.0000", StandbyRateWeekdaySaturday, false}}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("entries = %+v, want %+v", got, want)
		}
	})
}
