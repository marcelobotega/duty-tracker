package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

const incidentFixtureStamp = "2026-01-05T14:00:00"

type incidentCase struct {
	fixture string
	code    contract.ErrorCode
}

// Every incident CRUD fixture, one line each. The fixture stores a status and problem detail; the
// operation returns the same message under an error code, and this table records that mapping.
var incidentCases = []incidentCase{
	{fixture: "incident-delete-answers-no-content"},
	{fixture: "incident-delete-refuses-a-missing-incident", code: "INCIDENT_MISSING"},
	{fixture: "incident-detail"},
	{fixture: "incident-detail-refuses-a-non-positive-id", code: "INVALID_INCIDENT"},
	{fixture: "incident-detail-reports-a-missing-incident", code: "INCIDENT_MISSING"},
	{fixture: "incident-list-default-page"},
	{fixture: "incident-list-for-a-period"},
	{fixture: "incident-list-second-page-sorted-by-start-date"},
	{fixture: "incident-list-sorted-by-name"},
	{fixture: "incident-list-unknown-sort-field-is-refused", code: "INVALID_PAGINATION"},
	{fixture: "incident-log-a-new-incident"},
	{fixture: "incident-log-accepts-a-window-that-touches-the-previous-one"},
	{fixture: "incident-log-accepts-an-incident-inside-working-hours"},
	{fixture: "incident-log-refuses-a-future-window-outside-the-period", code: "INVALID_INCIDENT"},
	{fixture: "incident-log-refuses-a-range-outside-the-period", code: "INVALID_INCIDENT"},
	{fixture: "incident-log-refuses-an-overlap", code: "INCIDENT_OVERLAP"},
	{fixture: "incident-log-refuses-a-window-that-starts-before-the-existing-one", code: "INCIDENT_OVERLAP"},
	{fixture: "incident-update-refuses-an-overlap", code: "INCIDENT_OVERLAP"},
	{fixture: "incident-update-writes-the-name-and-range"},
}

func expectedIncidentResponse(t *testing.T, raw json.RawMessage) contract.IncidentResponse {
	t.Helper()

	var body struct {
		ID             int     `json:"id"`
		OnCallPeriodID int     `json:"onCallPeriodId"`
		Name           string  `json:"name"`
		StartDateTime  string  `json:"startDateTime"`
		EndDateTime    string  `json:"endDateTime"`
		CreatedAt      *string `json:"createdAt"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("decode expected incident: %v", err)
	}
	createdAt := incidentFixtureStamp
	if body.CreatedAt != nil {
		createdAt = *body.CreatedAt
	}

	return contract.IncidentResponse{
		ID:             body.ID,
		OnCallPeriodID: body.OnCallPeriodID,
		Name:           body.Name,
		StartDateTime:  body.StartDateTime,
		EndDateTime:    body.EndDateTime,
		CreatedAt:      createdAt,
	}
}

func expectedIncidentList(t *testing.T, raw json.RawMessage) contract.IncidentList {
	t.Helper()

	var list contract.IncidentList
	if err := json.Unmarshal(raw, &list); err != nil {
		t.Fatalf("decode expected incident page: %v", err)
	}
	if list.Content == nil {
		list.Content = []contract.IncidentResponse{}
	}

	return list
}

func TestIncidentGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every incident fixture in the directory", func(t *testing.T) {
		got := make([]string, len(incidentCases))
		for i, tc := range incidentCases {
			got[i] = tc.fixture
		}
		sortStrings(got)
		want := fixtureNames(t, "incident-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, tc := range incidentCases {
		t.Run("reproduces "+tc.fixture, func(t *testing.T) {
			replayGoldenFixture(t, tc.fixture, tc.code, "", assertIncidentResponse)
		})
	}
}

func assertIncidentResponse(t *testing.T, fixture goldenFixture, data any) {
	t.Helper()

	switch actual := data.(type) {
	case contract.IncidentResponse:
		assertGoldenEqual(t, actual, expectedIncidentResponse(t, fixture.Expected.Body))
	case contract.IncidentList:
		assertGoldenEqual(t, actual, expectedIncidentList(t, fixture.Expected.Body))
	default:
		t.Fatalf("data = %T, want an incident response or page", data)
	}
}
