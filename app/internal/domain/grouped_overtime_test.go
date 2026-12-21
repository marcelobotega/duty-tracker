package domain

import (
	"reflect"
	"testing"
)

func TestGroupOvertimeLines(t *testing.T) {
	t.Run("answers no lines for no segments", groupNoSegments)
	t.Run("keeps a single segment as one line at scale 4", groupSingleSegment)
	t.Run("sums the hours of segments that share a date and option", groupSumsSharedDate)
	t.Run("merges two incidents into one line and names each id once, in arrival order", groupMergesIncidents)
	t.Run("does not repeat an id that contributed several segments to one line", groupDedupesIncidentID)
	t.Run("keeps allowance percentages apart on the same date", groupKeepsAllowancePercentages)
	t.Run("keeps a midnight-crossing incident on two dates, in the order the days arrived", groupKeepsMidnightDates)
	t.Run("adds already-rounded segments without re-rounding the total", groupAddsRoundedSegments)
	t.Run("keeps a base line and its allowance line apart", groupKeepsBaseAndAllowanceApart)
	t.Run("refuses an entry whose claimed hours are missing", groupRefusesMissingHours)
}

func groupedBaseEntry(t *testing.T, date LocalDate, hours string) OvertimeEntry {
	t.Helper()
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

func groupedAllowanceEntry(t *testing.T, date LocalDate, hours, percentage string) OvertimeEntry {
	t.Helper()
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

func groupedSegment(incidentID int, entry OvertimeEntry) ReportOvertimeSegment {
	return ReportOvertimeSegment{IncidentID: incidentID, Entry: entry}
}

func groupOvertime(t *testing.T, segments []ReportOvertimeSegment) []GroupedOvertimeLine {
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

func printableLines(lines []GroupedOvertimeLine) []printableLine {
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

func groupNoSegments(t *testing.T) {
	if lines := groupOvertime(t, nil); len(lines) != 0 {
		t.Errorf("len(lines) = %d, want 0", len(lines))
	}
}

func groupSingleSegment(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "2")),
	}))
	want := []printableLine{
		{"2025-04-15", false, nil, "2.0000", []int{10}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupSumsSharedDate(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
	}))
	want := []printableLine{
		{"2025-04-15", false, nil, "2.0000", []int{10}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupMergesIncidents(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
		groupedSegment(20, groupedBaseEntry(t, april15, "2")),
	}))
	want := []printableLine{
		{"2025-04-15", false, nil, "3.0000", []int{10, 20}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupDedupesIncidentID(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	lines := groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(42, groupedBaseEntry(t, april15, "1")),
		groupedSegment(42, groupedBaseEntry(t, april15, "1")),
	})
	if len(lines) != 1 || !reflect.DeepEqual(lines[0].IncidentIDs, []int{42}) {
		t.Errorf("incidentIds = %+v, want [42]", lines[0].IncidentIDs)
	}
}

func groupKeepsAllowancePercentages(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedAllowanceEntry(t, april15, "1", "25")),
		groupedSegment(10, groupedAllowanceEntry(t, april15, "2", "50")),
	}))
	want := []printableLine{
		{"2025-04-15", true, stringPtr("25.0000"), "1.0000", []int{10}},
		{"2025-04-15", true, stringPtr("50.0000"), "2.0000", []int{10}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupKeepsMidnightDates(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	april16 := mustDate(t, "2025-04-16")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
		groupedSegment(10, groupedBaseEntry(t, april16, "2")),
	}))
	want := []printableLine{
		{"2025-04-15", false, nil, "1.0000", []int{10}},
		{"2025-04-16", false, nil, "2.0000", []int{10}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupAddsRoundedSegments(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	// Two 31-minute segments each claimed one hour upstream; the line is two hours, not one.
	lines := groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
		groupedSegment(10, groupedBaseEntry(t, april15, "1")),
	})
	if got := Format(lines[0].Hours, 4); got != "2.0000" {
		t.Errorf("hours = %s, want 2.0000", got)
	}
}

func groupKeepsBaseAndAllowanceApart(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	got := printableLines(groupOvertime(t, []ReportOvertimeSegment{
		groupedSegment(10, groupedBaseEntry(t, april15, "2")),
		groupedSegment(10, groupedAllowanceEntry(t, april15, "2", "50")),
	}))
	want := []printableLine{
		{"2025-04-15", false, nil, "2.0000", []int{10}},
		{"2025-04-15", true, stringPtr("50.0000"), "2.0000", []int{10}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("lines = %+v, want %+v", got, want)
	}
}

func groupRefusesMissingHours(t *testing.T) {
	april15 := mustDate(t, "2025-04-15")
	broken := groupedBaseEntry(t, april15, "1")
	broken.OvertimeHours = nil
	_, err := GroupOvertimeLines([]ReportOvertimeSegment{groupedSegment(10, broken)})
	if err == nil {
		t.Fatal("GroupOvertimeLines succeeded, want error")
	}
	want := "Overtime entry for 2025-04-15 has no overtime hours"
	if err.Error() != want {
		t.Errorf("error = %q, want %q", err.Error(), want)
	}
}
