package contract

import (
	"encoding/json"
	"testing"
)

func TestOvertimeEntriesJSON(t *testing.T) {
	overtimeHours := "1.0000"
	allowanceHours := "1.0000"
	allowancePercentage := "50.0000"

	entries := OvertimeEntries{
		IncidentID:   1,
		HoursSummary: "1h overtime + 1h 50% allowance",
		Entries: []OvertimeEntry{
			{
				IncidentID:    1,
				OvertimeHours: &overtimeHours,
				Date:          "2025-12-01",
				TimeFrom:      "04:00:00",
				TimeTo:        "05:00:00",
			},
			{
				IncidentID:          1,
				AllowanceHours:      &allowanceHours,
				AllowancePercentage: &allowancePercentage,
				Date:                "2025-12-01",
				TimeFrom:            "04:00:00",
				TimeTo:              "05:00:00",
				IsAllowanceEntry:    true,
			},
		},
	}

	encoded, err := json.Marshal(entries)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"incidentId":1,"hoursSummary":"1h overtime + 1h 50% allowance","entries":[` +
		`{"incidentId":1,"overtimeHours":"1.0000","allowanceHours":null,"allowancePercentage":null,"date":"2025-12-01","timeFrom":"04:00:00","timeTo":"05:00:00","isAllowanceEntry":false},` +
		`{"incidentId":1,"overtimeHours":null,"allowanceHours":"1.0000","allowancePercentage":"50.0000","date":"2025-12-01","timeFrom":"04:00:00","timeTo":"05:00:00","isAllowanceEntry":true}]}`
	if string(encoded) != want {
		t.Errorf("json = %s\nwant  = %s", encoded, want)
	}
}
