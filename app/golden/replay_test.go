package golden

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
	"github.com/marcelorodrigo/duty-tracker/app/internal/store"
	"github.com/shopspring/decimal"
)

const goldenDir = "../../fixtures/golden"

// FixtureClock is the instant every golden fixture is replayed with.
const fixtureClock = "2026-01-05T13:00:00Z"

type givenProfile struct {
	WorkingDays                           []string     `json:"workingDays"`
	WorkStartTime                         *string      `json:"workStartTime"`
	WorkEndTime                           *string      `json:"workEndTime"`
	HourlyRate                            *json.Number `json:"hourlyRate"`
	StandbyWeekdaySaturdayPercentage      *json.Number `json:"standbyWeekdaySaturdayPercentage"`
	StandbyWeekdaySundayHolidayPercentage *json.Number `json:"standbyWeekdaySundayHolidayPercentage"`
	CalendarFeedURL                       *string      `json:"calendarFeedUrl"`
}

type givenHoliday struct {
	Date string `json:"date"`
	Name string `json:"name"`
}

type givenIncident struct {
	Name          string `json:"name"`
	StartDateTime string `json:"startDateTime"`
	EndDateTime   string `json:"endDateTime"`
}

type givenPeriod struct {
	StartDateTime string          `json:"startDateTime"`
	EndDateTime   string          `json:"endDateTime"`
	Holidays      []givenHoliday  `json:"holidays"`
	Incidents     []givenIncident `json:"incidents"`
}

type goldenFixture struct {
	Description string `json:"description"`
	Given       struct {
		Profile       *givenProfile `json:"profile"`
		OnCallPeriods []givenPeriod `json:"onCallPeriods"`
	} `json:"given"`
	Request struct {
		Method string          `json:"method"`
		Path   string          `json:"path"`
		Body   json.RawMessage `json:"body"`
	} `json:"request"`
	Expected struct {
		Status int             `json:"status"`
		Body   json.RawMessage `json:"body"`
	} `json:"expected"`
}

// fixtureNames lists the fixture names in the directory that start with prefix, so a suite can
// prove it replays all of them.
func fixtureNames(t *testing.T, prefix string) []string {
	t.Helper()

	entries, err := os.ReadDir(goldenDir)
	if err != nil {
		t.Fatalf("read golden directory: %v", err)
	}

	var names []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasPrefix(name, prefix) || !strings.HasSuffix(name, ".json") {
			continue
		}
		names = append(names, strings.TrimSuffix(name, ".json"))
	}
	sort.Strings(names)

	return names
}

func readFixture(t *testing.T, name string) goldenFixture {
	t.Helper()

	contents, err := os.ReadFile(filepath.Join(goldenDir, name+".json"))
	if err != nil {
		t.Fatalf("read fixture %s: %v", name, err)
	}

	var fixture goldenFixture
	decoder := json.NewDecoder(strings.NewReader(string(contents)))
	decoder.UseNumber()
	if err := decoder.Decode(&fixture); err != nil {
		t.Fatalf("decode fixture %s: %v", name, err)
	}

	return fixture
}

// replayGoldenFixture runs one table fixture and checks either its success payload or its refusal.
func replayGoldenFixture(
	t *testing.T,
	fixtureName string,
	wantCode contract.ErrorCode,
	wantField string,
	checkResponse func(t *testing.T, fixture goldenFixture, data any),
) {
	t.Helper()

	fixture := readFixture(t, fixtureName)
	data, err := replayFixture(t, fixture)

	if fixture.Expected.Status >= 400 {
		assertGoldenRefusal(t, fixtureName, wantCode, wantField, fixture, data, err)
		return
	}

	if err != nil {
		t.Fatalf("replay failed: %v", err)
	}
	if string(fixture.Expected.Body) == "null" {
		if data != nil {
			t.Fatalf("data = %v, want nil for a no-content response", data)
		}
		return
	}

	checkResponse(t, fixture, data)
}

func assertGoldenRefusal(
	t *testing.T,
	fixtureName string,
	wantCode contract.ErrorCode,
	wantField string,
	fixture goldenFixture,
	data any,
	err error,
) {
	t.Helper()

	if err == nil {
		t.Fatalf("%s recorded a refusal, but the operation answered %+v", fixtureName, data)
	}

	var body struct {
		Detail string `json:"detail"`
	}
	if err := json.Unmarshal(fixture.Expected.Body, &body); err != nil {
		t.Fatalf("decode expected refusal: %v", err)
	}

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
	}
	if string(appErr.Code) != string(wantCode) {
		t.Errorf("code = %q, want %q", appErr.Code, wantCode)
	}
	if appErr.Message != body.Detail {
		t.Errorf("message = %q, want %q", appErr.Message, body.Detail)
	}
	assertGoldenDetails(t, appErr.Details, wantField, body.Detail)
}

func assertGoldenDetails(t *testing.T, details []domain.FieldIssue, wantField, detail string) {
	t.Helper()

	if wantField == "" {
		if len(details) != 0 {
			t.Errorf("details = %+v, want none", details)
		}
		return
	}
	if len(details) != 1 || details[0].Field != wantField || details[0].Message != detail {
		t.Errorf("details = %+v, want field %q with message %q", details, wantField, detail)
	}
}

func assertGoldenEqual(t *testing.T, actual, expected any) {
	t.Helper()

	if !reflect.DeepEqual(actual, expected) {
		t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
	}
}

// harness holds the real store and the services the golden fixtures currently replay through.
type harness struct {
	store        *store.Store
	clock        domain.Clock
	profile      *ipc.ProfileService
	rates        *ipc.CompensationRateService
	periods      *ipc.OnCallPeriodService
	calculations *ipc.OnCallPeriodCalculationService
	incidents    *ipc.IncidentService
	holidays     *ipc.HolidayService
}

func newHarness(t *testing.T) *harness {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "Duty Tracker")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("create store directory: %v", err)
	}
	opened, err := store.OpenStore(store.OpenStoreOptions{
		File: filepath.Join(dir, "duty-tracker.db"),
	})
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() {
		if err := opened.Close(); err != nil {
			t.Errorf("close store: %v", err)
		}
	})

	clock, err := domain.FixedClockFromString(fixtureClock)
	if err != nil {
		t.Fatalf("fixed clock: %v", err)
	}

	return &harness{
		store:        opened,
		clock:        clock,
		profile:      ipc.NewProfileService(opened.Profile, clock, nil),
		rates:        ipc.NewCompensationRateService(opened.Rates),
		periods:      ipc.NewOnCallPeriodService(opened.Periods, opened.Holidays, clock, opened.Database),
		calculations: ipc.NewOnCallPeriodCalculationService(opened.Periods, opened.Holidays, opened.Profile, opened.Incidents, opened.Rates),
		incidents:    ipc.NewIncidentService(opened.Incidents, opened.Periods, opened.Profile, opened.Holidays, opened.Rates, clock),
		holidays:     ipc.NewHolidayService(opened.Periods, opened.Holidays),
	}
}

// replayFixture seeds a fresh store with the fixture's profile through profile:create and replays
// the fixture's request through the real service. Later vertical slices extend seed/request as
// their operations land.
func replayFixture(t *testing.T, fixture goldenFixture) (any, error) {
	t.Helper()
	h := newHarness(t)

	existing, err := h.store.Profile.Find()
	if err != nil {
		t.Fatalf("find profile: %v", err)
	}
	if existing != nil {
		if _, err := h.store.Profile.DeleteById(existing.ID); err != nil {
			t.Fatalf("delete seeded profile: %v", err)
		}
	}
	if fixture.Given.Profile != nil {
		if _, err := h.profile.Create(profilePayload(*fixture.Given.Profile)); err != nil {
			t.Fatalf("seed profile: %v", err)
		}
	}
	for _, period := range fixture.Given.OnCallPeriods {
		start := period.StartDateTime
		end := period.EndDateTime
		created, err := h.periods.Create(contract.NewOnCallPeriod{
			StartDateTime: &start,
			EndDateTime:   &end,
		})
		if err != nil {
			t.Fatalf("seed period %s..%s: %v", period.StartDateTime, period.EndDateTime, err)
		}
		periodID := created.ID

		if len(period.Holidays) > 0 {
			holidays := make([]contract.Holiday, len(period.Holidays))
			for index, holiday := range period.Holidays {
				holidays[index] = contract.Holiday{Date: holiday.Date, Name: holiday.Name}
			}
			if _, err := h.holidays.ReplaceHolidays(contract.HolidaySetRequest{
				ID:       periodID,
				Holidays: holidays,
			}); err != nil {
				t.Fatalf("seed period %d holidays: %v", periodID, err)
			}
		}

		for _, incident := range period.Incidents {
			name := incident.Name
			startDateTime := incident.StartDateTime
			endDateTime := incident.EndDateTime
			if _, err := h.incidents.Log(contract.IncidentLogRequest{
				OnCallPeriodID: periodID,
				Name:           &name,
				StartDateTime:  &startDateTime,
				EndDateTime:    &endDateTime,
			}); err != nil {
				t.Fatalf("seed period %d incident %s: %v", periodID, incident.Name, err)
			}
		}
	}

	return h.request(t, fixture)
}

var (
	oneRatePattern             = regexp.MustCompile(`^/api/v1/compensation-rates/([0-9]+)$`)
	onePeriodPattern           = regexp.MustCompile(`^/api/v1/oncall-periods/([0-9]+)$`)
	periodHolidaysPattern      = regexp.MustCompile(`^/api/v1/oncall-periods/([0-9]+)/holidays$`)
	periodCalculationPattern   = regexp.MustCompile(`^/api/v1/oncall-periods/([0-9]+)/(calculate|earnings|report)$`)
	oneIncidentPattern         = regexp.MustCompile(`^/api/v1/incidents/([0-9]+)$`)
	incidentCalculationPattern = regexp.MustCompile(`^/api/v1/incidents/([0-9]+)/calculate$`)
)

func (h *harness) request(t *testing.T, fixture goldenFixture) (any, error) {
	t.Helper()

	parsed, err := url.Parse("http://localhost" + fixture.Request.Path)
	if err != nil {
		t.Fatalf("decode fixture path %q: %v", fixture.Request.Path, err)
	}

	switch {
	case parsed.Path == "/api/v1/profile":
		return h.profileRequest(t, fixture)
	case hasRoutePrefix(parsed.Path, "/api/v1/compensation-rates"):
		return h.rateRequest(t, parsed, fixture)
	case hasRoutePrefix(parsed.Path, "/api/v1/oncall-periods"):
		return h.periodRequest(t, parsed, fixture)
	case hasRoutePrefix(parsed.Path, "/api/v1/incidents"):
		return h.incidentRequest(t, parsed, fixture)
	default:
		return unroutedFixture(t, fixture)
	}
}

func hasRoutePrefix(path, prefix string) bool {
	return path == prefix || strings.HasPrefix(path, prefix+"/")
}

func unroutedFixture(t *testing.T, fixture goldenFixture) (any, error) {
	t.Helper()
	t.Fatalf("fixture asks for %s %s, which this replay does not route",
		fixture.Request.Method, fixture.Request.Path)

	return nil, nil
}

func (h *harness) rateRequest(t *testing.T, parsed *url.URL, fixture goldenFixture) (any, error) {
	method := fixture.Request.Method
	if parsed.Path == "/api/v1/compensation-rates" {
		switch method {
		case "GET":
			return h.rates.List(pageQueryFromURL(parsed))
		case "POST":
			return h.rates.Create(rateInputFromFixture(t, fixture.Request.Body))
		}
	}
	if match := oneRatePattern.FindStringSubmatch(parsed.Path); match != nil {
		id, _ := strconv.Atoi(match[1])
		switch method {
		case "PUT":
			return h.rates.Update(rateEditFromFixture(t, id, fixture.Request.Body))
		case "DELETE":
			return nil, h.rates.Delete(contract.CompensationRateDeleteRequest{ID: id})
		}
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) periodRequest(t *testing.T, parsed *url.URL, fixture goldenFixture) (any, error) {
	path := parsed.Path
	method := fixture.Request.Method

	if path == "/api/v1/oncall-periods" && method == "GET" {
		return h.periods.List(pageQueryFromURL(parsed))
	}
	if path == "/api/v1/oncall-periods" && method == "POST" {
		input := decodeOptionalBody[contract.NewOnCallPeriod](t, fixture.Request.Body, "period request")
		return h.periods.Create(input)
	}
	if match := onePeriodPattern.FindStringSubmatch(path); match != nil {
		return h.periodDetailRequest(t, match[1], method, fixture)
	}
	if match := periodHolidaysPattern.FindStringSubmatch(path); match != nil {
		return h.periodHolidayRequest(t, match[1], method, fixture)
	}
	if match := periodCalculationPattern.FindStringSubmatch(path); match != nil {
		return h.periodCalculationRequest(t, match[1], match[2], method, fixture)
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) periodDetailRequest(t *testing.T, rawID, method string, fixture goldenFixture) (any, error) {
	id, _ := strconv.Atoi(rawID)
	switch method {
	case "GET":
		return h.periods.Get(contract.OnCallPeriodRequest{ID: id})
	case "PUT":
		input := decodeOptionalBody[contract.OnCallPeriodUpdate](t, fixture.Request.Body, "period update request")
		input.ID = id
		return h.periods.Update(input)
	case "DELETE":
		return nil, h.periods.Delete(contract.OnCallPeriodRequest{ID: id})
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) periodHolidayRequest(t *testing.T, rawID, method string, fixture goldenFixture) (any, error) {
	id, _ := strconv.Atoi(rawID)
	if method == "GET" {
		return h.holidays.GetHolidays(contract.HolidayPeriodRequest{ID: id})
	}
	if method == "PUT" {
		holidays := decodeOptionalBody[[]contract.Holiday](t, fixture.Request.Body, "holidays request")
		return h.holidays.ReplaceHolidays(contract.HolidaySetRequest{ID: id, Holidays: holidays})
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) periodCalculationRequest(
	t *testing.T,
	rawID, action, method string,
	fixture goldenFixture,
) (any, error) {
	id, _ := strconv.Atoi(rawID)
	request := contract.OnCallPeriodRequest{ID: id}
	switch {
	case method == "POST" && action == "calculate":
		return h.calculations.Calculate(request)
	case method == "GET" && action == "earnings":
		return h.calculations.GetEarnings(request)
	case method == "GET" && action == "report":
		return h.calculations.GetReport(request)
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) incidentRequest(t *testing.T, parsed *url.URL, fixture goldenFixture) (any, error) {
	path := parsed.Path
	method := fixture.Request.Method

	if path == "/api/v1/incidents" && method == "GET" {
		return h.incidents.List(incidentListQueryFromURL(parsed))
	}
	if path == "/api/v1/incidents" && method == "POST" {
		input := decodeOptionalBody[contract.IncidentLogRequest](t, fixture.Request.Body, "incident log request")
		return h.incidents.Log(input)
	}
	if match := incidentCalculationPattern.FindStringSubmatch(path); match != nil && method == "POST" {
		id, _ := strconv.Atoi(match[1])
		return h.incidents.Calculate(contract.IncidentRequest{ID: id})
	}
	if match := oneIncidentPattern.FindStringSubmatch(path); match != nil {
		return h.incidentDetailRequest(t, match[1], method, fixture)
	}

	return unroutedFixture(t, fixture)
}

func (h *harness) incidentDetailRequest(t *testing.T, rawID, method string, fixture goldenFixture) (any, error) {
	id, _ := strconv.Atoi(rawID)
	switch method {
	case "GET":
		return h.incidents.Get(contract.IncidentRequest{ID: id})
	case "PUT":
		input := decodeOptionalBody[contract.IncidentUpdate](t, fixture.Request.Body, "incident update request")
		input.ID = id
		return h.incidents.Update(input)
	case "DELETE":
		return nil, h.incidents.Delete(contract.IncidentRequest{ID: id})
	}

	return unroutedFixture(t, fixture)
}

func decodeOptionalBody[T any](t *testing.T, raw json.RawMessage, label string) T {
	t.Helper()
	var input T
	if len(raw) == 0 {
		return input
	}
	if err := unmarshalUseNumber(raw, &input); err != nil {
		t.Fatalf("decode %s: %v", label, err)
	}

	return input
}

func (h *harness) profileRequest(t *testing.T, fixture goldenFixture) (any, error) {
	t.Helper()

	switch fixture.Request.Method {
	case "GET":
		return h.profile.Get()
	case "POST":
		input := decodeOptionalBody[givenProfile](t, fixture.Request.Body, "profile request")
		return h.profile.Create(profilePayload(input))
	case "PUT":
		input := decodeOptionalBody[givenProfile](t, fixture.Request.Body, "profile request")
		return h.profile.Update(profilePayload(input))
	case "DELETE":
		return nil, h.profile.Delete()
	default:
		t.Fatalf("fixture asks for unsupported method %s", fixture.Request.Method)

		return nil, nil
	}
}

type fixtureRateRequest struct {
	OvertimeDayType *string      `json:"overtimeDayType"`
	Label           *string      `json:"label"`
	TimeFrom        *string      `json:"timeFrom"`
	TimeTo          *string      `json:"timeTo"`
	Percentage      *json.Number `json:"percentage"`
}

func rateInputFromFixture(t *testing.T, raw json.RawMessage) contract.CompensationRateInput {
	t.Helper()
	var request fixtureRateRequest
	if len(raw) > 0 {
		if err := unmarshalUseNumber(raw, &request); err != nil {
			t.Fatalf("decode rate request: %v", err)
		}
	}
	return contract.CompensationRateInput{
		OvertimeDayType: request.OvertimeDayType,
		Label:           request.Label,
		TimeFrom:        minutesPointer(request.TimeFrom),
		TimeTo:          minutesPointer(request.TimeTo),
		Percentage:      exactDecimal(request.Percentage),
	}
}

func rateEditFromFixture(t *testing.T, id int, raw json.RawMessage) contract.CompensationRateEdit {
	t.Helper()
	var request fixtureRateRequest
	if len(raw) > 0 {
		if err := unmarshalUseNumber(raw, &request); err != nil {
			t.Fatalf("decode rate edit request: %v", err)
		}
	}
	return contract.CompensationRateEdit{
		ID:         id,
		Label:      request.Label,
		Percentage: exactDecimal(request.Percentage),
	}
}

func minutesPointer(value *string) *string {
	if value == nil {
		return nil
	}
	minutes := *value
	if len(minutes) > 5 {
		minutes = minutes[:5]
	}
	return &minutes
}

func pageQueryFromURL(parsed *url.URL) contract.PageQuery {
	// Parse the raw query by hand: net/url rejects the semicolon that separates sort specs.
	values := queryValuesFromURL(parsed)

	var query contract.PageQuery
	if text := values["page"]; text != "" {
		if number, err := strconv.Atoi(text); err == nil {
			query.Page = &number
		}
	}
	if text := values["size"]; text != "" {
		if number, err := strconv.Atoi(text); err == nil {
			query.Size = &number
		}
	}
	if text, ok := values["sort"]; ok {
		query.Sort = &text
	}

	return query
}

func incidentListQueryFromURL(parsed *url.URL) contract.IncidentListQuery {
	page := pageQueryFromURL(parsed)
	query := contract.IncidentListQuery{
		Page: page.Page,
		Size: page.Size,
		Sort: page.Sort,
	}
	values := queryValuesFromURL(parsed)
	if text := values["onCallPeriodId"]; text != "" {
		if number, err := strconv.Atoi(text); err == nil {
			query.OnCallPeriodID = &number
		}
	}

	return query
}

func queryValuesFromURL(parsed *url.URL) map[string]string {
	values := map[string]string{}
	for _, pair := range strings.Split(parsed.RawQuery, "&") {
		if pair == "" {
			continue
		}
		key, rawValue, found := strings.Cut(pair, "=")
		if !found {
			rawValue = ""
		}
		decodedKey, err := url.QueryUnescape(key)
		if err != nil {
			continue
		}
		decodedValue, err := url.QueryUnescape(rawValue)
		if err != nil {
			continue
		}
		values[decodedKey] = decodedValue
	}

	return values
}

func unmarshalUseNumber(raw []byte, target any) error {
	decoder := json.NewDecoder(strings.NewReader(string(raw)))
	decoder.UseNumber()

	return decoder.Decode(target)
}

// profilePayload converts the fixture's HTTP-level profile body into the strings the boundary
// accepts: times lose their optional seconds, and each number becomes the exact decimal it is —
// never rounded here, so validation and the column's scale decide.
func profilePayload(profile givenProfile) contract.EngineerProfileInput {
	input := contract.EngineerProfileInput{
		WorkingDays:     append([]contract.DayOfWeek(nil), profile.WorkingDays...),
		WorkStartTime:   withSeconds(profile.WorkStartTime),
		WorkEndTime:     withSeconds(profile.WorkEndTime),
		HourlyRate:      exactDecimal(profile.HourlyRate),
		CalendarFeedURL: profile.CalendarFeedURL,
	}
	input.StandbyWeekdaySaturdayPercentage = exactDecimal(profile.StandbyWeekdaySaturdayPercentage)
	input.StandbyWeekdaySundayHolidayPercentage = exactDecimal(profile.StandbyWeekdaySundayHolidayPercentage)

	return input
}

func exactDecimal(value *json.Number) *string {
	if value == nil {
		return nil
	}
	text := value.String()
	if !strings.Contains(text, ".") {
		text += ".0"
	}

	return &text
}

func withSeconds(value *string) *string {
	if value == nil {
		return nil
	}
	text := *value
	if len(text) == 5 {
		text += ":00"
	}

	return &text
}

// expectedProfile normalizes the fixture's expected body to the text the operation answers: each
// decimal at its column's scale (the fixture records a create/update request's own scale for those
// fields).
func expectedProfile(t *testing.T, raw json.RawMessage) contract.EngineerProfileResponse {
	t.Helper()

	var body map[string]any
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected profile: %v", err)
	}

	idNumber, ok := body["id"].(json.Number)
	if !ok {
		t.Fatalf("expected profile id missing: %v", body)
	}
	id, err := strconv.Atoi(idNumber.String())
	if err != nil {
		t.Fatalf("expected profile id %q: %v", idNumber, err)
	}

	workingDays, err := stringSlice(body["workingDays"])
	if err != nil {
		t.Fatalf("expected workingDays: %v", err)
	}

	var feed *string
	if rawFeed, ok := body["calendarFeedUrl"]; ok && rawFeed != nil {
		text, ok := rawFeed.(string)
		if !ok {
			t.Fatalf("calendarFeedUrl = %v, want string or null", rawFeed)
		}
		feed = &text
	}

	return contract.EngineerProfileResponse{
		ID:                                    id,
		WorkingDays:                           workingDays,
		WorkStartTime:                         bodyString(t, body, "workStartTime"),
		WorkEndTime:                           bodyString(t, body, "workEndTime"),
		HourlyRate:                            bodyScaled(t, body, "hourlyRate", 2),
		StandbyWeekdaySaturdayPercentage:      bodyScaled(t, body, "standbyWeekdaySaturdayPercentage", 5),
		StandbyWeekdaySundayHolidayPercentage: bodyScaled(t, body, "standbyWeekdaySundayHolidayPercentage", 5),
		CalendarFeedURL:                       feed,
	}
}

func bodyString(t *testing.T, body map[string]any, key string) string {
	t.Helper()

	value, ok := body[key].(string)
	if !ok {
		t.Fatalf("%s = %v, want string", key, body[key])
	}

	return value
}

func bodyScaled(t *testing.T, body map[string]any, key string, scale int32) string {
	t.Helper()

	number, ok := body[key].(json.Number)
	if !ok {
		t.Fatalf("%s = %v, want number", key, body[key])
	}
	value, err := decimal.NewFromString(number.String())
	if err != nil {
		t.Fatalf("%s = %q: %v", key, number, err)
	}

	return value.StringFixed(scale)
}

func stringSlice(value any) ([]contract.DayOfWeek, error) {
	raw, ok := value.([]any)
	if !ok {
		return nil, errors.New("not an array")
	}
	result := make([]contract.DayOfWeek, 0, len(raw))
	for _, item := range raw {
		text, ok := item.(string)
		if !ok {
			return nil, errors.New("day is not a string")
		}
		result = append(result, text)
	}

	return result, nil
}

func expectedRateResponse(t *testing.T, raw json.RawMessage) contract.CompensationRateResponse {
	t.Helper()

	var body map[string]any
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected rate: %v", err)
	}

	return rateResponseFromBody(t, body)
}

func expectedRateList(t *testing.T, raw json.RawMessage) contract.CompensationRateList {
	t.Helper()

	var body map[string]any
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected rate page: %v", err)
	}

	rawContent, ok := body["content"].([]any)
	if !ok {
		t.Fatalf("expected rate content = %v, want array", body["content"])
	}
	content := make([]contract.CompensationRateResponse, 0, len(rawContent))
	for _, item := range rawContent {
		rateBody, ok := item.(map[string]any)
		if !ok {
			t.Fatalf("expected rate item = %v, want object", item)
		}
		content = append(content, rateResponseFromBody(t, rateBody))
	}

	return contract.CompensationRateList{
		Content:       content,
		Page:          bodyInt(t, body, "page"),
		Size:          bodyInt(t, body, "size"),
		TotalElements: bodyInt(t, body, "totalElements"),
		TotalPages:    bodyInt(t, body, "totalPages"),
	}
}

func rateResponseFromBody(t *testing.T, body map[string]any) contract.CompensationRateResponse {
	t.Helper()

	dayType := nullableBodyString(t, body, "overtimeDayType")
	var overtimeDayType *contract.OvertimeDayType
	if dayType != nil {
		value := contract.OvertimeDayType(*dayType)
		overtimeDayType = &value
	}

	return contract.CompensationRateResponse{
		ID:              bodyInt(t, body, "id"),
		RateCategory:    contract.RateCategory(bodyString(t, body, "rateCategory")),
		OvertimeDayType: overtimeDayType,
		Label:           bodyString(t, body, "label"),
		TimeFrom:        nullableMinutes(t, body, "timeFrom"),
		TimeTo:          nullableMinutes(t, body, "timeTo"),
		Percentage:      bodyScaled(t, body, "percentage", 4),
	}
}

func expectedHolidays(t *testing.T, raw json.RawMessage) []contract.Holiday {
	t.Helper()

	var holidays []contract.Holiday
	if err := unmarshalUseNumber(raw, &holidays); err != nil {
		t.Fatalf("decode expected holidays: %v", err)
	}
	if holidays == nil {
		holidays = []contract.Holiday{}
	}

	return holidays
}

func bodyInt(t *testing.T, body map[string]any, key string) int {
	t.Helper()

	number, ok := body[key].(json.Number)
	if !ok {
		t.Fatalf("%s = %v, want number", key, body[key])
	}
	value, err := strconv.Atoi(number.String())
	if err != nil {
		t.Fatalf("%s = %q: %v", key, number, err)
	}

	return value
}

func nullableBodyString(t *testing.T, body map[string]any, key string) *string {
	t.Helper()

	raw, ok := body[key]
	if !ok || raw == nil {
		return nil
	}
	text, ok := raw.(string)
	if !ok {
		t.Fatalf("%s = %v, want string or null", key, raw)
	}

	return &text
}

func nullableMinutes(t *testing.T, body map[string]any, key string) *string {
	t.Helper()

	value := nullableBodyString(t, body, key)
	if value == nil {
		return nil
	}
	minutes := *value
	if len(minutes) > 5 {
		minutes = minutes[:5]
	}

	return &minutes
}
