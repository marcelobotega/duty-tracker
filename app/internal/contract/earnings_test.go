package contract

import (
	"encoding/json"
	"testing"
)

func TestOnCallDayEntriesJSON(t *testing.T) {
	entries := OnCallDayEntries{
		PeriodID: 1,
		Entries: []OnCallDayEntry{
			{
				Date:     "2025-12-03",
				DayLabel: "Wednesday",
				Hours:    "10.0000",
				RateType: StandbyRateWeekdaySaturday,
				Capped:   false,
			},
		},
	}

	encoded, err := json.Marshal(entries)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"periodId":1,"entries":[{"date":"2025-12-03","dayLabel":"Wednesday","hours":"10.0000","rateType":"WEEKDAY_SATURDAY","capped":false}]}`
	if string(encoded) != want {
		t.Errorf("json = %s\nwant = %s", encoded, want)
	}
}

func TestEarningsJSON(t *testing.T) {
	earnings := Earnings{
		PeriodID:    1,
		PeriodStart: "2025-12-07T14:00:00",
		PeriodEnd:   "2025-12-07T23:00:00",
		StandbyLines: []StandbyEarningLine{
			{
				Date:              "2025-12-07",
				DayLabel:          "Sunday",
				CompensationLabel: "On-call Sunday / Holiday",
				Hours:             "9.0000",
				Amount:            "12.10",
				Capped:            false,
			},
		},
		IncidentLines: []IncidentEarningLine{},
		GrandTotal:    "12.10",
	}

	encoded, err := json.Marshal(earnings)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"periodId":1,"periodStart":"2025-12-07T14:00:00","periodEnd":"2025-12-07T23:00:00","standbyLines":[{"date":"2025-12-07","dayLabel":"Sunday","compensationLabel":"On-call Sunday / Holiday","hours":"9.0000","amount":"12.10","capped":false}],"incidentLines":[],"grandTotal":"12.10"}`
	if string(encoded) != want {
		t.Errorf("json = %s\nwant = %s", encoded, want)
	}
}

func TestOnCallPeriodReportJSON(t *testing.T) {
	percentage := "50.0000"
	report := OnCallPeriodReport{
		PeriodID:      1,
		PeriodStart:   "2025-12-06T00:00:00",
		PeriodEnd:     "2025-12-07T12:00:00",
		IncidentCount: 1,
		IncidentIDs:   []int{1},
		Holidays:      []Holiday{},
		StandbyLines: []OnCallDayEntry{
			{
				Date:     "2025-12-06",
				DayLabel: "Saturday",
				Hours:    "24.0000",
				RateType: StandbyRateWeekdaySaturday,
			},
		},
		OvertimeLines: []GroupedOvertimeEntry{
			{
				Date:             "2025-12-06",
				IsAllowanceEntry: false,
				Hours:            "2.0000",
				IncidentIDs:      []int{1},
			},
			{
				Date:                "2025-12-06",
				IsAllowanceEntry:    true,
				AllowancePercentage: &percentage,
				Hours:               "1.0000",
				IncidentIDs:         []int{1},
			},
		},
	}

	encoded, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"periodId":1,"periodStart":"2025-12-06T00:00:00","periodEnd":"2025-12-07T12:00:00","incidentCount":1,"incidentIds":[1],"holidays":[],"standbyLines":[{"date":"2025-12-06","dayLabel":"Saturday","hours":"24.0000","rateType":"WEEKDAY_SATURDAY","capped":false}],"overtimeLines":[{"date":"2025-12-06","isAllowanceEntry":false,"allowancePercentage":null,"hours":"2.0000","incidentIds":[1]},{"date":"2025-12-06","isAllowanceEntry":true,"allowancePercentage":"50.0000","hours":"1.0000","incidentIds":[1]}]}`
	if string(encoded) != want {
		t.Errorf("json = %s\nwant = %s", encoded, want)
	}
}
