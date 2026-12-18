package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

var holidayPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-01T14:00",
	EndDateTime:   "2025-12-08T14:00",
	CreatedAt:     "2026-01-05T14:00",
}

type fakePeriodFinder struct {
	period *PeriodRow
	reads  int
}

func (f *fakePeriodFinder) FindById(id int) (*PeriodRow, error) {
	f.reads++
	if f.period != nil && id == f.period.ID {
		row := *f.period
		return &row, nil
	}
	return nil, nil
}

type fakeHolidayReader struct {
	rows  []HolidayRow
	reads int
}

func (f *fakeHolidayReader) FindByPeriodId(periodID int) ([]HolidayRow, error) {
	f.reads++
	return f.rows, nil
}

type fakeHolidayReplacer struct {
	periodID int
	holidays []domain.HolidayInput
	calls    int
}

func (f *fakeHolidayReplacer) ReplaceForPeriod(periodID int, holidays []domain.HolidayInput) ([]HolidayRow, error) {
	f.calls++
	f.periodID = periodID
	f.holidays = append([]domain.HolidayInput(nil), holidays...)
	return nil, nil
}

func storedHoliday(date, name string) HolidayRow {
	return HolidayRow{ID: 7, OnCallPeriodID: 1, Date: date, Name: name}
}

func TestHolidayUseCases(t *testing.T) {
	t.Run("getHolidays answers date and name, dropping the id and the period", func(t *testing.T) {
		read := GetHolidays(&fakePeriodFinder{period: &holidayPeriod}, &fakeHolidayReader{
			rows: []HolidayRow{
				storedHoliday("2025-12-02", "Company day"),
				storedHoliday("2025-12-05", "Sinterklaas"),
			},
		})

		got, err := read(1)
		if err != nil {
			t.Fatal(err)
		}
		want := []contract.Holiday{
			{Date: "2025-12-02", Name: "Company day"},
			{Date: "2025-12-05", Name: "Sinterklaas"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("getHolidays reports a missing period with its id, rather than an empty list", func(t *testing.T) {
		reader := &fakeHolidayReader{}
		read := GetHolidays(&fakePeriodFinder{}, reader)

		_, err := read(42)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_MISSING" ||
			appErr.Message != "On-call period not found: 42" {
			t.Fatalf("err = %v, want On-call period not found: 42", err)
		}
		if reader.reads != 0 {
			t.Fatalf("holidays read %d times for a missing period", reader.reads)
		}
	})

	t.Run("replaceHolidays writes the whole set and answers it as submitted", func(t *testing.T) {
		replacer := &fakeHolidayReplacer{}
		replace := ReplaceHolidays(&fakePeriodFinder{period: &holidayPeriod}, replacer)
		input := HolidaySet{ID: 1, Holidays: []domain.HolidayInput{
			{Date: "2025-12-05", Name: "Sinterklaas"},
			{Date: "2025-12-02", Name: "Company day"},
		}}

		got, err := replace(input)
		if err != nil {
			t.Fatal(err)
		}
		want := []contract.Holiday{
			{Date: "2025-12-05", Name: "Sinterklaas"},
			{Date: "2025-12-02", Name: "Company day"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		if replacer.calls != 1 || replacer.periodID != 1 ||
			!reflect.DeepEqual(replacer.holidays, input.Holidays) {
			t.Errorf("replacer = %+v", replacer)
		}
	})

	t.Run("replaceHolidays accepts an empty set and clears the holidays", func(t *testing.T) {
		replacer := &fakeHolidayReplacer{}
		replace := ReplaceHolidays(&fakePeriodFinder{period: &holidayPeriod}, replacer)

		got, err := replace(HolidaySet{ID: 1, Holidays: []domain.HolidayInput{}})
		if err != nil {
			t.Fatal(err)
		}
		if len(got) != 0 {
			t.Errorf("got = %+v, want empty", got)
		}
		if replacer.calls != 1 || len(replacer.holidays) != 0 {
			t.Errorf("replacer = %+v", replacer)
		}
	})

	t.Run("replaceHolidays refuses a date outside the period before anything is written", func(t *testing.T) {
		replacer := &fakeHolidayReplacer{}
		replace := ReplaceHolidays(&fakePeriodFinder{period: &holidayPeriod}, replacer)

		_, err := replace(HolidaySet{ID: 1, Holidays: []domain.HolidayInput{
			{Date: "2025-12-09", Name: "Too late"},
		}})
		if err == nil || err.Error() != "Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08" {
			t.Fatalf("err = %v", err)
		}
		if replacer.calls != 0 {
			t.Fatal("replaceForPeriod ran despite the refusal")
		}
	})

	t.Run("replaceHolidays refuses a repeated date before anything is written", func(t *testing.T) {
		replacer := &fakeHolidayReplacer{}
		replace := ReplaceHolidays(&fakePeriodFinder{period: &holidayPeriod}, replacer)

		_, err := replace(HolidaySet{ID: 1, Holidays: []domain.HolidayInput{
			{Date: "2025-12-03", Name: "Company day"},
			{Date: "2025-12-03", Name: "The same day again"},
		}})
		if err == nil || err.Error() != "Holiday already registered for this date" {
			t.Fatalf("err = %v", err)
		}
		if replacer.calls != 0 {
			t.Fatal("replaceForPeriod ran despite the refusal")
		}
	})

	t.Run("replaceHolidays reports a missing period with its id, before looking at the dates", func(t *testing.T) {
		replacer := &fakeHolidayReplacer{}
		replace := ReplaceHolidays(&fakePeriodFinder{}, replacer)

		_, err := replace(HolidaySet{ID: 42, Holidays: []domain.HolidayInput{
			{Date: "2025-12-02", Name: "Company day"},
		}})
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_MISSING" ||
			appErr.Message != "On-call period not found: 42" {
			t.Fatalf("err = %v, want On-call period not found: 42", err)
		}
		if replacer.calls != 0 {
			t.Fatal("replaceForPeriod ran for a missing period")
		}
	})
}
