package golden

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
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
			replayGoldenFixture(t, tc.fixture, tc.code, tc.field, assertRateResponse)
		})
	}
}

func assertRateResponse(t *testing.T, fixture goldenFixture, data any) {
	t.Helper()

	switch actual := data.(type) {
	case contract.CompensationRateList:
		assertGoldenEqual(t, actual, expectedRateList(t, fixture.Expected.Body))
	case contract.CompensationRateResponse:
		assertGoldenEqual(t, actual, expectedRateResponse(t, fixture.Expected.Body))
	default:
		t.Fatalf("data = %T, want a rate response or page", data)
	}
}
