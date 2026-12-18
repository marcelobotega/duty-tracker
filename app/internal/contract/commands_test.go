package contract

import (
	"encoding/json"
	"testing"
)

func TestAppCommandPayloadJSON(t *testing.T) {
	payload := AppCommandPayload{Type: AppCommandToggleSidebar}
	encoded, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{"type":"toggle-sidebar"}` {
		t.Errorf("minimal payload = %s", encoded)
	}

	fullscreen := false
	periodID := 7
	payload = AppCommandPayload{
		Type:       AppCommandWindowState,
		Fullscreen: &fullscreen,
	}
	encoded, err = json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{"type":"window-state","fullscreen":false}` {
		t.Errorf("window-state payload = %s", encoded)
	}

	payload = AppCommandPayload{Type: AppCommandLogIncident, PeriodID: &periodID}
	encoded, err = json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{"type":"log-incident","periodId":7}` {
		t.Errorf("log-incident payload = %s", encoded)
	}
}

func TestPageQueryJSON(t *testing.T) {
	page := 0
	size := 20
	sort := "id"
	encoded, err := json.Marshal(PageQuery{Page: &page, Size: &size, Sort: &sort})
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{"page":0,"size":20,"sort":"id"}` {
		t.Errorf("page query = %s", encoded)
	}

	encoded, err = json.Marshal(PageQuery{})
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{}` {
		t.Errorf("empty page query = %s", encoded)
	}
}
