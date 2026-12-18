package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type periodCase struct {
	fixture string
	code    contract.ErrorCode
}

// Every on-call period fixture, one line each. The fixture stores a status and problem detail;
// the operation returns the same message under an error code, and this table records that mapping.
var periodCases = []periodCase{
	{fixture: "period-create-ending-before-it-starts-is-refused", code: "INVALID_ON_CALL_PERIOD"},
	{fixture: "period-create-overlap-is-refused", code: "ON_CALL_PERIOD_OVERLAP"},
	{fixture: "period-create-shorter-than-an-hour-is-refused", code: "INVALID_ON_CALL_PERIOD"},
	{fixture: "period-detail-with-holidays"},
	{fixture: "period-list-default-page"},
	{fixture: "period-list-second-page-sorted-by-end-date"},
	{fixture: "period-list-unknown-sort-field-is-refused", code: "INVALID_PAGINATION"},
}

func expectedPeriodResponse(t *testing.T, raw json.RawMessage) contract.OnCallPeriodResponse {
	t.Helper()

	var response contract.OnCallPeriodResponse
	if err := json.Unmarshal(raw, &response); err != nil {
		t.Fatalf("decode expected period: %v", err)
	}
	if response.Holidays == nil {
		response.Holidays = []contract.Holiday{}
	}

	return response
}

func expectedPeriodList(t *testing.T, raw json.RawMessage) contract.OnCallPeriodList {
	t.Helper()

	var list contract.OnCallPeriodList
	if err := json.Unmarshal(raw, &list); err != nil {
		t.Fatalf("decode expected period page: %v", err)
	}
	if list.Content == nil {
		list.Content = []contract.OnCallPeriodResponse{}
	}
	for index := range list.Content {
		if list.Content[index].Holidays == nil {
			list.Content[index].Holidays = []contract.Holiday{}
		}
	}

	return list
}

func TestPeriodGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every period fixture in the directory", func(t *testing.T) {
		got := make([]string, len(periodCases))
		for i, tc := range periodCases {
			got[i] = tc.fixture
		}
		sortStrings(got)
		want := fixtureNames(t, "period-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, tc := range periodCases {
		t.Run("reproduces "+tc.fixture, func(t *testing.T) {
			replayGoldenFixture(t, tc.fixture, tc.code, "", assertPeriodResponse)
		})
	}
}

func assertPeriodResponse(t *testing.T, fixture goldenFixture, data any) {
	t.Helper()

	switch actual := data.(type) {
	case contract.OnCallPeriodResponse:
		assertGoldenEqual(t, actual, expectedPeriodResponse(t, fixture.Expected.Body))
	case contract.OnCallPeriodList:
		assertGoldenEqual(t, actual, expectedPeriodList(t, fixture.Expected.Body))
	default:
		t.Fatalf("data = %T, want a period response or page", data)
	}
}
