package domain

import (
	"reflect"
	"regexp"
	"testing"
)

func TestWorkingDays(t *testing.T) {
	t.Run("reads the alphabetical column as the set of days it means", func(t *testing.T) {
		got, err := ParseWorkingDays("FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY")
		if err != nil {
			t.Fatal(err)
		}
		want := []DayOfWeek{Friday, Monday, Thursday, Tuesday, Wednesday}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %v, want %v", got, want)
		}
	})

	t.Run("refuses a name that is not a day of the week, rather than answering it", func(t *testing.T) {
		_, err := ParseWorkingDays("MONDAY,FUNDAY")
		if err == nil {
			t.Fatal("ParseWorkingDays accepted FUNDAY")
		}
		if !regexp.MustCompile(`not a day of the week: "FUNDAY"`).MatchString(err.Error()) {
			t.Errorf("error = %q", err)
		}
	})

	t.Run("writes the column unique and alphabetical, the way DayOfWeekSetConverter did", func(t *testing.T) {
		got := StoreWorkingDays([]DayOfWeek{Sunday, Monday, Sunday, Friday})
		if got != "FRIDAY,MONDAY,SUNDAY" {
			t.Errorf("got = %s, want FRIDAY,MONDAY,SUNDAY", got)
		}
	})

	t.Run("answers in calendar order from any input order, the way DayOfWeek.getValue() sorted", func(t *testing.T) {
		got := CalendarOrder([]DayOfWeek{Sunday, Monday, Saturday, Wednesday})
		want := []DayOfWeek{Monday, Wednesday, Saturday, Sunday}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %v, want %v", got, want)
		}
		got = CalendarOrder([]DayOfWeek{Wednesday, Wednesday, Tuesday})
		want = []DayOfWeek{Tuesday, Wednesday}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %v, want %v", got, want)
		}
	})

	t.Run("keeps the seed's stored order and the response's order apart", func(t *testing.T) {
		column := "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY"
		parsed, err := ParseWorkingDays(column)
		if err != nil {
			t.Fatal(err)
		}
		got := CalendarOrder(parsed)
		want := []DayOfWeek{Monday, Tuesday, Wednesday, Thursday, Friday}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("calendar order = %v, want %v", got, want)
		}
		if roundTrip := StoreWorkingDays(got); roundTrip != column {
			t.Errorf("round trip = %s, want %s", roundTrip, column)
		}
	})
}
