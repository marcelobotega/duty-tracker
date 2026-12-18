package golden

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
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
			fixture := readFixture(t, tc.fixture)
			data, err := replayFixture(t, fixture)

			if fixture.Expected.Status < 400 {
				if err != nil {
					t.Fatalf("replay failed: %v", err)
				}

				switch actual := data.(type) {
				case contract.OnCallPeriodResponse:
					expected := expectedPeriodResponse(t, fixture.Expected.Body)
					if !reflect.DeepEqual(actual, expected) {
						t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
					}
				case contract.OnCallPeriodList:
					expected := expectedPeriodList(t, fixture.Expected.Body)
					if !reflect.DeepEqual(actual, expected) {
						t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
					}
				default:
					t.Fatalf("data = %T, want a period response or page", data)
				}

				return
			}

			if err == nil {
				t.Fatalf("%s recorded a refusal, but the operation answered %+v", tc.fixture, data)
			}

			var body struct {
				Detail string `json:"detail"`
			}
			if err := json.Unmarshal(fixture.Expected.Body, &body); err != nil {
				t.Fatalf("decode expected refusal: %v", err)
			}

			var appErr *domain.AppError
			if !errors.As(err, &appErr) {
				t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
			}
			if appErr.Code != string(tc.code) {
				t.Errorf("code = %q, want %q", appErr.Code, tc.code)
			}
			if appErr.Message != body.Detail {
				t.Errorf("message = %q, want %q", appErr.Message, body.Detail)
			}
			if len(appErr.Details) != 0 {
				t.Errorf("details = %+v, want none", appErr.Details)
			}
		})
	}
}
