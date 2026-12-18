package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/shopspring/decimal"
)

type overtimeCase struct {
	fixture string
	code    contract.ErrorCode
}

// Every incident overtime calculation fixture, one line each. The fixture stores a status and
// problem detail; the operation returns the same message under an error code, and this table
// records that mapping.
var overtimeCases = []overtimeCase{
	{fixture: "overtime-crosses-midnight"},
	{fixture: "overtime-during-working-hours-is-refused", code: "INCIDENT_DURING_WORKING_HOURS"},
	{fixture: "overtime-on-a-holiday"},
	{fixture: "overtime-rounds-each-rate-row-up"},
	{fixture: "overtime-rounds-up-to-whole-hours"},
	{fixture: "overtime-saturday-two-allowance-slots"},
	{fixture: "overtime-uses-the-profile-work-window"},
	{fixture: "overtime-weekday-before-working-hours"},
	{fixture: "overtime-without-a-profile", code: "PROFILE_MISSING"},
}

// expectedOvertimeEntries normalizes the fixture's JSON numbers to the contract's text: `1.0000`
// stays at scale 4, and absence stays null.
func expectedOvertimeEntries(t *testing.T, raw json.RawMessage) contract.OvertimeEntries {
	t.Helper()

	var body struct {
		IncidentID   int    `json:"incidentId"`
		HoursSummary string `json:"hoursSummary"`
		Entries      []struct {
			IncidentID          int          `json:"incidentId"`
			OvertimeHours       *json.Number `json:"overtimeHours"`
			AllowanceHours      *json.Number `json:"allowanceHours"`
			AllowancePercentage *json.Number `json:"allowancePercentage"`
			Date                string       `json:"date"`
			TimeFrom            string       `json:"timeFrom"`
			TimeTo              string       `json:"timeTo"`
			IsAllowanceEntry    bool         `json:"isAllowanceEntry"`
		} `json:"entries"`
	}
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected overtime entries: %v", err)
	}

	entries := make([]contract.OvertimeEntry, len(body.Entries))
	for index, entry := range body.Entries {
		entries[index] = contract.OvertimeEntry{
			IncidentID:          entry.IncidentID,
			OvertimeHours:       scaledNullable(t, entry.OvertimeHours),
			AllowanceHours:      scaledNullable(t, entry.AllowanceHours),
			AllowancePercentage: scaledNullable(t, entry.AllowancePercentage),
			Date:                entry.Date,
			TimeFrom:            entry.TimeFrom,
			TimeTo:              entry.TimeTo,
			IsAllowanceEntry:    entry.IsAllowanceEntry,
		}
	}

	return contract.OvertimeEntries{
		IncidentID:   body.IncidentID,
		HoursSummary: body.HoursSummary,
		Entries:      entries,
	}
}

func scaledNullable(t *testing.T, value *json.Number) *string {
	t.Helper()
	if value == nil {
		return nil
	}
	parsed, err := decimal.NewFromString(value.String())
	if err != nil {
		t.Fatalf("decode overtime decimal %q: %v", value.String(), err)
	}
	text := parsed.StringFixed(4)

	return &text
}

func TestOvertimeGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every overtime calculation fixture in the directory", func(t *testing.T) {
		got := make([]string, len(overtimeCases))
		for i, tc := range overtimeCases {
			got[i] = tc.fixture
		}
		sortStrings(got)
		want := fixtureNames(t, "overtime-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, tc := range overtimeCases {
		t.Run("reproduces "+tc.fixture, func(t *testing.T) {
			replayGoldenFixture(t, tc.fixture, tc.code, "", assertOvertimeResponse)
		})
	}
}

func assertOvertimeResponse(t *testing.T, fixture goldenFixture, data any) {
	t.Helper()

	actual, ok := data.(contract.OvertimeEntries)
	if !ok {
		t.Fatalf("data = %T, want contract.OvertimeEntries", data)
	}
	assertGoldenEqual(t, actual, expectedOvertimeEntries(t, fixture.Expected.Body))
}
