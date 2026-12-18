package golden

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

// The holiday operations' fixtures. Every one is a success: the two refusals #492 adds are pinned
// by the IPC suite, not by a fixture.
var holidayCases = []string{
	"holiday-list-keeps-the-stored-set",
	"holiday-replace-clears-the-set",
	"holiday-replace-writes-the-new-set",
}

func TestHolidayGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every holiday fixture in the directory", func(t *testing.T) {
		got := append([]string(nil), holidayCases...)
		sortStrings(got)
		want := fixtureNames(t, "holiday-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, name := range holidayCases {
		t.Run("reproduces "+name, func(t *testing.T) {
			fixture := readFixture(t, name)
			data, err := replayFixture(t, fixture)
			if err != nil {
				t.Fatalf("replay failed: %v", err)
			}

			expected := expectedHolidays(t, fixture.Expected.Body)
			actual, ok := data.([]contract.Holiday)
			if !ok {
				t.Fatalf("data = %T, want []contract.Holiday", data)
			}
			if !reflect.DeepEqual(actual, expected) {
				t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
			}
		})
	}
}
