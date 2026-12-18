package domain

import "testing"

func mustDate(t *testing.T, text string) LocalDate {
	t.Helper()
	value, err := ParseLocalDate(text)
	if err != nil {
		t.Fatalf("ParseLocalDate(%q): %v", text, err)
	}
	return value
}

func mustTime(t *testing.T, text string) LocalTime {
	t.Helper()
	value, err := ParseLocalTime(text)
	if err != nil {
		t.Fatalf("ParseLocalTime(%q): %v", text, err)
	}
	return value
}

func mustDateTime(t *testing.T, text string) LocalDateTime {
	t.Helper()
	value, err := ParseLocalDateTime(text)
	if err != nil {
		t.Fatalf("ParseLocalDateTime(%q): %v", text, err)
	}
	return value
}

func TestLocalDates(t *testing.T) {
	t.Run("round-trips the stored text", func(t *testing.T) {
		if got := FormatLocalDate(mustDate(t, "2026-12-01")); got != "2026-12-01" {
			t.Errorf("round trip = %s", got)
		}
		date, err := NewLocalDate(999, 1, 2)
		if err != nil {
			t.Fatal(err)
		}
		if got := FormatLocalDate(date); got != "0999-01-02" {
			t.Errorf("FormatLocalDate = %s, want 0999-01-02", got)
		}
	})

	t.Run("keeps the day the calendar has, instead of rolling an impossible date over", func(t *testing.T) {
		for _, text := range []string{"2026-02-30", "2026-13-01", "2026-1-01", "01-01-2026"} {
			if _, err := ParseLocalDate(text); err == nil {
				t.Errorf("ParseLocalDate(%q) succeeded, want error", text)
			}
		}
		if _, err := NewLocalDate(2026, 2, 29); err == nil {
			t.Error("NewLocalDate(2026, 2, 29) succeeded, want error")
		}
		if _, err := ParseLocalDate("2026-13-01"); err == nil || err.Error() != "month must be an integer between 1 and 12: 13" {
			t.Errorf("month error = %v", err)
		}
	})

	addCases := []struct {
		day  string
		days int
		want string
	}{
		{"2026-01-01", 1, "2026-01-02"},
		{"2026-02-28", 1, "2026-03-01"},
		{"2028-02-28", 1, "2028-02-29"},
		{"2026-03-28", 1, "2026-03-29"},
		{"2026-03-29", 1, "2026-03-30"},
		{"2026-10-24", 1, "2026-10-25"},
		{"2026-10-25", 1, "2026-10-26"},
		{"2026-12-31", 1, "2027-01-01"},
		{"2026-12-01", -1, "2026-11-30"},
		{"2026-01-01", -1, "2025-12-31"},
		{"2026-01-05", 7, "2026-01-12"},
	}
	for _, tc := range addCases {
		t.Run("adds days to "+tc.day, func(t *testing.T) {
			got, err := AddDays(mustDate(t, tc.day), tc.days)
			if err != nil {
				t.Fatalf("AddDays: %v", err)
			}
			if formatted := FormatLocalDate(got); formatted != tc.want {
				t.Errorf("addDays(%s, %d) = %s, want %s", tc.day, tc.days, formatted, tc.want)
			}
		})
	}

	t.Run("counts whole calendar days, including the 23- and 25-hour ones", func(t *testing.T) {
		cases := []struct {
			from string
			to   string
			want int
		}{
			{"2026-03-28", "2026-03-30", 2},
			{"2026-10-24", "2026-10-26", 2},
			{"2026-01-01", "2027-01-01", 365},
			{"2028-01-01", "2029-01-01", 366},
		}
		for _, tc := range cases {
			if got := DaysBetween(mustDate(t, tc.from), mustDate(t, tc.to)); got != tc.want {
				t.Errorf("daysBetween(%s, %s) = %d, want %d", tc.from, tc.to, got, tc.want)
			}
		}
	})

	weekdayCases := []struct {
		day  string
		want DayOfWeek
	}{
		{"1970-01-01", Thursday},
		{"2000-01-01", Saturday},
		{"2025-12-01", Monday},
		{"2026-03-29", Sunday},
		{"2026-10-25", Sunday},
		{"2026-12-31", Thursday},
	}
	for _, tc := range weekdayCases {
		t.Run("names the weekday of "+tc.day, func(t *testing.T) {
			if got := Weekday(mustDate(t, tc.day)); got != tc.want {
				t.Errorf("weekday(%s) = %s, want %s", tc.day, got, tc.want)
			}
		})
	}

	t.Run("orders calendar dates chronologically", func(t *testing.T) {
		earlier := mustDate(t, "2026-03-28")
		later := mustDate(t, "2026-03-29")
		if CompareLocalDates(earlier, later) >= 0 {
			t.Error("earlier should compare less than later")
		}
		if CompareLocalDates(later, earlier) <= 0 {
			t.Error("later should compare greater than earlier")
		}
		if CompareLocalDates(later, mustDate(t, "2026-03-29")) != 0 {
			t.Error("same date should compare equal")
		}
	})

	t.Run("knows the leap-year rule the app calendar uses", func(t *testing.T) {
		for i, want := range []bool{false, true, true, false} {
			year := []int{2026, 2028, 2000, 1900}[i]
			if got := IsLeapYear(year); got != want {
				t.Errorf("IsLeapYear(%d) = %v, want %v", year, got, want)
			}
		}
	})
}

func TestLocalTimes(t *testing.T) {
	t.Run("round-trips the stored text, seconds and all", func(t *testing.T) {
		if got := FormatLocalTimeWithSeconds(mustTime(t, "09:00:00")); got != "09:00:00" {
			t.Errorf("with seconds = %s", got)
		}
		if got := FormatLocalTime(mustTime(t, "09:00")); got != "09:00" {
			t.Errorf("09:00 = %s", got)
		}
		if got := FormatLocalTime(mustTime(t, "09:00:37.527185")); got != "09:00:37.527185" {
			t.Errorf("fraction = %s", got)
		}
		if FormatLocalTimeWithSeconds(mustTime(t, "09:00:00")) == "09:00" {
			t.Error("withSeconds should not omit seconds")
		}
	})

	t.Run("rejects a time of day that does not exist", func(t *testing.T) {
		for _, text := range []string{"24:00", "09:60", "9:00", "09:00:00.1234567890"} {
			if _, err := ParseLocalTime(text); err == nil {
				t.Errorf("ParseLocalTime(%q) succeeded, want error", text)
			}
		}
		if _, err := ParseLocalTime("24:00"); err == nil || err.Error() != "hour must be an integer between 0 and 23: 24" {
			t.Errorf("hour error = %v", err)
		}
	})

	t.Run("keeps the app helpers the standby calculation depends on", func(t *testing.T) {
		if got := MinutesOfDay(mustTime(t, "17:20:00")); got != 17*60+20 {
			t.Errorf("MinutesOfDay = %d", got)
		}
		if got := HoursAsDouble(mustTime(t, "09:00:00")); got != 9 {
			t.Errorf("HoursAsDouble 09:00 = %v", got)
		}
		if got := HoursAsDouble(mustTime(t, "09:30:00")); got != 9.5 {
			t.Errorf("HoursAsDouble 09:30 = %v", got)
		}
		if got := HoursAsDouble(mustTime(t, "17:20:00")); got != 17+20.0/60.0 {
			t.Errorf("HoursAsDouble 17:20 = %v, want %v", got, 17+20.0/60.0)
		}
	})

	t.Run("compares fractional seconds by value, at the nanosecond precision app compares them", func(t *testing.T) {
		if got := CompareLocalTimes(mustTime(t, "09:00:00.5"), mustTime(t, "09:00:00.50")); got != 0 {
			t.Errorf(".5 vs .50 = %d", got)
		}
		if got := CompareLocalTimes(mustTime(t, "09:00:00"), mustTime(t, "09:00:00.0")); got != 0 {
			t.Errorf("no fraction vs .0 = %d", got)
		}
		if got := CompareLocalTimes(mustTime(t, "09:00:00.500"), mustTime(t, "09:00:00.5")); got != 0 {
			t.Errorf(".500 vs .5 = %d", got)
		}
		if got := CompareLocalTimes(mustTime(t, "09:00:00.5"), mustTime(t, "09:00:00.51")); got >= 0 {
			t.Errorf(".5 vs .51 = %d, want < 0", got)
		}
		if got := CompareLocalTimes(mustTime(t, "09:00:00.51"), mustTime(t, "09:00:00.5")); got <= 0 {
			t.Errorf(".51 vs .5 = %d, want > 0", got)
		}
	})

	t.Run("keeps each fraction as written, so comparing by value never rewrites the stored text", func(t *testing.T) {
		if got := FormatLocalTime(mustTime(t, "09:00:00.5")); got != "09:00:00.5" {
			t.Errorf(".5 formatted = %s", got)
		}
		if got := FormatLocalTime(mustTime(t, "09:00:00.50")); got != "09:00:00.50" {
			t.Errorf(".50 formatted = %s", got)
		}
	})
}

func TestLocalDateTimes(t *testing.T) {
	for _, text := range []string{
		"1970-01-01T00:00",
		"2026-12-01T15:36",
		"2026-12-01T15:36:37",
		"2026-12-01T15:36:37.527185",
	} {
		t.Run("round-trips "+text+" exactly, sub-minute part included", func(t *testing.T) {
			if got := FormatLocalDateTime(mustDateTime(t, text)); got != text {
				t.Errorf("round trip = %s, want %s", got, text)
			}
		})
	}

	t.Run("rejects a date-time that is not the stored form", func(t *testing.T) {
		for _, text := range []string{
			"2026-12-01 15:36",
			"2026-12-01",
			"2026-02-30T10:00",
			"2026-12-01T24:00",
		} {
			if _, err := ParseLocalDateTime(text); err == nil {
				t.Errorf("ParseLocalDateTime(%q) succeeded, want error", text)
			}
		}
		if _, err := ParseLocalDateTime("2026-12-01 15:36"); err == nil || err.Error() != `not an ISO local date-time: "2026-12-01 15:36"` {
			t.Errorf("message = %v", err)
		}
	})

	t.Run("compares wall-clock values, so the repeated October hour compares equal to itself", func(t *testing.T) {
		first := mustDateTime(t, "2026-10-25T02:30")
		second := mustDateTime(t, "2026-10-25T02:30")
		if CompareLocalDateTimes(first, second) != 0 {
			t.Error("same wall clock should compare equal")
		}
		if CompareLocalDateTimes(first, mustDateTime(t, "2026-10-25T02:31")) >= 0 {
			t.Error("earlier minute should compare less")
		}
		if CompareLocalDateTimes(mustDateTime(t, "2026-10-25T02:30"), mustDateTime(t, "2026-12-01T00:00")) >= 0 {
			t.Error("earlier date should compare less")
		}
	})

	t.Run("treats one value written with two precisions as the same date-time", func(t *testing.T) {
		if !IsSameLocalDateTime(mustDateTime(t, "2026-12-01T15:36:37.5"), mustDateTime(t, "2026-12-01T15:36:37.50")) {
			t.Error(".5 and .50 should be the same date-time")
		}
		if !IsSameLocalDateTime(mustDateTime(t, "2026-12-01T15:36:00"), mustDateTime(t, "2026-12-01T15:36:00.0")) {
			t.Error(":00 and :00.0 should be the same date-time")
		}
	})
}
