package ipc

import (
	"reflect"
	"sort"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

type fakeHolidayPeriods struct {
	periods map[int]usecase.PeriodRow
}

func (f *fakeHolidayPeriods) FindById(id int) (*usecase.PeriodRow, error) {
	period, ok := f.periods[id]
	if !ok {
		return nil, nil
	}
	row := period
	return &row, nil
}

type fakeHolidays struct {
	rows   map[int][]usecase.HolidayRow
	nextID int
}

func newFakeHolidays() *fakeHolidays {
	return &fakeHolidays{rows: map[int][]usecase.HolidayRow{}, nextID: 1}
}

func (f *fakeHolidays) FindByPeriodId(periodID int) ([]usecase.HolidayRow, error) {
	rows := append([]usecase.HolidayRow(nil), f.rows[periodID]...)
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Date < rows[j].Date })
	return rows, nil
}

func (f *fakeHolidays) FindByPeriodIds(periodIDs []int) ([]usecase.HolidayRow, error) {
	var rows []usecase.HolidayRow
	for _, periodID := range periodIDs {
		rows = append(rows, f.rows[periodID]...)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Date != rows[j].Date {
			return rows[i].Date < rows[j].Date
		}
		return rows[i].ID < rows[j].ID
	})
	return rows, nil
}

func (f *fakeHolidays) Create(values usecase.HolidayValues) (*usecase.HolidayRow, error) {
	row := usecase.HolidayRow{
		ID: f.nextID, OnCallPeriodID: values.OnCallPeriodID, Date: values.Date, Name: values.Name,
	}
	f.nextID++
	f.rows[values.OnCallPeriodID] = append(f.rows[values.OnCallPeriodID], row)
	return &row, nil
}

func (f *fakeHolidays) ReplaceForPeriod(periodID int, holidays []domain.HolidayInput) ([]usecase.HolidayRow, error) {
	rows := make([]usecase.HolidayRow, 0, len(holidays))
	for _, holiday := range holidays {
		row := usecase.HolidayRow{
			ID: f.nextID, OnCallPeriodID: periodID, Date: holiday.Date, Name: holiday.Name,
		}
		f.nextID++
		rows = append(rows, row)
	}
	f.rows[periodID] = rows
	return f.FindByPeriodId(periodID)
}

func (f *fakeHolidays) DeleteOutOfRange(periodID int, startDate, endDate string) error {
	kept := []usecase.HolidayRow{}
	for _, row := range f.rows[periodID] {
		if row.Date >= startDate && row.Date <= endDate {
			kept = append(kept, row)
		}
	}
	f.rows[periodID] = kept
	return nil
}

func newHolidayServiceFixture() (*HolidayService, *fakeHolidays) {
	periods := &fakeHolidayPeriods{periods: map[int]usecase.PeriodRow{
		1: {
			ID:            1,
			StartDateTime: "2025-12-01T14:00",
			EndDateTime:   "2025-12-08T14:00",
			CreatedAt:     "2026-01-05T14:00",
		},
	}}
	holidays := newFakeHolidays()
	return NewHolidayService(periods, holidays), holidays
}

func holidayRows(service *HolidayService, t *testing.T, id int) []contract.Holiday {
	t.Helper()
	got, err := service.GetHolidays(contract.HolidayPeriodRequest{ID: id})
	if err != nil {
		t.Fatalf("GetHolidays(%d): %v", id, err)
	}
	return got
}

func TestHolidayIPC(t *testing.T) {
	const outside = "Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08"

	t.Run("reads the period's stored set in date order", func(t *testing.T) {
		service, holidays := newHolidayServiceFixture()
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: 1, Name: "Sinterklaas", Date: "2025-12-05"})
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: 1, Name: "Company day", Date: "2025-12-02"})

		got := holidayRows(service, t, 1)
		want := []contract.Holiday{
			{Date: "2025-12-02", Name: "Company day"},
			{Date: "2025-12-05", Name: "Sinterklaas"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("holidays = %+v, want %+v", got, want)
		}
	})

	t.Run("reports ON_CALL_PERIOD_MISSING when the period is not stored", func(t *testing.T) {
		service, _ := newHolidayServiceFixture()

		_, err := service.GetHolidays(contract.HolidayPeriodRequest{ID: 42})
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("replaces the set wholesale and answers it as submitted, while the read sorts it", func(t *testing.T) {
		service, holidays := newHolidayServiceFixture()
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: 1, Name: "Old day", Date: "2025-12-02"})

		got, err := service.ReplaceHolidays(contract.HolidaySetRequest{
			ID: 1,
			Holidays: []contract.Holiday{
				{Date: "2025-12-05", Name: "Sinterklaas"},
				{Date: "2025-12-03", Name: "Company day"},
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		want := []contract.Holiday{
			{Date: "2025-12-05", Name: "Sinterklaas"},
			{Date: "2025-12-03", Name: "Company day"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("replace response = %+v, want %+v", got, want)
		}
		read := holidayRows(service, t, 1)
		wantRead := []contract.Holiday{
			{Date: "2025-12-03", Name: "Company day"},
			{Date: "2025-12-05", Name: "Sinterklaas"},
		}
		if !reflect.DeepEqual(read, wantRead) {
			t.Errorf("read after replace = %+v, want %+v", read, wantRead)
		}
	})

	t.Run("accepts an empty set and clears the holidays", func(t *testing.T) {
		service, holidays := newHolidayServiceFixture()
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: 1, Name: "Company day", Date: "2025-12-02"})

		got, err := service.ReplaceHolidays(contract.HolidaySetRequest{ID: 1, Holidays: []contract.Holiday{}})
		if err != nil {
			t.Fatal(err)
		}
		if len(got) != 0 {
			t.Errorf("response = %+v, want empty", got)
		}
		read, err := holidays.FindByPeriodId(1)
		if err != nil || len(read) != 0 {
			t.Errorf("stored = (%+v, %v), want empty", read, err)
		}
	})

	t.Run("refuses a date outside the period, carrying the row in the field path", func(t *testing.T) {
		service, holidays := newHolidayServiceFixture()
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: 1, Name: "Company day", Date: "2025-12-02"})

		_, err := service.ReplaceHolidays(contract.HolidaySetRequest{
			ID: 1,
			Holidays: []contract.Holiday{
				{Date: "2025-12-03", Name: "Inside"},
				{Date: "2025-12-09", Name: "Past the end"},
			},
		})
		refusal := appError(t, err)
		if refusal.Code != "HOLIDAY_DATE_OUT_OF_PERIOD" || refusal.Message != outside ||
			len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "holidays.1.date" ||
			refusal.Details[0].Message != outside {
			t.Errorf("refusal = %+v", refusal)
		}
		read, _ := holidays.FindByPeriodId(1)
		if len(read) != 1 || read[0].Name != "Company day" {
			t.Errorf("stored set changed: %+v", read)
		}
	})

	t.Run("refuses a repeated date with the app message, at the row that repeats it", func(t *testing.T) {
		service, _ := newHolidayServiceFixture()

		_, err := service.ReplaceHolidays(contract.HolidaySetRequest{
			ID: 1,
			Holidays: []contract.Holiday{
				{Date: "2025-12-02", Name: "Company day"},
				{Date: "2025-12-02", Name: "Company day again"},
			},
		})
		refusal := appError(t, err)
		if refusal.Code != "HOLIDAY_ALREADY_REGISTERED" ||
			refusal.Message != "Holiday already registered for this date" ||
			len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "holidays.1.date" ||
			refusal.Details[0].Message != "Holiday already registered for this date" {
			t.Errorf("refusal = %+v", refusal)
		}
		read := holidayRows(service, t, 1)
		if len(read) != 0 {
			t.Errorf("stored set = %+v, want empty", read)
		}
	})

	t.Run("refuses a holiday whose date the calendar does not have, before the use case runs", func(t *testing.T) {
		service, _ := newHolidayServiceFixture()

		_, err := service.ReplaceHolidays(contract.HolidaySetRequest{
			ID: 1,
			Holidays: []contract.Holiday{
				{Date: "2026-02-30", Name: "Never"},
			},
		})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "holidays.0.date" ||
			refusal.Details[0].Message != "Expected a day that exists" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("reports ON_CALL_PERIOD_MISSING when replacing holidays for a period that is not stored", func(t *testing.T) {
		service, _ := newHolidayServiceFixture()

		_, err := service.ReplaceHolidays(contract.HolidaySetRequest{
			ID:       42,
			Holidays: []contract.Holiday{{Date: "2025-12-02", Name: "Company day"}},
		})
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}
