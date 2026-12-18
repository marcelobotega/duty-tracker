package domain

import (
	"reflect"
	"testing"
)

func TestGroupOvertimeLines(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	april16 := mustDate(t, "2025-04-16")

	baseEntry := func(date LocalDate, hours string) OvertimeEntry {
		value := mustDecimal(t, hours)
		return OvertimeEntry{
			Date:                date,
			TimeFrom:            mustTime(t, "22:00"),
			TimeTo:              mustTime(t, "23:00"),
			OvertimeHours:       &value,
			AllowanceHours:      nil,
			AllowancePercentage: nil,
			IsAllowanceEntry:    false,
		}
	}

	allowanceEntry := func(date LocalDate, hours, percentage string) OvertimeEntry {
		hoursValue := mustDecimal(t, hours)
		percentageValue := mustDecimal(t, percentage)
		return OvertimeEntry{
			Date:                date,
			TimeFrom:            mustTime(t, "22:00"),
			TimeTo:              mustTime(t, "23:00"),
			OvertimeHours:       nil,
			AllowanceHours:      &hoursValue,
			AllowancePercentage: &percentageValue,
			IsAllowanceEntry:    true,
		}
	}

	segment := func(incidentID int, entry OvertimeEntry) ReportOvertimeSegment {
		return ReportOvertimeSegment{IncidentID: incidentID, Entry: entry}
	}

	group := func(segments []ReportOvertimeSegment) []GroupedOvertimeLine {
		t.Helper()
		lines, err := GroupOvertimeLines(segments)
		if err != nil {
			t.Fatalf("GroupOvertimeLines: %v", err)
		}
		return lines
	}

	// The line as the response would print it, so a failure reads like the fixture body.
	type printableLine struct {
		Date                string
		IsAllowanceEntry    bool
		AllowancePercentage *string
		Hours               string
		IncidentIDs         []int
	}
	printable := func(lines []GroupedOvertimeLine) []printableLine {
		result := make([]printableLine, len(lines))
		for i, line := range lines {
			var percentage *string
			if line.AllowancePercentage != nil {
				formatted := Format(*line.AllowancePercentage, 4)
				percentage = &formatted
			}
			result[i] = printableLine{
				Date:                FormatLocalDate(line.Date),
				IsAllowanceEntry:    line.IsAllowanceEntry,
				AllowancePercentage: percentage,
				Hours:               Format(line.Hours, HoursScale),
				IncidentIDs:         line.IncidentIDs,
			}
		}
		return result
	}

	stringPtr := func(value string) *string {
		return &value
	}

	t.Run("answers no lines for no segments", func(t *testing.T) {
		if lines := group(nil); len(lines) != 0 {
			t.Errorf("len(lines) = %d, want 0", len(lines))
		}
	})

	t.Run("keeps a single segment as one line at scale 4", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "2")),
		}))
		want := []printableLine{
			{"2025-04-15", false, nil, "2.0000", []int{10}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("sums the hours of segments that share a date and option", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "1")),
			segment(10, baseEntry(april15, "1")),
		}))
		want := []printableLine{
			{"2025-04-15", false, nil, "2.0000", []int{10}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("merges two incidents into one line and names each id once, in arrival order", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "1")),
			segment(20, baseEntry(april15, "2")),
		}))
		want := []printableLine{
			{"2025-04-15", false, nil, "3.0000", []int{10, 20}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("does not repeat an id that contributed several segments to one line", func(t *testing.T) {
		lines := group([]ReportOvertimeSegment{
			segment(42, baseEntry(april15, "1")),
			segment(42, baseEntry(april15, "1")),
		})
		if len(lines) != 1 || !reflect.DeepEqual(lines[0].IncidentIDs, []int{42}) {
			t.Errorf("incidentIds = %+v, want [42]", lines[0].IncidentIDs)
		}
	})

	t.Run("keeps allowance percentages apart on the same date", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, allowanceEntry(april15, "1", "25")),
			segment(10, allowanceEntry(april15, "2", "50")),
		}))
		want := []printableLine{
			{"2025-04-15", true, stringPtr("25.0000"), "1.0000", []int{10}},
			{"2025-04-15", true, stringPtr("50.0000"), "2.0000", []int{10}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("keeps a midnight-crossing incident on two dates, in the order the days arrived", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "1")),
			segment(10, baseEntry(april16, "2")),
		}))
		want := []printableLine{
			{"2025-04-15", false, nil, "1.0000", []int{10}},
			{"2025-04-16", false, nil, "2.0000", []int{10}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("adds already-rounded segments without re-rounding the total", func(t *testing.T) {
		// Two 31-minute segments each claimed one hour upstream; the line is two hours, not one.
		lines := group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "1")),
			segment(10, baseEntry(april15, "1")),
		})
		if got := Format(lines[0].Hours, 4); got != "2.0000" {
			t.Errorf("hours = %s, want 2.0000", got)
		}
	})

	t.Run("keeps a base line and its allowance line apart", func(t *testing.T) {
		got := printable(group([]ReportOvertimeSegment{
			segment(10, baseEntry(april15, "2")),
			segment(10, allowanceEntry(april15, "2", "50")),
		}))
		want := []printableLine{
			{"2025-04-15", false, nil, "2.0000", []int{10}},
			{"2025-04-15", true, stringPtr("50.0000"), "2.0000", []int{10}},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("lines = %+v, want %+v", got, want)
		}
	})

	t.Run("refuses an entry whose claimed hours are missing", func(t *testing.T) {
		broken := baseEntry(april15, "1")
		broken.OvertimeHours = nil
		_, err := GroupOvertimeLines([]ReportOvertimeSegment{segment(10, broken)})
		if err == nil {
			t.Fatal("GroupOvertimeLines succeeded, want error")
		}
		want := "Overtime entry for 2025-04-15 has no overtime hours"
		if err.Error() != want {
			t.Errorf("error = %q, want %q", err.Error(), want)
		}
	})
}
