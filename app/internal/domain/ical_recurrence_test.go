package domain

import (
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestParseICalRecurFields(t *testing.T) {
	rule, err := parseICalRecur(
		"FREQ=DAILY;UNTIL=20260110T090000Z;COUNT=5;INTERVAL=2;BYDAY=MO,-1FR;" +
			"BYMONTH=1,12;BYMONTHDAY=1,-1;BYYEARDAY=1,-1;BYWEEKNO=1;BYHOUR=9,10;" +
			"BYMINUTE=30;BYSECOND=5,15;BYSETPOS=1,-1;WKST=SU;X-IGNORED=1",
	)
	if err != nil {
		t.Fatalf("parseICalRecur: %v", err)
	}
	if rule.until == nil {
		t.Fatal("until = nil, want 2026-01-10 09:00:00 UTC")
	}
	until := FormatLocalDate(rule.until.date) + " " + FormatLocalTimeWithSeconds(rule.until.time)
	checks := []struct {
		name string
		got  any
		want any
	}{
		{"freq", rule.freq, "DAILY"},
		{"interval", rule.interval, 2},
		{"until", until, "2026-01-10 09:00:00"},
		{"byDay", rule.byDay, []icalByDay{{weekday: time.Monday}, {ordinal: -1, weekday: time.Friday}}},
		{"byMonth", rule.byMonth, []int{1, 12}},
		{"byMonthDay", rule.byMonthDay, []int{1, -1}},
		{"byYearDay", rule.byYearDay, []int{1, -1}},
		{"byWeekNo", rule.byWeekNo, []int{1}},
		{"byHour", rule.byHour, []int{9, 10}},
		{"byMinute", rule.byMinute, []int{30}},
		{"bySecond", rule.bySecond, []int{5, 15}},
		{"bySetPos", rule.bySetPos, []int{1, -1}},
		{"weekStart", rule.weekStart, time.Sunday},
	}
	for _, check := range checks {
		if !reflect.DeepEqual(check.got, check.want) {
			t.Errorf("%s = %+v, want %+v", check.name, check.got, check.want)
		}
	}
	if rule.count == nil || *rule.count != 5 {
		t.Errorf("count = %v, want 5", rule.count)
	}

	defaults, err := parseICalRecur("FREQ=WEEKLY")
	if err != nil {
		t.Fatalf("parseICalRecur defaults: %v", err)
	}
	if defaults.interval != 1 || defaults.weekStart != time.Monday {
		t.Errorf("defaults = %+v", defaults)
	}
}

func TestParseICalRecurRefusals(t *testing.T) {
	for _, value := range []string{
		"",
		"FREQ=DAILY;bad",
		"FREQ=SOMETIMES",
		"FREQ=DAILY;COUNT=-1",
		"FREQ=DAILY;INTERVAL=0",
		"FREQ=WEEKLY;BYDAY=ZZ",
		"FREQ=WEEKLY;BYDAY=0MO",
		"FREQ=DAILY;BYMONTH=13",
		"FREQ=DAILY;BYMONTHDAY=0",
		"FREQ=DAILY;BYYEARDAY=400",
		"FREQ=DAILY;BYWEEKNO=54",
		"FREQ=DAILY;BYHOUR=24",
		"FREQ=DAILY;BYMINUTE=60",
		"FREQ=DAILY;BYSECOND=60",
		"FREQ=DAILY;BYSETPOS=0",
		"FREQ=DAILY;WKST=XX",
		"BYMONTH=1",
		"FREQ=DAILY;UNTIL=not-a-date",
	} {
		if _, err := parseICalRecur(value); err == nil {
			t.Errorf("parseICalRecur(%q) succeeded, want error", value)
		}
	}
}

func recurrenceStarts(t *testing.T, rr, date, timeOfDay string, limit int) []string {
	t.Helper()

	rule, err := parseICalRecur(rr)
	if err != nil {
		t.Fatalf("parseICalRecur(%q): %v", rr, err)
	}
	dtstart := icalTime{date: mustDate(t, date), time: mustTime(t, timeOfDay)}
	it := newRecurrenceIterator(dtstart, rule)
	var got []string
	for len(got) < limit {
		next, ok, err := it.next()
		if err != nil {
			t.Fatalf("next(%q): %v", rr, err)
		}
		if !ok {
			break
		}
		got = append(got, FormatLocalDate(next.date)+" "+FormatLocalTimeWithSeconds(next.time))
	}

	return got
}

func TestRecurrenceIteratorExpandsRules(t *testing.T) {
	cases := []struct {
		name      string
		rule      string
		startDate string
		startTime string
		limit     int
		want      []string
	}{
		{
			name:      "daily count",
			rule:      "FREQ=DAILY;COUNT=3",
			startDate: "2026-01-05",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:00:00",
				"2026-01-06 09:00:00",
				"2026-01-07 09:00:00",
			},
		},
		{
			name:      "daily until stops the series",
			rule:      "FREQ=DAILY;UNTIL=20260106T090000",
			startDate: "2026-01-05",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:00:00",
				"2026-01-06 09:00:00",
			},
		},
		{
			name:      "daily skips months outside BYMONTH",
			rule:      "FREQ=DAILY;BYMONTH=12;COUNT=1",
			startDate: "2026-01-05",
			startTime: "09:00:00",
			limit:     10,
			want:      []string{"2026-12-01 09:00:00"},
		},
		{
			name:      "weekly with BYDAY",
			rule:      "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4",
			startDate: "2026-01-05",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:00:00",
				"2026-01-07 09:00:00",
				"2026-01-12 09:00:00",
				"2026-01-14 09:00:00",
			},
		},
		{
			name:      "weekly without BYDAY repeats DTSTART's weekday",
			rule:      "FREQ=WEEKLY;COUNT=2",
			startDate: "2026-01-07",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-07 09:00:00",
				"2026-01-14 09:00:00",
			},
		},
		{
			name:      "monthly BYMONTHDAY positive and negative",
			rule:      "FREQ=MONTHLY;BYMONTHDAY=1,-1;COUNT=4",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-01 09:00:00",
				"2026-01-31 09:00:00",
				"2026-02-01 09:00:00",
				"2026-02-28 09:00:00",
			},
		},
		{
			name:      "monthly BYDAY ordinals",
			rule:      "FREQ=MONTHLY;BYDAY=MO,2MO,-1FR;COUNT=5",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:00:00",
				"2026-01-12 09:00:00",
				"2026-01-19 09:00:00",
				"2026-01-26 09:00:00",
				"2026-01-30 09:00:00",
			},
		},
		{
			name:      "monthly BYMONTH skips other months",
			rule:      "FREQ=MONTHLY;BYMONTH=6;COUNT=2",
			startDate: "2026-01-15",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-06-15 09:00:00",
				"2027-06-15 09:00:00",
			},
		},
		{
			name:      "yearly BYYEARDAY positive and negative",
			rule:      "FREQ=YEARLY;BYYEARDAY=1,-1;COUNT=4",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-01 09:00:00",
				"2026-12-31 09:00:00",
				"2027-01-01 09:00:00",
				"2027-12-31 09:00:00",
			},
		},
		{
			name:      "yearly leap day",
			rule:      "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=1",
			startDate: "2024-01-01",
			startTime: "09:00:00",
			limit:     10,
			want:      []string{"2024-02-29 09:00:00"},
		},
		{
			name:      "yearly BYMONTHDAY without BYMONTH expands every month",
			rule:      "FREQ=YEARLY;BYMONTHDAY=15;COUNT=2",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-15 09:00:00",
				"2026-02-15 09:00:00",
			},
		},
		{
			name:      "yearly BYDAY expands every month",
			rule:      "FREQ=YEARLY;BYDAY=1MO;COUNT=2",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:00:00",
				"2026-02-02 09:00:00",
			},
		},
		{
			name:      "BYSETPOS selects first and last candidates",
			rule:      "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=4",
			startDate: "2026-01-01",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-01 09:00:00",
				"2026-01-30 09:00:00",
				"2026-02-02 09:00:00",
				"2026-02-27 09:00:00",
			},
		},
		{
			name:      "BYHOUR BYMINUTE BYSECOND expand times",
			rule:      "FREQ=DAILY;BYHOUR=9,10;BYMINUTE=15,30;BYSECOND=5;COUNT=3",
			startDate: "2026-01-05",
			startTime: "09:00:00",
			limit:     10,
			want: []string{
				"2026-01-05 09:15:05",
				"2026-01-05 09:30:05",
				"2026-01-05 10:15:05",
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := recurrenceStarts(t, tc.rule, tc.startDate, tc.startTime, tc.limit)
			if strings.Join(got, "\n") != strings.Join(tc.want, "\n") {
				t.Errorf("starts = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestRecurrenceIteratorRefusals(t *testing.T) {
	t.Run("candidates before DTSTART are dropped", func(t *testing.T) {
		it := &recurrenceIterator{
			dtstart: icalTime{date: mustDate(t, "2026-01-05"), time: mustTime(t, "09:00:00")},
		}
		if it.acceptPending(icalTime{date: mustDate(t, "2026-01-04"), time: mustTime(t, "09:00:00")}) {
			t.Error("acceptPending accepted a candidate before DTSTART")
		}
	})

	t.Run("unsupported frequency", func(t *testing.T) {
		it := newRecurrenceIterator(
			icalTime{date: mustDate(t, "2026-01-05"), time: mustTime(t, "09:00:00")},
			&icalRecur{freq: "HOURLY", interval: 1},
		)
		if _, ok, err := it.next(); err == nil || ok {
			t.Fatalf("next = (%v, %v), want an unsupported frequency error", ok, err)
		}
	})

	t.Run("impossible rule stops after the try limit", func(t *testing.T) {
		rule, err := parseICalRecur("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30;COUNT=1")
		if err != nil {
			t.Fatal(err)
		}
		it := newRecurrenceIterator(
			icalTime{date: mustDate(t, "2026-01-01"), time: mustTime(t, "09:00:00")},
			rule,
		)
		_, _, err = it.next()
		if err == nil || !strings.Contains(err.Error(), "max tries") {
			t.Fatalf("err = %v, want max tries error", err)
		}
	})
}

func TestDateFilters(t *testing.T) {
	date := mustDate(t, "2026-01-10")
	cases := []struct {
		name string
		rule icalRecur
		want bool
	}{
		{"empty filters", icalRecur{}, true},
		{"BYMONTH hit", icalRecur{byMonth: []int{1, 2}}, true},
		{"BYMONTH miss", icalRecur{byMonth: []int{2}}, false},
		{"BYMONTHDAY negative hit", icalRecur{byMonthDay: []int{-22}}, true},
		{"BYMONTHDAY miss", icalRecur{byMonthDay: []int{11}}, false},
		{"BYDAY hit", icalRecur{byDay: []icalByDay{{weekday: time.Saturday}}}, true},
		{"BYDAY miss", icalRecur{byDay: []icalByDay{{weekday: time.Sunday}}}, false},
		{"BYYEARDAY hit", icalRecur{byYearDay: []int{10}}, true},
		{"BYYEARDAY negative hit", icalRecur{byYearDay: []int{-356}}, true},
		{"BYYEARDAY miss", icalRecur{byYearDay: []int{11}}, false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			it := &recurrenceIterator{rule: &tc.rule}
			if got := it.matchesDateFilters(date); got != tc.want {
				t.Errorf("matchesDateFilters = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestDateExpansionEdges(t *testing.T) {
	if got := expandMonthlyDates(0, 1, 1, &icalRecur{}); got != nil {
		t.Errorf("year 0 months = %v, want nil", got)
	}
	if got := expandMonthlyDates(2026, 13, 1, &icalRecur{}); got != nil {
		t.Errorf("month 13 = %v, want nil", got)
	}
	if got := expandMonthlyDates(2026, 2, 30, &icalRecur{}); got != nil {
		t.Errorf("30 February = %v, want nil", got)
	}
	if got := expandMonthlyDates(2026, 2, 1, &icalRecur{byMonthDay: []int{31, -31}}); len(got) != 0 {
		t.Errorf("invalid BYMONTHDAY = %v, want none", got)
	}
	if got := expandMonthlyDates(2026, 1, 1, &icalRecur{
		byMonthDay: []int{1},
		byDay:      []icalByDay{{weekday: time.Sunday}},
	}); len(got) != 0 {
		t.Errorf("filtered BYMONTHDAY = %v, want none", got)
	}

	defaultDate := mustDate(t, "2026-01-15")
	if got := expandYearlyDates(0, defaultDate, &icalRecur{}); got != nil {
		t.Errorf("year 0 = %v, want nil", got)
	}
	if got := expandYearlyDates(2026, defaultDate, &icalRecur{byYearDay: []int{0, 400}}); len(got) != 0 {
		t.Errorf("out-of-range BYYEARDAY = %v, want none", got)
	}
	if got := expandYearlyDates(2026, defaultDate, &icalRecur{
		byYearDay: []int{32},
		byMonth:   []int{1},
	}); len(got) != 0 {
		t.Errorf("filtered BYYEARDAY = %v, want none", got)
	}

	if _, ok := newDateIfValid(0, 1, 1); ok {
		t.Error("newDateIfValid accepted year 0")
	}
	if _, ok := newDateIfValid(2026, 0, 1); ok {
		t.Error("newDateIfValid accepted month 0")
	}
	if _, ok := newDateIfValid(2026, 1, 0); ok {
		t.Error("newDateIfValid accepted day 0")
	}
	if got := uniqueDates([]LocalDate{mustDate(t, "2026-01-02")}); len(got) != 1 {
		t.Errorf("uniqueDates single = %v", got)
	}
	if got := applyBySetPos([]icalTime{{date: defaultDate}, {date: defaultDate}}, []int{0, 5}); len(got) != 0 {
		t.Errorf("out-of-range BYSETPOS = %v, want none", got)
	}
}

func TestParseICSErrors(t *testing.T) {
	if root, err := parseICS("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:x\r\nEND:VEVENT\r\nEND:VCALENDAR"); err != nil {
		t.Fatalf("valid calendar refused: %v", err)
	} else if root == nil || len(root.children) != 1 {
		t.Errorf("root = %+v, want one child", root)
	}

	for _, ics := range []string{
		"",
		"BEGIN:VCALENDAR",
		"BEGIN:VCALENDAR\nEND:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT",
		"no colon",
		":value",
		"SUMMARY:x",
		"BEGIN:VCALENDAR\nEND:VTIMEZONE",
		"END:VCALENDAR",
		"BEGIN:VCALENDAR\nFOO;bar:baz\nEND:VCALENDAR",
	} {
		if _, err := parseICS(ics); err == nil {
			t.Errorf("parseICS(%q) succeeded, want error", ics)
		}
	}
}

func TestParseICALTimeValueErrors(t *testing.T) {
	if _, err := parseICALTimeValue("20260230T100000", nil); err == nil {
		t.Error("parseICALTimeValue accepted 30 February")
	}
	if _, err := parseICALTimeValue("20260101T250000", nil); err == nil {
		t.Error("parseICALTimeValue accepted hour 25")
	}
	if _, err := parseICALTimeValue("20260101T100000", map[string]string{"tzid": "Not/AZone"}); err == nil {
		t.Error("parseICALTimeValue accepted an unknown TZID")
	}
	if _, err := parseICALTimeValue("20260101T100000", map[string]string{"tzid": "Europe/Amsterdam"}); err != nil {
		t.Errorf("parseICALTimeValue refused a known TZID: %v", err)
	}
	if _, err := parseICALTimeValue("20260101", map[string]string{"value": "DATE"}); err != nil {
		t.Errorf("parseICALTimeValue refused a DATE value: %v", err)
	}
	if _, err := parseICALTimeValue("garbage", map[string]string{"value": "DATE-TIME"}); err == nil {
		t.Error("parseICALTimeValue accepted a bad DATE-TIME")
	}
	if _, err := parseICALTimeValue("garbage", nil); err == nil {
		t.Error("parseICALTimeValue accepted garbage")
	}
}
