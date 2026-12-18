package usecase

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

var dayEntriesPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-07T14:00",
	EndDateTime:   "2025-12-07T23:00",
	CreatedAt:     "2026-01-05T14:00",
}

var dayEntriesProfile = ProfileRow{
	ID:                        1,
	WorkingDays:               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
	WorkStartTime:             "09:00:00",
	WorkEndTime:               "17:00:00",
	HourlyRate:                "10.00",
	StandbyWeekdaySaturdayPct: "0.06700",
	StandbySundayHolidayPct:   "0.08400",
}

type dayEntriesProfileReader struct {
	profile *ProfileRow
	reads   int
}

func (r *dayEntriesProfileReader) Find() (*ProfileRow, error) {
	r.reads++
	if r.profile == nil {
		return nil, nil
	}
	row := *r.profile
	return &row, nil
}

func TestCalculateDayEntries(t *testing.T) {
	t.Run("answers one day entry per date of the period, with hours at scale 4", func(t *testing.T) {
		period := dayEntriesPeriod
		profile := dayEntriesProfile
		calculate := CalculateDayEntries(
			&fakePeriodFinder{period: &period},
			&fakeHolidayReader{},
			&dayEntriesProfileReader{profile: &profile},
		)

		got, err := calculate(1)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallDayEntries{
			PeriodID: 1,
			Entries: []contract.OnCallDayEntry{
				{
					Date:     "2025-12-07",
					DayLabel: "Sunday",
					Hours:    "9.0000",
					RateType: "SUNDAY_HOLIDAY",
					Capped:   false,
				},
			},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("prices a registered holiday as an uncapped Sunday/Holiday day", func(t *testing.T) {
		period := PeriodRow{
			ID:            1,
			StartDateTime: "2025-12-01T14:00",
			EndDateTime:   "2025-12-08T14:00",
			CreatedAt:     "2026-01-05T14:00",
		}
		profile := dayEntriesProfile
		calculate := CalculateDayEntries(
			&fakePeriodFinder{period: &period},
			&fakeHolidayReader{rows: []HolidayRow{
				{ID: 1, OnCallPeriodID: 1, Date: "2025-12-02", Name: "Company day"},
			}},
			&dayEntriesProfileReader{profile: &profile},
		)

		got, err := calculate(1)
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Entries) != 8 {
			t.Fatalf("entries = %d, want 8", len(got.Entries))
		}
		want := contract.OnCallDayEntry{
			Date:     "2025-12-02",
			DayLabel: "Holiday",
			Hours:    "24.0000",
			RateType: "SUNDAY_HOLIDAY",
			Capped:   false,
		}
		if !reflect.DeepEqual(got.Entries[1], want) {
			t.Errorf("holiday entry = %+v, want %+v", got.Entries[1], want)
		}
	})

	t.Run("reports a missing period with its id before reading the profile or holidays", func(t *testing.T) {
		profiles := &dayEntriesProfileReader{profile: &dayEntriesProfile}
		holidays := &fakeHolidayReader{}
		calculate := CalculateDayEntries(&fakePeriodFinder{}, holidays, profiles)

		_, err := calculate(42)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
		if profiles.reads != 0 || holidays.reads != 0 {
			t.Errorf("reads = profile %d, holidays %d, want none", profiles.reads, holidays.reads)
		}
	})

	t.Run("refuses a missing profile with the shared calculation message", func(t *testing.T) {
		period := dayEntriesPeriod
		holidays := &fakeHolidayReader{}
		calculate := CalculateDayEntries(
			&fakePeriodFinder{period: &period},
			holidays,
			&dayEntriesProfileReader{},
		)

		_, err := calculate(1)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "EngineerProfile not found" {
			t.Errorf("refusal = %+v", refusal)
		}
		if holidays.reads != 0 {
			t.Errorf("holiday reads = %d, want 0", holidays.reads)
		}
	})

	t.Run("maps standby entries straight to the wire day entries", func(t *testing.T) {
		date, err := domain.ParseLocalDate("2025-12-03")
		if err != nil {
			t.Fatal(err)
		}
		hours, err := domain.FromStored("10.0000")
		if err != nil {
			t.Fatal(err)
		}
		got := ToDayEntryResponse(domain.StandbyDayEntry{
			Date:     date,
			DayLabel: "Wednesday",
			Hours:    hours,
			RateType: domain.StandbyRateWeekdaySaturday,
			Capped:   true,
		})
		want := contract.OnCallDayEntry{
			Date:     "2025-12-03",
			DayLabel: "Wednesday",
			Hours:    "10.0000",
			RateType: "WEEKDAY_SATURDAY",
			Capped:   true,
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})
}
