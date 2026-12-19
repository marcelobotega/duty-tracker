package contract

import (
	"encoding/json"
	"testing"
)

func TestOnCallPeriodResponseJSON(t *testing.T) {
	period := OnCallPeriodResponse{
		ID:            1,
		StartDateTime: "2025-12-01T14:00:00",
		EndDateTime:   "2025-12-08T14:00:00",
		Holidays:      []Holiday{},
		CreatedAt:     "2026-01-05T14:00:00",
	}

	encoded, err := json.Marshal(period)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"id":1,"startDateTime":"2025-12-01T14:00:00","endDateTime":"2025-12-08T14:00:00","holidays":[],"createdAt":"2026-01-05T14:00:00","imported":false}`
	if string(encoded) != want {
		t.Errorf("json = %s, want %s", encoded, want)
	}
}
