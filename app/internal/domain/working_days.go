package domain

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// ParseWorkingDays reads the column's CSV as the set of days it means. An unknown name is refused.
func ParseWorkingDays(column string) ([]DayOfWeek, error) {
	parts := strings.Split(column, ",")
	days := make([]DayOfWeek, 0, len(parts))
	for _, name := range parts {
		if name == "" {
			continue
		}

		day, err := parseDayOfWeek(name)
		if err != nil {
			return nil, err
		}
		days = append(days, day)
	}

	return days, nil
}

// StoreWorkingDays writes the column unique and alphabetically sorted: 'FRIDAY,MONDAY,...'.
func StoreWorkingDays(days []DayOfWeek) string {
	unique := uniqueDays(days)
	sort.Slice(unique, func(i, j int) bool { return string(unique[i]) < string(unique[j]) })

	parts := make([]string, len(unique))
	for i, day := range unique {
		parts[i] = string(day)
	}

	return strings.Join(parts, ",")
}

// CalendarOrder answers the response's order: unique, Monday first.
func CalendarOrder(days []DayOfWeek) []DayOfWeek {
	unique := uniqueDays(days)
	sort.Slice(unique, func(i, j int) bool { return dayOrder(unique[i]) < dayOrder(unique[j]) })

	return unique
}

func uniqueDays(days []DayOfWeek) []DayOfWeek {
	seen := make(map[DayOfWeek]bool, len(days))
	unique := make([]DayOfWeek, 0, len(days))
	for _, day := range days {
		if seen[day] {
			continue
		}
		seen[day] = true
		unique = append(unique, day)
	}

	return unique
}

func dayOrder(day DayOfWeek) int {
	for i, candidate := range DaysOfWeek {
		if candidate == day {
			return i + 1
		}
	}

	return 0
}

func parseDayOfWeek(name string) (DayOfWeek, error) {
	for _, candidate := range DaysOfWeek {
		if string(candidate) == name {
			return candidate, nil
		}
	}

	return "", fmt.Errorf("not a day of the week: %s", strconv.Quote(name))
}
