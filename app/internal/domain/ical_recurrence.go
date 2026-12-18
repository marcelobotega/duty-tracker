package domain

import (
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

var icalWeekdays = map[string]time.Weekday{
	"SU": time.Sunday,
	"MO": time.Monday,
	"TU": time.Tuesday,
	"WE": time.Wednesday,
	"TH": time.Thursday,
	"FR": time.Friday,
	"SA": time.Saturday,
}

type icalByDay struct {
	ordinal int
	weekday time.Weekday
}

type icalRecur struct {
	freq       string
	until      *icalTime
	count      *int
	interval   int
	byDay      []icalByDay
	byMonth    []int
	byMonthDay []int
	byYearDay  []int
	byWeekNo   []int
	byHour     []int
	byMinute   []int
	bySecond   []int
	bySetPos   []int
	weekStart  time.Weekday
}

var icalFrequencyValues = map[string]bool{
	"SECONDLY": true,
	"MINUTELY": true,
	"HOURLY":   true,
	"DAILY":    true,
	"WEEKLY":   true,
	"MONTHLY":  true,
	"YEARLY":   true,
}

var icalByDayPattern = regexp.MustCompile(`^([+-]?[0-9]+)?(SU|MO|TU|WE|TH|FR|SA)$`)

// parseICalRecur parses and validates an RRULE the way ical.js's Recur.fromString does for the
// fields this parser expands, including its malformed BYDAY refusal.
func parseICalRecur(value string) (*icalRecur, error) {
	rule := &icalRecur{interval: 1, weekStart: time.Monday}
	upper := strings.ToUpper(strings.TrimSpace(value))
	if upper == "" {
		return nil, newICSparseError("invalid recurrence rule: empty")
	}

	for _, segment := range strings.Split(upper, ";") {
		if segment == "" {
			continue
		}
		equals := strings.IndexByte(segment, '=')
		if equals < 0 {
			return nil, newICSparseError(fmt.Sprintf("invalid recurrence rule part %q", segment))
		}
		key := strings.TrimSpace(segment[:equals])
		rawValue := strings.TrimSpace(segment[equals+1:])

		switch key {
		case "FREQ":
			if !icalFrequencyValues[rawValue] {
				return nil, newICSparseError(fmt.Sprintf("invalid FREQ value %q", rawValue))
			}
			rule.freq = rawValue
		case "UNTIL":
			until, err := parseICALTimeValue(rawValue, map[string]string{})
			if err != nil {
				return nil, err
			}
			rule.until = &until
		case "COUNT":
			count, err := parsePositiveInt(rawValue, false)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid COUNT value %q", rawValue))
			}
			rule.count = &count
		case "INTERVAL":
			interval, err := parsePositiveInt(rawValue, true)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid INTERVAL value %q", rawValue))
			}
			rule.interval = interval
		case "BYDAY":
			byDay, err := parseByDayList(rawValue)
			if err != nil {
				return nil, err
			}
			rule.byDay = byDay
		case "BYMONTH":
			values, err := parseIntList(rawValue, 1, 12, false)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYMONTH value %q", rawValue))
			}
			rule.byMonth = values
		case "BYMONTHDAY":
			values, err := parseIntList(rawValue, 1, 31, true)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYMONTHDAY value %q", rawValue))
			}
			rule.byMonthDay = values
		case "BYYEARDAY":
			values, err := parseIntList(rawValue, 1, 366, true)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYYEARDAY value %q", rawValue))
			}
			rule.byYearDay = values
		case "BYWEEKNO":
			values, err := parseIntList(rawValue, 1, 53, true)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYWEEKNO value %q", rawValue))
			}
			rule.byWeekNo = values
		case "BYHOUR":
			values, err := parseIntList(rawValue, 0, 23, false)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYHOUR value %q", rawValue))
			}
			rule.byHour = values
		case "BYMINUTE":
			values, err := parseIntList(rawValue, 0, 59, false)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYMINUTE value %q", rawValue))
			}
			rule.byMinute = values
		case "BYSECOND":
			values, err := parseIntList(rawValue, 0, 59, false)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYSECOND value %q", rawValue))
			}
			rule.bySecond = values
		case "BYSETPOS":
			values, err := parseIntList(rawValue, 1, 366, true)
			if err != nil {
				return nil, newICSparseError(fmt.Sprintf("invalid BYSETPOS value %q", rawValue))
			}
			rule.bySetPos = values
		case "WKST":
			weekday, ok := icalWeekdays[rawValue]
			if !ok {
				return nil, newICSparseError(fmt.Sprintf("invalid WKST value %q", rawValue))
			}
			rule.weekStart = weekday
		default:
			// Unknown rule parts are ignored by ical.js's Recur parser as extension properties.
		}
	}

	if rule.freq == "" {
		return nil, newICSparseError("invalid recurrence rule: missing FREQ")
	}

	return rule, nil
}

func parsePositiveInt(text string, allowZero bool) (int, error) {
	value, err := strconv.Atoi(text)
	if err != nil {
		return 0, err
	}
	if allowZero {
		if value < 1 {
			return 0, fmt.Errorf("must be positive")
		}
	} else if value < 0 {
		return 0, fmt.Errorf("must not be negative")
	}

	return value, nil
}

func parseByDayList(text string) ([]icalByDay, error) {
	values := make([]icalByDay, 0)
	for _, item := range strings.Split(text, ",") {
		item = strings.TrimSpace(item)
		match := icalByDayPattern.FindStringSubmatch(item)
		if match == nil {
			return nil, newICSparseError(fmt.Sprintf("invalid BYDAY value %q", item))
		}
		ordinal := 0
		if match[1] != "" {
			parsed, err := strconv.Atoi(match[1])
			if err != nil || parsed == 0 {
				return nil, newICSparseError(fmt.Sprintf("invalid BYDAY value %q", item))
			}
			ordinal = parsed
		}
		values = append(values, icalByDay{ordinal: ordinal, weekday: icalWeekdays[match[2]]})
	}

	return values, nil
}

func parseIntList(text string, minimum, maximum int, allowNegative bool) ([]int, error) {
	values := make([]int, 0)
	for _, item := range strings.Split(text, ",") {
		parsed, err := strconv.Atoi(strings.TrimSpace(item))
		if err != nil {
			return nil, err
		}
		absolute := parsed
		if allowNegative && parsed < 0 {
			absolute = -parsed
		}
		if absolute < minimum || absolute > maximum || parsed == 0 {
			return nil, fmt.Errorf("out of range")
		}
		values = append(values, parsed)
	}

	return values, nil
}

// recurrenceIterator lazily yields one RRULE's occurrence starts in the DTSTART's local zone.
type recurrenceIterator struct {
	dtstart      icalTime
	rule         *icalRecur
	periodIndex  int
	pending      []icalTime
	emitted      int
	done         bool
	emptyPeriods int
}

func newRecurrenceIterator(dtstart icalTime, rule *icalRecur) *recurrenceIterator {
	return &recurrenceIterator{dtstart: dtstart, rule: rule}
}

func (it *recurrenceIterator) next() (icalTime, bool, error) {
	for {
		if it.done {
			return icalTime{}, false, nil
		}
		if it.rule.count != nil && it.emitted >= *it.rule.count {
			it.done = true
			return icalTime{}, false, nil
		}

		if len(it.pending) > 0 {
			candidate := it.pending[0]
			it.pending = it.pending[1:]

			if !it.acceptPending(candidate) {
				continue
			}

			return candidate, true, nil
		}

		if err := it.loadNextPeriod(); err != nil {
			return icalTime{}, false, err
		}
	}
}

func (it *recurrenceIterator) acceptPending(candidate icalTime) bool {
	if compareICalTimes(candidate, it.dtstart) < 0 {
		return false
	}
	if it.rule.until != nil && compareICalTimes(candidate, *it.rule.until) > 0 {
		it.done = true
		return false
	}
	it.emitted++

	return true
}

func (it *recurrenceIterator) loadNextPeriod() error {
	candidates, err := it.periodCandidates(it.periodIndex)
	if err != nil {
		return err
	}
	it.periodIndex++

	filtered := filterAfterStart(candidates, it.dtstart)
	if len(filtered) == 0 {
		it.emptyPeriods++
		if it.emptyPeriods > 500 {
			return newICSparseError(
				"max tries have occurred, rule may be impossible to fulfill.",
			)
		}
		return nil
	}
	it.emptyPeriods = 0
	it.pending = filtered

	return nil
}

func filterAfterStart(candidates []icalTime, start icalTime) []icalTime {
	filtered := make([]icalTime, 0, len(candidates))
	for _, candidate := range candidates {
		if compareICalTimes(candidate, start) >= 0 {
			filtered = append(filtered, candidate)
		}
	}

	return filtered
}

func (it *recurrenceIterator) periodCandidates(periodIndex int) ([]icalTime, error) {
	dates, err := it.periodDates(periodIndex)
	if err != nil {
		return nil, err
	}
	if len(dates) == 0 {
		return nil, nil
	}

	sort.Slice(dates, func(i, j int) bool {
		return CompareLocalDates(dates[i], dates[j]) < 0
	})
	times := it.timesForPeriod()
	sort.Slice(times, func(i, j int) bool {
		return CompareLocalTimes(times[i], times[j]) < 0
	})

	candidates := make([]icalTime, 0, len(dates)*len(times))
	for _, date := range dates {
		for _, timeOfDay := range times {
			candidates = append(candidates, icalTime{
				date: date,
				time: timeOfDay,
				zone: it.dtstart.zone,
			})
		}
	}
	sort.SliceStable(candidates, func(i, j int) bool {
		return CompareLocalDateTimes(candidates[i].localDateTime(), candidates[j].localDateTime()) < 0
	})

	if len(it.rule.bySetPos) > 0 {
		candidates = applyBySetPos(candidates, it.rule.bySetPos)
	}

	return candidates, nil
}

func (it *recurrenceIterator) periodDates(periodIndex int) ([]LocalDate, error) {
	switch it.rule.freq {
	case "DAILY":
		return it.dailyDates(periodIndex), nil
	case "WEEKLY":
		return it.weeklyDates(periodIndex), nil
	case "MONTHLY":
		return it.monthlyDates(periodIndex), nil
	case "YEARLY":
		return it.yearlyDates(periodIndex), nil
	default:
		return nil, newICSparseError("unsupported recurrence frequency " + it.rule.freq)
	}
}

func (it *recurrenceIterator) dailyDates(periodIndex int) []LocalDate {
	date, err := AddDays(it.dtstart.date, periodIndex*it.rule.interval)
	if err != nil || !it.matchesDateFilters(date) {
		return nil
	}

	return []LocalDate{date}
}

func (it *recurrenceIterator) weeklyDates(periodIndex int) []LocalDate {
	rule := it.rule
	weekStartIndex := icalWeekdayIndex(it.dtstart.date)
	weekStartOffset := (weekStartIndex - icalWeekdayIndexOf(rule.weekStart) + 7) % 7
	start, err := AddDays(it.dtstart.date, -weekStartOffset+periodIndex*rule.interval*7)
	if err != nil {
		return nil
	}
	allowed := weeklyAllowedWeekdays(it.dtstart.date, rule.byDay)
	var dates []LocalDate
	for offset := 0; offset < 7; offset++ {
		date, err := AddDays(start, offset)
		if err != nil || !allowed[icalWeekdayOf(date)] {
			continue
		}
		if it.matchesDateFilters(date) {
			dates = append(dates, date)
		}
	}

	return dates
}

func weeklyAllowedWeekdays(dtstart LocalDate, byDay []icalByDay) map[time.Weekday]bool {
	allowed := map[time.Weekday]bool{}
	if len(byDay) == 0 {
		allowed[icalWeekdayOf(dtstart)] = true
		return allowed
	}
	for _, day := range byDay {
		allowed[day.weekday] = true
	}

	return allowed
}

func (it *recurrenceIterator) monthlyDates(periodIndex int) []LocalDate {
	rule := it.rule
	monthIndex := it.dtstart.date.Year*12 + (it.dtstart.date.Month - 1) +
		periodIndex*rule.interval
	year := monthIndex / 12
	month := monthIndex%12 + 1
	if len(rule.byMonth) > 0 && !containsInt(rule.byMonth, month) {
		return nil
	}

	return expandMonthlyDates(year, month, it.dtstart.date.Day, rule)
}

func (it *recurrenceIterator) yearlyDates(periodIndex int) []LocalDate {
	year := it.dtstart.date.Year + periodIndex*it.rule.interval
	return expandYearlyDates(year, it.dtstart.date, it.rule)
}

func (it *recurrenceIterator) matchesDateFilters(date LocalDate) bool {
	rule := it.rule
	if !matchesByMonthFilter(rule.byMonth, date) {
		return false
	}
	if !matchesByMonthDayFilter(rule.byMonthDay, date) {
		return false
	}
	if !matchesByDayFilter(rule.byDay, date) {
		return false
	}

	return matchesByYearDayFilter(rule.byYearDay, date)
}

func matchesByMonthFilter(byMonth []int, date LocalDate) bool {
	return len(byMonth) == 0 || containsInt(byMonth, date.Month)
}

func matchesByMonthDayFilter(byMonthDay []int, date LocalDate) bool {
	return len(byMonthDay) == 0 || matchesMonthDay(date, byMonthDay)
}

func matchesByDayFilter(byDay []icalByDay, date LocalDate) bool {
	if len(byDay) == 0 {
		return true
	}
	weekday := icalWeekdayOf(date)
	for _, day := range byDay {
		if day.weekday == weekday {
			return true
		}
	}

	return false
}

func matchesByYearDayFilter(byYearDay []int, date LocalDate) bool {
	if len(byYearDay) == 0 {
		return true
	}
	dayOfYear := DaysBetween(LocalDate{Year: date.Year, Month: 1, Day: 1}, date) + 1
	for _, yearDay := range byYearDay {
		target := yearDay
		if yearDay < 0 {
			target = daysInYear(date.Year) + yearDay + 1
		}
		if dayOfYear == target {
			return true
		}
	}

	return false
}

func (it *recurrenceIterator) timesForPeriod() []LocalTime {
	rule := it.rule
	hours := rule.byHour
	if len(hours) == 0 {
		hours = []int{it.dtstart.time.Hour}
	}
	minutes := rule.byMinute
	if len(minutes) == 0 {
		minutes = []int{it.dtstart.time.Minute}
	}
	seconds := rule.bySecond
	if len(seconds) == 0 {
		seconds = []int{it.dtstart.time.Second}
	}

	times := make([]LocalTime, 0, len(hours)*len(minutes)*len(seconds))
	for _, hour := range hours {
		for _, minute := range minutes {
			for _, second := range seconds {
				times = append(times, LocalTime{Hour: hour, Minute: minute, Second: second})
			}
		}
	}

	return times
}

func expandMonthlyDates(year, month, defaultDay int, rule *icalRecur) []LocalDate {
	if year < 1 || year > 9999 || month < 1 || month > 12 {
		return nil
	}

	if len(rule.byMonthDay) > 0 {
		return monthlyDatesByMonthDay(year, month, rule)
	}
	if len(rule.byDay) > 0 {
		return monthlyDatesByDay(year, month, rule.byDay)
	}
	if date, ok := newDateIfValid(year, month, defaultDay); ok {
		return []LocalDate{date}
	}

	return nil
}

func monthlyDatesByMonthDay(year, month int, rule *icalRecur) []LocalDate {
	var dates []LocalDate
	for _, monthDay := range rule.byMonthDay {
		day := monthDay
		if monthDay < 0 {
			day = DaysInMonth(year, month) + monthDay + 1
		}
		date, ok := newDateIfValid(year, month, day)
		if !ok {
			continue
		}
		if len(rule.byDay) > 0 && !matchesByDayInMonth(date, rule.byDay) {
			continue
		}
		dates = append(dates, date)
	}

	return uniqueDates(dates)
}

func monthlyDatesByDay(year, month int, byDay []icalByDay) []LocalDate {
	var dates []LocalDate
	for _, day := range byDay {
		dates = append(dates, expandByDayInMonth(year, month, day)...)
	}

	return uniqueDates(dates)
}

func expandYearlyDates(year int, defaultDate LocalDate, rule *icalRecur) []LocalDate {
	if year < 1 || year > 9999 {
		return nil
	}

	var dates []LocalDate
	if len(rule.byYearDay) > 0 {
		januaryFirst := LocalDate{Year: year, Month: 1, Day: 1}
		for _, yearDay := range rule.byYearDay {
			target := yearDay
			if yearDay < 0 {
				target = daysInYear(year) + yearDay + 1
			}
			if target < 1 || target > daysInYear(year) {
				continue
			}
			date, err := AddDays(januaryFirst, target-1)
			if err != nil {
				continue
			}
			if len(rule.byMonth) > 0 && !containsInt(rule.byMonth, date.Month) {
				continue
			}
			dates = append(dates, date)
		}

		return uniqueDates(dates)
	}

	months := rule.byMonth
	if len(months) == 0 {
		if len(rule.byMonthDay) == 0 && len(rule.byDay) == 0 {
			months = []int{defaultDate.Month}
		} else {
			months = []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}
		}
	}

	for _, month := range months {
		dates = append(dates, expandMonthlyDates(year, month, defaultDate.Day, rule)...)
	}

	return uniqueDates(dates)
}

func expandByDayInMonth(year, month int, byDay icalByDay) []LocalDate {
	dates := make([]LocalDate, 0)
	daysInMonth := DaysInMonth(year, month)
	if byDay.ordinal == 0 {
		for day := 1; day <= daysInMonth; day++ {
			date, ok := newDateIfValid(year, month, day)
			if ok && icalWeekdayOf(date) == byDay.weekday {
				dates = append(dates, date)
			}
		}

		return dates
	}

	if byDay.ordinal > 0 {
		count := 0
		for day := 1; day <= daysInMonth; day++ {
			date, ok := newDateIfValid(year, month, day)
			if !ok || icalWeekdayOf(date) != byDay.weekday {
				continue
			}
			count++
			if count == byDay.ordinal {
				dates = append(dates, date)
				break
			}
		}

		return dates
	}

	count := 0
	for day := daysInMonth; day >= 1; day-- {
		date, ok := newDateIfValid(year, month, day)
		if !ok || icalWeekdayOf(date) != byDay.weekday {
			continue
		}
		count++
		if count == -byDay.ordinal {
			dates = append(dates, date)
			break
		}
	}

	return dates
}

func matchesByDayInMonth(date LocalDate, rules []icalByDay) bool {
	for _, rule := range rules {
		if rule.ordinal == 0 {
			if icalWeekdayOf(date) == rule.weekday {
				return true
			}
			continue
		}
		for _, candidate := range expandByDayInMonth(date.Year, date.Month, rule) {
			if candidate == date {
				return true
			}
		}
	}

	return false
}

func matchesMonthDay(date LocalDate, monthDays []int) bool {
	days := DaysInMonth(date.Year, date.Month)
	for _, monthDay := range monthDays {
		day := monthDay
		if monthDay < 0 {
			day = days + monthDay + 1
		}
		if date.Day == day {
			return true
		}
	}

	return false
}

func newDateIfValid(year, month, day int) (LocalDate, bool) {
	if month < 1 || month > 12 || day < 1 || day > DaysInMonth(year, month) {
		return LocalDate{}, false
	}
	if year < 1 || year > 9999 {
		return LocalDate{}, false
	}

	return LocalDate{Year: year, Month: month, Day: day}, true
}

func uniqueDates(dates []LocalDate) []LocalDate {
	if len(dates) < 2 {
		return dates
	}
	sort.Slice(dates, func(i, j int) bool {
		return CompareLocalDates(dates[i], dates[j]) < 0
	})
	result := dates[:1]
	for _, date := range dates[1:] {
		if date != result[len(result)-1] {
			result = append(result, date)
		}
	}

	return result
}

func applyBySetPos(candidates []icalTime, positions []int) []icalTime {
	selected := make([]bool, len(candidates))
	for _, position := range positions {
		index := position - 1
		if position < 0 {
			index = len(candidates) + position
		}
		if index >= 0 && index < len(candidates) {
			selected[index] = true
		}
	}
	result := make([]icalTime, 0, len(candidates))
	for i, candidate := range candidates {
		if selected[i] {
			result = append(result, candidate)
		}
	}

	return result
}

func containsInt(values []int, target int) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}

	return false
}

func daysInYear(year int) int {
	if IsLeapYear(year) {
		return 366
	}

	return 365
}

func icalWeekdayOf(date LocalDate) time.Weekday {
	switch Weekday(date) {
	case Monday:
		return time.Monday
	case Tuesday:
		return time.Tuesday
	case Wednesday:
		return time.Wednesday
	case Thursday:
		return time.Thursday
	case Friday:
		return time.Friday
	case Saturday:
		return time.Saturday
	default:
		return time.Sunday
	}
}

func icalWeekdayIndex(date LocalDate) int {
	return icalWeekdayIndexDay(icalWeekdayOf(date))
}

func icalWeekdayIndexDay(day time.Weekday) int {
	return (int(day) + 6) % 7
}

func icalWeekdayIndexOf(day time.Weekday) int {
	return icalWeekdayIndexDay(day)
}

// eventExpansion merges an event's RRULE iterators and explicit RDATE values, skipping EXDATEs. A
// non-recurring event yields its DTSTART once.
type eventExpansion struct {
	dtstart       icalTime
	single        bool
	singleDone    bool
	ruleIterators []*recurrenceIterator
	pendingRules  []*icalTime
	rdates        []icalTime
	rdateIndex    int
	exdates       []icalTime
}

func newEventExpansion(component *icalComponent, dtstart icalTime) (*eventExpansion, error) {
	expansion := &eventExpansion{dtstart: dtstart}

	rruleProperties := component.allProperties("rrule")
	rdateProperties := component.allProperties("rdate")
	if len(rruleProperties) == 0 && len(rdateProperties) == 0 {
		expansion.single = true
		return expansion, nil
	}

	for _, property := range rruleProperties {
		rule, err := parseICalRecur(property.value)
		if err != nil {
			return nil, err
		}
		expansion.ruleIterators = append(expansion.ruleIterators, newRecurrenceIterator(dtstart, rule))
	}
	expansion.pendingRules = make([]*icalTime, len(expansion.ruleIterators))

	for _, property := range rdateProperties {
		values, err := parseICALTimeList(property)
		if err != nil {
			return nil, err
		}
		for _, value := range values {
			if !value.isDate {
				expansion.rdates = append(expansion.rdates, value)
			}
		}
	}
	sort.Slice(expansion.rdates, func(i, j int) bool {
		return compareICalTimes(expansion.rdates[i], expansion.rdates[j]) < 0
	})

	for _, property := range component.allProperties("exdate") {
		values, err := parseICALTimeList(property)
		if err != nil {
			return nil, err
		}
		expansion.exdates = append(expansion.exdates, values...)
	}

	return expansion, nil
}

func (e *eventExpansion) next() (icalTime, bool, error) {
	if e.single {
		if e.singleDone {
			return icalTime{}, false, nil
		}
		e.singleDone = true

		return e.dtstart, true, nil
	}

	for {
		candidate, ok, err := e.nextCandidate()
		if err != nil || !ok {
			return icalTime{}, ok, err
		}
		excluded := false
		for _, exdate := range e.exdates {
			if sameICalTime(candidate, exdate) {
				excluded = true
				break
			}
		}
		if !excluded {
			return candidate, true, nil
		}
	}
}

func (e *eventExpansion) nextCandidate() (icalTime, bool, error) {
	for i, iterator := range e.ruleIterators {
		if e.pendingRules[i] != nil {
			continue
		}
		next, ok, err := iterator.next()
		if err != nil {
			return icalTime{}, false, err
		}
		if ok {
			e.pendingRules[i] = &next
		}
	}

	var bestRule *icalTime
	bestRuleIndex := -1
	for i, pending := range e.pendingRules {
		if pending == nil {
			continue
		}
		if bestRule == nil || compareICalTimes(*pending, *bestRule) < 0 {
			bestRule = pending
			bestRuleIndex = i
		}
	}

	var nextRdate *icalTime
	if e.rdateIndex < len(e.rdates) {
		nextRdate = &e.rdates[e.rdateIndex]
	}

	if bestRule == nil && nextRdate == nil {
		return icalTime{}, false, nil
	}

	if bestRule == nil {
		candidate := *nextRdate
		e.rdateIndex++

		return candidate, true, nil
	}

	if nextRdate != nil && compareICalTimes(*nextRdate, *bestRule) < 0 {
		candidate := *nextRdate
		e.rdateIndex++

		return candidate, true, nil
	}

	candidate := *bestRule
	e.pendingRules[bestRuleIndex] = nil
	if nextRdate != nil && compareICalTimes(*nextRdate, candidate) == 0 {
		e.rdateIndex++
	}

	return candidate, true, nil
}
