package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

var standbyCases = []string{
	"standby-full-week-mon-to-fri",
	"standby-holiday-on-the-handover-monday",
	"standby-holiday-removes-the-15-hour-cap",
	"standby-part-time-tuesday-to-saturday",
	"standby-part-time-wednesday-off",
	"standby-saturday-holiday-and-sunday",
	"standby-single-day-period",
	"standby-weekend-shift-worker",
}

func expectedDayEntries(t *testing.T, raw json.RawMessage) contract.OnCallDayEntries {
	t.Helper()

	var body struct {
		PeriodID int `json:"periodId"`
		Entries  []struct {
			Date     string      `json:"date"`
			DayLabel string      `json:"dayLabel"`
			Hours    json.Number `json:"hours"`
			RateType string      `json:"rateType"`
			Capped   bool        `json:"capped"`
		} `json:"entries"`
	}
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected day entries: %v", err)
	}

	entries := make([]contract.OnCallDayEntry, len(body.Entries))
	for index, entry := range body.Entries {
		entries[index] = contract.OnCallDayEntry{
			Date:     entry.Date,
			DayLabel: entry.DayLabel,
			Hours:    expectedScaledNumber(t, entry.Hours, 4),
			RateType: entry.RateType,
			Capped:   entry.Capped,
		}
	}

	return contract.OnCallDayEntries{
		PeriodID: body.PeriodID,
		Entries:  entries,
	}
}

func TestStandbyGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every standby fixture in the directory", func(t *testing.T) {
		got := append([]string(nil), standbyCases...)
		sortStrings(got)
		want := fixtureNames(t, "standby-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, name := range standbyCases {
		t.Run("reproduces "+name, func(t *testing.T) {
			fixture := readFixture(t, name)
			data, err := replayFixture(t, fixture)
			if err != nil {
				t.Fatalf("replay failed: %v", err)
			}
			actual, ok := data.(contract.OnCallDayEntries)
			if !ok {
				t.Fatalf("data = %T, want contract.OnCallDayEntries", data)
			}
			expected := expectedDayEntries(t, fixture.Expected.Body)
			if !reflect.DeepEqual(actual, expected) {
				t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
			}
		})
	}
}
