package domain

import (
	"fmt"

	"github.com/shopspring/decimal"
)

// ReportOvertimeSegment is one segment of one incident: the incident is what the grouped line
// names, the entry what it sums.
type ReportOvertimeSegment struct {
	IncidentID int
	Entry      OvertimeEntry
}

// GroupedOvertimeLine is one grouped line: the accumulator while the segments are walked, and the
// answer afterwards. The decimals stay exact; the response mapper does the formatting.
type GroupedOvertimeLine struct {
	Date                LocalDate
	IsAllowanceEntry    bool
	AllowancePercentage *decimal.Decimal
	Hours               decimal.Decimal
	IncidentIDs         []int
}

// GroupOvertimeLines combines overtime segments from the calculation into report lines (#496).
//
// The MyHR sheet wants one row per option: the base line of a date, and one allowance line per
// percentage. So segments are grouped by three things — the date, whether the line is an allowance
// line, and the allowance percentage (nil on the base line) — and the group's hours are summed.
// Groups retain first-seen order: each date's base line comes before its allowance lines, followed
// by the next date.
//
// Two rules hide in that sum:
//
//   - Sum the claimed hours, never re-round them. Each segment was already rounded up to whole
//     hours on its own by the overtime calculation; two one-hour segments are two hours.
//   - An incident is named once per line. A 21:00–23:00 incident contributes two segments to one
//     slot, and the line still lists its id once.
func GroupOvertimeLines(segments []ReportOvertimeSegment) ([]GroupedOvertimeLine, error) {
	groups := make(map[string]int)
	lines := make([]GroupedOvertimeLine, 0)

	for _, segment := range segments {
		entry := segment.Entry
		key := overtimeGroupKey(entry)
		index, found := groups[key]
		if !found {
			var percentage *decimal.Decimal
			if entry.AllowancePercentage != nil {
				value := *entry.AllowancePercentage
				percentage = &value
			}
			lines = append(lines, GroupedOvertimeLine{
				Date:                entry.Date,
				IsAllowanceEntry:    entry.IsAllowanceEntry,
				AllowancePercentage: percentage,
				Hours:               decimal.Zero,
				IncidentIDs:         make([]int, 0),
			})
			index = len(lines) - 1
			groups[key] = index
		}

		hours, err := claimedOvertimeHours(entry)
		if err != nil {
			return nil, err
		}
		lines[index].Hours = lines[index].Hours.Add(hours)

		if !containsIncidentID(lines[index].IncidentIDs, segment.IncidentID) {
			lines[index].IncidentIDs = append(lines[index].IncidentIDs, segment.IncidentID)
		}
	}

	return lines, nil
}

// overtimeGroupKey groups by the percentage's numeric value. Every allowance percentage comes from
// a four-place stored value, so equivalent decimal values have the same scale.
func overtimeGroupKey(entry OvertimeEntry) string {
	percentage := ""
	if entry.AllowancePercentage != nil {
		percentage = entry.AllowancePercentage.String()
	}

	return fmt.Sprintf("%s|%t|%s", FormatLocalDate(entry.Date), entry.IsAllowanceEntry, percentage)
}

// claimedOvertimeHours is the hours the line claims: the base hours on a base line, the allowance
// hours on the allowance line it prices. The calculation writes exactly one of the two, which is
// the invariant the entry type expresses through IsAllowanceEntry.
func claimedOvertimeHours(entry OvertimeEntry) (decimal.Decimal, error) {
	var hours *decimal.Decimal
	kind := "overtime"
	if entry.IsAllowanceEntry {
		hours = entry.AllowanceHours
		kind = "allowance"
	} else {
		hours = entry.OvertimeHours
	}

	if hours == nil {
		//nolint:staticcheck // The message mirrors the TypeScript refusal text.
		return decimal.Zero, fmt.Errorf(
			"Overtime entry for %s has no %s hours",
			FormatLocalDate(entry.Date),
			kind,
		)
	}

	return *hours, nil
}

func containsIncidentID(ids []int, id int) bool {
	for _, candidate := range ids {
		if candidate == id {
			return true
		}
	}

	return false
}
