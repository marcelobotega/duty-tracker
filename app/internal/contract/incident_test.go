package contract

import (
	"encoding/json"
	"testing"
)

func TestIncidentResponseJSON(t *testing.T) {
	incident := IncidentResponse{
		ID:             1,
		OnCallPeriodID: 2,
		Name:           "INC-1981 Database failover",
		StartDateTime:  "2025-12-01T02:00:00",
		EndDateTime:    "2025-12-01T04:00:00",
		CreatedAt:      "2026-01-05T14:00:00",
	}

	encoded, err := json.Marshal(incident)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"id":1,"onCallPeriodId":2,"name":"INC-1981 Database failover","startDateTime":"2025-12-01T02:00:00","endDateTime":"2025-12-01T04:00:00","createdAt":"2026-01-05T14:00:00"}`
	if string(encoded) != want {
		t.Errorf("json = %s, want %s", encoded, want)
	}
}

func TestIncidentListQueryJSON(t *testing.T) {
	periodID := 2
	page := 1
	size := 5
	sortSpec := "-startDateTime"
	encoded, err := json.Marshal(IncidentListQuery{
		OnCallPeriodID: &periodID,
		Page:           &page,
		Size:           &size,
		Sort:           &sortSpec,
	})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"onCallPeriodId":2,"page":1,"size":5,"sort":"-startDateTime"}`
	if string(encoded) != want {
		t.Errorf("json = %s, want %s", encoded, want)
	}

	encoded, err = json.Marshal(IncidentListQuery{})
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{}` {
		t.Errorf("empty query json = %s", encoded)
	}
}
