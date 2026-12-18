package golden

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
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

				expected := expectedProfile(t, fixture.Expected.Body)
				actual, ok := data.(contract.EngineerProfileResponse)
				if !ok {
					t.Fatalf("data = %T, want contract.EngineerProfileResponse", data)
				}
				if !reflect.DeepEqual(actual, expected) {
					t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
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

func sortStrings(values []string) {
	for i := 1; i < len(values); i++ {
		for j := i; j > 0 && values[j] < values[j-1]; j-- {
			values[j], values[j-1] = values[j-1], values[j]
		}
	}
}
