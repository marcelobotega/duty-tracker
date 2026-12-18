package domain

import (
	"fmt"
	"sort"
	"strings"

	"github.com/shopspring/decimal"
)

// OvertimeHoursSummary builds the one sentence every earnings incident line and incidents:calculate
// share: the claimed base hours, then one figure per allowance percentage, highest percentage
// first, joined with ' + ' (`2h overtime + 2h 50% allowance`).
func OvertimeHoursSummary(entries []OvertimeEntry) (string, error) {
	overtimeHours := decimal.Zero
	type allowanceGroup struct {
		percentage decimal.Decimal
		hours      decimal.Decimal
	}
	groups := make([]allowanceGroup, 0)
	groupIndex := make(map[string]int)

	for _, entry := range entries {
		if !entry.IsAllowanceEntry {
			if entry.OvertimeHours == nil {
				//nolint:staticcheck // The message mirrors the TypeScript refusal text.
				return "", fmt.Errorf(
					"Overtime entry for %s has no overtime hours",
					FormatLocalDate(entry.Date),
				)
			}
			overtimeHours = overtimeHours.Add(*entry.OvertimeHours)
			continue
		}

		if entry.AllowancePercentage == nil {
			//nolint:staticcheck // The message mirrors the TypeScript refusal text.
			return "", fmt.Errorf(
				"Overtime entry for %s has no allowance percentage",
				FormatLocalDate(entry.Date),
			)
		}
		if entry.AllowanceHours == nil {
			//nolint:staticcheck // The message mirrors the TypeScript refusal text.
			return "", fmt.Errorf(
				"Overtime entry for %s has no allowance hours",
				FormatLocalDate(entry.Date),
			)
		}

		percentage := *entry.AllowancePercentage
		key := percentage.String()
		index, found := groupIndex[key]
		if !found {
			index = len(groups)
			groupIndex[key] = index
			groups = append(groups, allowanceGroup{percentage: percentage, hours: decimal.Zero})
		}
		groups[index].hours = groups[index].hours.Add(*entry.AllowanceHours)
	}

	parts := make([]string, 0)
	if overtimeHours.GreaterThan(decimal.Zero) {
		parts = append(parts, overtimeHours.String()+"h overtime")
	}

	sort.SliceStable(groups, func(left, right int) bool {
		return groups[left].percentage.Cmp(groups[right].percentage) > 0
	})
	for _, group := range groups {
		parts = append(parts, group.hours.String()+"h "+group.percentage.String()+"% allowance")
	}

	return strings.Join(parts, " + "), nil
}
