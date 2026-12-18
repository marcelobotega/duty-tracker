package contract

import (
	"encoding/json"
	"testing"
)

func TestCalendarFeedPreviewJSON(t *testing.T) {
	preview := CalendarFeedPreview{
		Upcoming: []CalendarFeedEvent{
			{
				StartDateTime: "2026-01-10T09:00:00",
				EndDateTime:   "2026-01-11T09:00:00",
				Summary:       "On-call",
			},
		},
		Past: []CalendarFeedEvent{},
	}

	encoded, err := json.Marshal(preview)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"upcoming":[{"startDateTime":"2026-01-10T09:00:00","endDateTime":"2026-01-11T09:00:00","summary":"On-call"}],"past":[]}`
	if string(encoded) != want {
		t.Errorf("json = %s, want %s", encoded, want)
	}
}
