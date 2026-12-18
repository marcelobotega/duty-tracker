package domain

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// icalProperty is one content line of an iCalendar document, with its parameters and raw value.
type icalProperty struct {
	name   string
	params map[string]string
	value  string
}

// icalComponent is a BEGIN/END block: VEVENT, VTIMEZONE or the VCALENDAR root.
type icalComponent struct {
	name       string
	properties []icalProperty
	children   []*icalComponent
	parent     *icalComponent
}

func (c *icalComponent) firstProperty(name string) *icalProperty {
	for i := range c.properties {
		if c.properties[i].name == name {
			return &c.properties[i]
		}
	}

	return nil
}

func (c *icalComponent) allProperties(name string) []icalProperty {
	properties := make([]icalProperty, 0)
	for _, property := range c.properties {
		if property.name == name {
			properties = append(properties, property)
		}
	}

	return properties
}

func (c *icalComponent) hasProperty(name string) bool {
	return c.firstProperty(name) != nil
}

func (c *icalComponent) textValue(name string) string {
	property := c.firstProperty(name)
	if property == nil {
		return ""
	}

	return unescapeICalText(property.value)
}

func (c *icalComponent) subcomponentsNamed(name string) []*icalComponent {
	matches := make([]*icalComponent, 0)
	for _, child := range c.children {
		if child.name == name {
			matches = append(matches, child)
		}
	}

	return matches
}

func newICSparseError(message string) error {
	return fmt.Errorf("%s", message)
}

// parseICS unfolds the content lines and builds the component tree. It rejects lines without a
// colon and unbalanced BEGIN/END blocks the way ical.js's jCal parser does.
func parseICS(ics string) (*icalComponent, error) {
	parser := &icsParser{stack: make([]*icalComponent, 0)}
	for _, line := range unfoldICalLines(ics) {
		if line == "" {
			continue
		}
		if err := parser.readLine(line); err != nil {
			return nil, err
		}
	}

	if len(parser.stack) != 0 {
		return nil, newICSparseError("invalid calendar: unterminated component")
	}
	if parser.root == nil {
		return nil, newICSparseError("invalid calendar: no component")
	}

	return parser.root, nil
}

type icsParser struct {
	root  *icalComponent
	stack []*icalComponent
}

func (p *icsParser) readLine(line string) error {
	colon := findColonOutsideQuotes(line)
	if colon < 0 {
		return invalidICalLineError(line)
	}

	left := line[:colon]
	value := line[colon+1:]
	segments := splitOutsideQuotes(left, ';')
	name := strings.ToLower(strings.TrimSpace(segments[0]))
	if name == "" {
		return invalidICalLineError(line)
	}

	switch name {
	case "begin":
		return p.beginComponent(value)
	case "end":
		return p.endComponent(value)
	}
	if len(p.stack) == 0 {
		return invalidICalLineError(line)
	}

	params, err := parseICalParams(segments[1:])
	if err != nil {
		return err
	}
	current := p.stack[len(p.stack)-1]
	current.properties = append(current.properties, icalProperty{
		name:   name,
		params: params,
		value:  value,
	})

	return nil
}

func (p *icsParser) beginComponent(value string) error {
	component := &icalComponent{name: strings.ToLower(strings.TrimSpace(value))}
	if len(p.stack) == 0 {
		if p.root != nil {
			return newICSparseError("unexpected component after the calendar root")
		}
		p.root = component
	} else {
		parent := p.stack[len(p.stack)-1]
		component.parent = parent
		parent.children = append(parent.children, component)
	}
	p.stack = append(p.stack, component)

	return nil
}

func (p *icsParser) endComponent(value string) error {
	componentName := strings.ToLower(strings.TrimSpace(value))
	if len(p.stack) == 0 || p.stack[len(p.stack)-1].name != componentName {
		return newICSparseError(fmt.Sprintf(
			"invalid END:%s without a matching BEGIN",
			strings.TrimSpace(value),
		))
	}
	p.stack = p.stack[:len(p.stack)-1]

	return nil
}

func invalidICalLineError(line string) error {
	return newICSparseError(fmt.Sprintf("invalid line (no token \";\" or \":\") %q", line))
}

func unfoldICalLines(ics string) []string {
	normalized := strings.ReplaceAll(ics, "\r\n", "\n")
	normalized = strings.ReplaceAll(normalized, "\r", "\n")
	rawLines := strings.Split(normalized, "\n")
	lines := make([]string, 0, len(rawLines))

	for _, raw := range rawLines {
		if len(raw) > 0 && (raw[0] == ' ' || raw[0] == '\t') && len(lines) > 0 {
			lines[len(lines)-1] += raw[1:]
			continue
		}
		lines = append(lines, raw)
	}

	return lines
}

func findColonOutsideQuotes(line string) int {
	quoted := false
	for i := 0; i < len(line); i++ {
		switch line[i] {
		case '"':
			quoted = !quoted
		case ':':
			if !quoted {
				return i
			}
		}
	}

	return -1
}

func splitOutsideQuotes(text string, separator byte) []string {
	parts := make([]string, 0)
	start := 0
	quoted := false
	for i := 0; i < len(text); i++ {
		switch text[i] {
		case '"':
			quoted = !quoted
		case separator:
			if !quoted {
				parts = append(parts, text[start:i])
				start = i + 1
			}
		}
	}
	parts = append(parts, text[start:])

	return parts
}

func parseICalParams(segments []string) (map[string]string, error) {
	params := make(map[string]string)
	for _, segment := range segments {
		segment = strings.TrimSpace(segment)
		if segment == "" {
			continue
		}
		equals := strings.IndexByte(segment, '=')
		if equals < 0 {
			return nil, newICSparseError(fmt.Sprintf("invalid parameter %q", segment))
		}
		key := strings.ToLower(strings.TrimSpace(segment[:equals]))
		value := strings.TrimSpace(segment[equals+1:])
		if len(value) >= 2 && strings.HasPrefix(value, "\"") && strings.HasSuffix(value, "\"") {
			value = value[1 : len(value)-1]
		}
		params[key] = value
	}

	return params, nil
}

func unescapeICalText(text string) string {
	var builder strings.Builder
	for i := 0; i < len(text); i++ {
		if text[i] != '\\' || i+1 >= len(text) {
			builder.WriteByte(text[i])
			continue
		}
		next := text[i+1]
		switch next {
		case 'n', 'N':
			builder.WriteByte('\n')
			i++
		case '\\', ',', ';':
			builder.WriteByte(next)
			i++
		default:
			builder.WriteByte(text[i])
		}
	}

	return builder.String()
}

var icalDatePattern = regexp.MustCompile(`^([0-9]{4})([0-9]{2})([0-9]{2})$`)
var icalDateTimePattern = regexp.MustCompile(
	`^([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})?(Z)?$`,
)

// parseICALTimeProperty parses DTSTART, DTEND, RECURRENCE-ID, EXDATE and RDATE values. VALUE=DATE
// and the eight-digit form are all-day values; a trailing Z is UTC; TZID resolves through the
// embedded tzdata; with neither the value floats and is read as written.
func parseICALTimeProperty(property icalProperty) (icalTime, error) {
	return parseICALTimeValue(property.value, property.params)
}

func parseICALTimeValue(raw string, params map[string]string) (icalTime, error) {
	value := strings.TrimSpace(raw)

	valueType := strings.ToUpper(params["value"])
	if valueType == "DATE" {
		return parseICALDate(value)
	}

	if match := icalDateTimePattern.FindStringSubmatch(value); match != nil {
		return parseICALDateTimeMatch(match, params)
	}

	if valueType == "DATE-TIME" || valueType != "" {
		return icalTime{}, fmt.Errorf("invalid date-time %q", raw)
	}

	if icalDatePattern.MatchString(value) {
		return parseICALDate(value)
	}

	return icalTime{}, fmt.Errorf("invalid date or date-time %q", raw)
}

func parseICALDateTimeMatch(match []string, params map[string]string) (icalTime, error) {
	year, _ := strconv.Atoi(match[1])
	month, _ := strconv.Atoi(match[2])
	day, _ := strconv.Atoi(match[3])
	hour, _ := strconv.Atoi(match[4])
	minute, _ := strconv.Atoi(match[5])
	second := 0
	if match[6] != "" {
		second, _ = strconv.Atoi(match[6])
	}

	date, err := NewLocalDate(year, month, day)
	if err != nil {
		return icalTime{}, err
	}
	timeOfDay, err := NewLocalTime(hour, minute, second, "")
	if err != nil {
		return icalTime{}, err
	}
	zone, err := icalTimeZone(match[7] == "Z", params["tzid"])
	if err != nil {
		return icalTime{}, err
	}

	return icalTime{date: date, time: timeOfDay, zone: zone}, nil
}

func icalTimeZone(utc bool, tzid string) (*time.Location, error) {
	switch {
	case utc:
		return time.UTC, nil
	case tzid != "":
		location, err := time.LoadLocation(tzid)
		if err != nil {
			return nil, fmt.Errorf("unknown timezone %q: %w", tzid, err)
		}
		return location, nil
	default:
		return nil, nil
	}
}

func parseICALDate(value string) (icalTime, error) {
	match := icalDatePattern.FindStringSubmatch(value)
	if match == nil {
		return icalTime{}, fmt.Errorf("invalid date %q", value)
	}

	year, _ := strconv.Atoi(match[1])
	month, _ := strconv.Atoi(match[2])
	day, _ := strconv.Atoi(match[3])
	date, err := NewLocalDate(year, month, day)
	if err != nil {
		return icalTime{}, err
	}

	return icalTime{date: date, time: LocalTime{}, isDate: true}, nil
}

func parseICALTimeList(property icalProperty) ([]icalTime, error) {
	values := make([]icalTime, 0)
	for _, raw := range strings.Split(property.value, ",") {
		parsed, err := parseICALTimeValue(raw, property.params)
		if err != nil {
			return nil, err
		}
		values = append(values, parsed)
	}

	return values, nil
}

// icalDuration is a fixed event duration in seconds. Weeks and days are converted to 24-hour
// wall-clock steps when applied to a floating value; zoned values add the absolute duration.
type icalDuration struct {
	seconds int64
}

var icalDurationPattern = regexp.MustCompile(
	`^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$`,
)

func parseICALDuration(text string) (icalDuration, error) {
	match := icalDurationPattern.FindStringSubmatch(strings.TrimSpace(text))
	if match == nil || strings.TrimSpace(text) == "P" || strings.TrimSpace(text) == "PT" {
		return icalDuration{}, fmt.Errorf("invalid duration %q", text)
	}

	atoi := func(value string) int64 {
		if value == "" {
			return 0
		}
		parsed, _ := strconv.ParseInt(value, 10, 64)

		return parsed
	}
	seconds := atoi(match[2])*7*24*60*60 +
		atoi(match[3])*24*60*60 +
		atoi(match[4])*60*60 +
		atoi(match[5])*60 +
		atoi(match[6])
	if match[1] == "-" {
		seconds = -seconds
	}

	return icalDuration{seconds: seconds}, nil
}

func eventEnd(component icalComponent, start icalTime) (icalTime, error) {
	if durationProperty := component.firstProperty("duration"); durationProperty != nil {
		duration, err := parseICALDuration(durationProperty.value)
		if err != nil {
			return icalTime{}, err
		}

		return addDuration(start, duration), nil
	}

	if dtendProperty := component.firstProperty("dtend"); dtendProperty != nil {
		return parseICALTimeProperty(*dtendProperty)
	}

	return start, nil
}

// eventDuration is the master's fixed length: DURATION when present, otherwise DTEND minus DTSTART.
func eventDuration(component icalComponent, start icalTime) (icalDuration, error) {
	if durationProperty := component.firstProperty("duration"); durationProperty != nil {
		return parseICALDuration(durationProperty.value)
	}

	if dtendProperty := component.firstProperty("dtend"); dtendProperty != nil {
		end, err := parseICALTimeProperty(*dtendProperty)
		if err != nil {
			return icalDuration{}, err
		}

		return subtractICalTimes(end, start), nil
	}

	return icalDuration{}, nil
}

func subtractICalTimes(end, start icalTime) icalDuration {
	if end.zone != nil && start.zone != nil {
		return icalDuration{seconds: int64(end.toInstant().Sub(start.toInstant()) / time.Second)}
	}

	startNaive := time.Date(
		start.date.Year, time.Month(start.date.Month), start.date.Day,
		start.time.Hour, start.time.Minute, start.time.Second, 0, time.UTC,
	)
	endNaive := time.Date(
		end.date.Year, time.Month(end.date.Month), end.date.Day,
		end.time.Hour, end.time.Minute, end.time.Second, 0, time.UTC,
	)

	return icalDuration{seconds: int64(endNaive.Sub(startNaive) / time.Second)}
}

func addDuration(start icalTime, duration icalDuration) icalTime {
	if start.zone == nil {
		return addWallDuration(start, duration.seconds)
	}

	instant := start.toInstant().Add(time.Duration(duration.seconds) * time.Second).In(start.zone)

	return icalTime{
		date: LocalDate{Year: instant.Year(), Month: int(instant.Month()), Day: instant.Day()},
		time: LocalTime{Hour: instant.Hour(), Minute: instant.Minute(), Second: instant.Second()},
		zone: start.zone,
	}
}

func addWallDuration(start icalTime, seconds int64) icalTime {
	days := seconds / (24 * 60 * 60)
	remainder := seconds % (24 * 60 * 60)
	if remainder < 0 {
		remainder += 24 * 60 * 60
		days--
	}

	date, err := AddDays(start.date, int(days))
	if err != nil {
		return start
	}
	base := time.Date(
		date.Year, time.Month(date.Month), date.Day,
		start.time.Hour, start.time.Minute, start.time.Second, 0, time.UTC,
	).Add(time.Duration(remainder) * time.Second)

	return icalTime{
		date: LocalDate{Year: base.Year(), Month: int(base.Month()), Day: base.Day()},
		time: LocalTime{Hour: base.Hour(), Minute: base.Minute(), Second: base.Second()},
		zone: start.zone,
	}
}
