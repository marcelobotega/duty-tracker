package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

var reportCases = []string{
	"report-empty-period",
	"report-full-week-with-holiday-and-incidents",
	"report-merges-overtime-lines-of-the-same-slot",
}

func expectedReport(t *testing.T, raw json.RawMessage) contract.OnCallPeriodReport {
	t.Helper()

	var body struct {
		PeriodID      int                `json:"periodId"`
		PeriodStart   string             `json:"periodStart"`
		PeriodEnd     string             `json:"periodEnd"`
		IncidentCount int                `json:"incidentCount"`
		IncidentIDs   []int              `json:"incidentIds"`
		Holidays      []contract.Holiday `json:"holidays"`
		StandbyLines  []struct {
			Date     string      `json:"date"`
			DayLabel string      `json:"dayLabel"`
			Hours    json.Number `json:"hours"`
			RateType string      `json:"rateType"`
			Capped   bool        `json:"capped"`
		} `json:"standbyLines"`
		OvertimeLines []struct {
			Date                string       `json:"date"`
			IsAllowanceEntry    bool         `json:"isAllowanceEntry"`
			AllowancePercentage *json.Number `json:"allowancePercentage"`
			Hours               json.Number  `json:"hours"`
			IncidentIDs         []int        `json:"incidentIds"`
		} `json:"overtimeLines"`
	}
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected report: %v", err)
	}

	standbyLines := make([]contract.OnCallDayEntry, len(body.StandbyLines))
	for index, line := range body.StandbyLines {
		standbyLines[index] = contract.OnCallDayEntry{
			Date:     line.Date,
			DayLabel: line.DayLabel,
			Hours:    expectedScaledNumber(t, line.Hours, 4),
			RateType: line.RateType,
			Capped:   line.Capped,
		}
	}
	overtimeLines := make([]contract.GroupedOvertimeEntry, len(body.OvertimeLines))
	for index, line := range body.OvertimeLines {
		incidentIDs := append([]int(nil), line.IncidentIDs...)
		if incidentIDs == nil {
			incidentIDs = []int{}
		}
		overtimeLines[index] = contract.GroupedOvertimeEntry{
			Date:                line.Date,
			IsAllowanceEntry:    line.IsAllowanceEntry,
			AllowancePercentage: expectedScaledNullableNumber(t, line.AllowancePercentage, 4),
			Hours:               expectedScaledNumber(t, line.Hours, 4),
			IncidentIDs:         incidentIDs,
		}
	}
	incidentIDs := append([]int(nil), body.IncidentIDs...)
	if incidentIDs == nil {
		incidentIDs = []int{}
	}
	holidays := body.Holidays
	if holidays == nil {
		holidays = []contract.Holiday{}
	}

	return contract.OnCallPeriodReport{
		PeriodID:      body.PeriodID,
		PeriodStart:   body.PeriodStart,
		PeriodEnd:     body.PeriodEnd,
		IncidentCount: body.IncidentCount,
		IncidentIDs:   incidentIDs,
		Holidays:      holidays,
		StandbyLines:  standbyLines,
		OvertimeLines: overtimeLines,
	}
}

func TestReportGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every report fixture in the directory", func(t *testing.T) {
		got := append([]string(nil), reportCases...)
		sortStrings(got)
		want := fixtureNames(t, "report-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, name := range reportCases {
		t.Run("reproduces "+name, func(t *testing.T) {
			fixture := readFixture(t, name)
			data, err := replayFixture(t, fixture)
			if err != nil {
				t.Fatalf("replay failed: %v", err)
			}
			actual, ok := data.(contract.OnCallPeriodReport)
			if !ok {
				t.Fatalf("data = %T, want contract.OnCallPeriodReport", data)
			}
			expected := expectedReport(t, fixture.Expected.Body)
			if !reflect.DeepEqual(actual, expected) {
				t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
			}
		})
	}
}
