package golden

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

type ratesCase struct {
	fixture string
	code    contract.ErrorCode
	field   string
}

// Every compensation-rate fixture, one line each. The fixture stores a status and problem detail;
// the operation returns the same message under an error code, and this table records that mapping.
var ratesCases = []ratesCase{
	{fixture: "rates-create-a-new-allowance-slot"},
	{fixture: "rates-create-refuses-a-duplicate-slot", code: "DUPLICATE_COMPENSATION_RATE"},
	{
		fixture: "rates-create-refuses-a-missing-day-type",
		code:    "INVALID_COMPENSATION_RATE",
		field:   "overtimeDayType",
	},
	{fixture: "rates-delete-answers-no-content"},
	{fixture: "rates-delete-refuses-a-protected-rate", code: "PROTECTED_COMPENSATION_RATE"},
	{fixture: "rates-list-default-page"},
	{fixture: "rates-list-last-page"},
	{fixture: "rates-list-sorted-by-percentage-desc"},
	{fixture: "rates-list-sorted-by-time-from"},
	{fixture: "rates-list-unknown-sort-field-is-refused", code: "INVALID_PAGINATION"},
	{fixture: "rates-update-refuses-a-missing-rate", code: "COMPENSATION_RATE_MISSING"},
	{fixture: "rates-update-writes-the-percentage-and-label"},
}

func TestRatesGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every rate fixture in the directory", func(t *testing.T) {
		got := make([]string, len(ratesCases))
		for i, tc := range ratesCases {
			got[i] = tc.fixture
		}
		sortStrings(got)
		want := fixtureNames(t, "rates-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, tc := range ratesCases {
		t.Run("reproduces "+tc.fixture, func(t *testing.T) {
			fixture := readFixture(t, tc.fixture)
			data, err := replayFixture(t, fixture)

			if fixture.Expected.Status < 400 {
				if err != nil {
					t.Fatalf("replay failed: %v", err)
				}
				if string(fixture.Expected.Body) == "null" {
					if data != nil {
						t.Fatalf("data = %v, want nil for a no-content response", data)
					}
					return
				}

				switch actual := data.(type) {
				case contract.CompensationRateList:
					expected := expectedRateList(t, fixture.Expected.Body)
					if !reflect.DeepEqual(actual, expected) {
						t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
					}
				case contract.CompensationRateResponse:
					expected := expectedRateResponse(t, fixture.Expected.Body)
					if !reflect.DeepEqual(actual, expected) {
						t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
					}
				default:
					t.Fatalf("data = %T, want a rate response or page", data)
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
			if string(appErr.Code) != string(tc.code) {
				t.Errorf("code = %q, want %q", appErr.Code, tc.code)
			}
			if appErr.Message != body.Detail {
				t.Errorf("message = %q, want %q", appErr.Message, body.Detail)
			}
			if tc.field == "" {
				if len(appErr.Details) != 0 {
					t.Errorf("details = %+v, want none", appErr.Details)
				}
			} else if len(appErr.Details) != 1 ||
				appErr.Details[0].Field != tc.field ||
				appErr.Details[0].Message != body.Detail {
				t.Errorf("details = %+v, want field %q with message %q",
					appErr.Details, tc.field, body.Detail)
			}
		})
	}
}
