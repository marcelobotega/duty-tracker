package golden

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type profileCase struct {
	fixture string
	// code is the error code the operation must carry when the fixture records a refusal.
	code contract.ErrorCode
	// field is the input the refusal names when the operation includes that detail.
	field string
}

// Every profile fixture, one line each. The fixture stores a status and problem detail; the
// operation returns the same message under an error code, and this table records that mapping.
var profileCases = []profileCase{
	{fixture: "profile-create-applies-the-defaults"},
	{fixture: "profile-create-is-refused-when-one-exists", code: "PROFILE_ALREADY_EXISTS"},
	{fixture: "profile-delete-answers-no-content"},
	{fixture: "profile-get-lists-working-days-in-calendar-order"},
	{fixture: "profile-get-reports-a-missing-profile", code: "PROFILE_MISSING"},
	{fixture: "profile-update-accepts-a-window-that-advances-by-seconds"},
	{fixture: "profile-update-applies-the-new-values"},
	{fixture: "profile-update-clears-the-feed-url-when-it-is-blank"},
	{fixture: "profile-update-keeps-the-feed-url-when-the-request-omits-it"},
	{
		fixture: "profile-update-refuses-a-feed-url-outside-the-incident-io-host",
		code:    "INVALID_CALENDAR_FEED_URL",
		field:   "calendarFeedUrl",
	},
	{
		fixture: "profile-update-refuses-a-feed-url-without-the-authority-form",
		code:    "INVALID_CALENDAR_FEED_URL",
		field:   "calendarFeedUrl",
	},
	{
		fixture: "profile-update-refuses-a-rate-not-greater-than-one",
		code:    "INVALID_HOURLY_RATE",
		field:   "hourlyRate",
	},
	{
		fixture: "profile-update-refuses-a-standby-percentage-below-the-floor",
		code:    "INVALID_STANDBY_PERCENTAGE",
		field:   "standbyWeekdaySundayHolidayPercentage",
	},
	{
		fixture: "profile-update-refuses-an-empty-working-day-set",
		code:    "INVALID_PROFILE",
		field:   "workingDays",
	},
	{
		fixture: "profile-update-refuses-a-work-window-that-does-not-advance",
		code:    "INVALID_PROFILE",
		field:   "workEndTime",
	},
}

func TestProfileGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every profile fixture in the directory", func(t *testing.T) {
		got := make([]string, len(profileCases))
		for i, tc := range profileCases {
			got[i] = tc.fixture
		}
		sortStrings(got)
		want := fixtureNames(t, "profile-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, tc := range profileCases {
		t.Run("reproduces "+tc.fixture, func(t *testing.T) {
			replayGoldenFixture(t, tc.fixture, tc.code, tc.field, assertProfileResponse)
		})
	}
}

func assertProfileResponse(t *testing.T, fixture goldenFixture, data any) {
	t.Helper()

	actual, ok := data.(contract.EngineerProfileResponse)
	if !ok {
		t.Fatalf("data = %T, want contract.EngineerProfileResponse", data)
	}
	assertGoldenEqual(t, actual, expectedProfile(t, fixture.Expected.Body))
}

func sortStrings(values []string) {
	for i := 1; i < len(values); i++ {
		for j := i; j > 0 && values[j] < values[j-1]; j-- {
			values[j], values[j-1] = values[j-1], values[j]
		}
	}
}
