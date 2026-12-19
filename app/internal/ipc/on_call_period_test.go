package ipc

import (
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

type immediateTransactions struct{}

func (immediateTransactions) Transaction(work func() error) error { return work() }

// fakeOnCallPeriods is an in-memory on_call_period table for the IPC tests. The real store is
// exercised by the store suite and the golden replay.
type fakeOnCallPeriods struct {
	rows     map[int]usecase.PeriodRow
	nextID   int
	holidays *fakeHolidays
}

func newFakeOnCallPeriods(holidays *fakeHolidays) *fakeOnCallPeriods {
	return &fakeOnCallPeriods{rows: map[int]usecase.PeriodRow{}, nextID: 1, holidays: holidays}
}

func (f *fakeOnCallPeriods) FindAll() ([]usecase.PeriodRow, error) {
	rows := make([]usecase.PeriodRow, 0, len(f.rows))
	for _, row := range f.rows {
		rows = append(rows, row)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].StartDateTime != rows[j].StartDateTime {
			return rows[i].StartDateTime < rows[j].StartDateTime
		}
		return rows[i].ID < rows[j].ID
	})
	return rows, nil
}

func (f *fakeOnCallPeriods) FindById(id int) (*usecase.PeriodRow, error) {
	row, ok := f.rows[id]
	if !ok {
		return nil, nil
	}
	return &row, nil
}

func (f *fakeOnCallPeriods) FindByFeedKey(feedKey string) (*usecase.PeriodRow, error) {
	if feedKey == "" {
		return nil, nil
	}
	for _, row := range f.rows {
		if row.FeedKey == feedKey {
			copied := row
			return &copied, nil
		}
	}
	return nil, nil
}

func (f *fakeOnCallPeriods) FindPage(limit, offset int, sorts []usecase.SortOrder) ([]usecase.PeriodRow, error) {
	rows := make([]usecase.PeriodRow, 0, len(f.rows))
	for _, row := range f.rows {
		rows = append(rows, row)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		for _, order := range sorts {
			comparison := 0
			switch order.Field {
			case "id":
				comparison = rows[i].ID - rows[j].ID
			case "startDateTime":
				comparison = strings.Compare(rows[i].StartDateTime, rows[j].StartDateTime)
			case "endDateTime":
				comparison = strings.Compare(rows[i].EndDateTime, rows[j].EndDateTime)
			case "createdAt":
				comparison = strings.Compare(rows[i].CreatedAt, rows[j].CreatedAt)
			}
			if comparison != 0 {
				if order.Direction == usecase.SortDescending {
					return comparison > 0
				}
				return comparison < 0
			}
		}
		return false
	})
	if offset >= len(rows) {
		return []usecase.PeriodRow{}, nil
	}
	end := offset + limit
	if end > len(rows) {
		end = len(rows)
	}
	return append([]usecase.PeriodRow(nil), rows[offset:end]...), nil
}

func (f *fakeOnCallPeriods) Count() (int, error) { return len(f.rows), nil }

func (f *fakeOnCallPeriods) Create(values usecase.PeriodColumns) (*usecase.PeriodRow, error) {
	row := usecase.PeriodRow{
		ID:                   f.nextID,
		StartDateTime:        values.StartDateTime,
		EndDateTime:          values.EndDateTime,
		CreatedAt:            values.CreatedAt,
		FeedKey:              values.FeedKey,
		LastFedStartDateTime: values.LastFedStartDateTime,
		LastFedEndDateTime:   values.LastFedEndDateTime,
	}
	f.nextID++
	f.rows[row.ID] = row
	return &row, nil
}

func (f *fakeOnCallPeriods) CreateImported(values usecase.PeriodColumns) (*usecase.PeriodRow, bool, error) {
	created, err := f.Create(values)
	return created, err == nil, err
}

func (f *fakeOnCallPeriods) FollowFeedRange(id int, start, end string) (bool, error) {
	row, ok := f.rows[id]
	if !ok {
		return false, nil
	}
	row.StartDateTime = start
	row.EndDateTime = end
	row.LastFedStartDateTime = start
	row.LastFedEndDateTime = end
	f.rows[id] = row
	return true, nil
}

func (f *fakeOnCallPeriods) Update(id int, edits usecase.PeriodEdits) (bool, error) {
	row, ok := f.rows[id]
	if !ok {
		return false, nil
	}
	row.StartDateTime = edits.StartDateTime
	row.EndDateTime = edits.EndDateTime
	f.rows[id] = row
	return true, nil
}

func (f *fakeOnCallPeriods) ExistsOverlapping(start, end string, excludeID *int) (bool, error) {
	for id, row := range f.rows {
		if excludeID != nil && id == *excludeID {
			continue
		}
		if row.StartDateTime < end && row.EndDateTime > start {
			return true, nil
		}
	}
	return false, nil
}

func (f *fakeOnCallPeriods) DeleteById(id int) (bool, error) {
	if _, ok := f.rows[id]; !ok {
		return false, nil
	}
	delete(f.rows, id)
	if f.holidays != nil {
		delete(f.holidays.rows, id)
	}
	return true, nil
}

func (f *fakeOnCallPeriods) DeleteWithDismissal(id int, _, _ string) (bool, error) {
	return f.DeleteById(id)
}

func mustPeriodWindow(start, end string) contract.NewOnCallPeriod {
	return contract.NewOnCallPeriod{StartDateTime: stringRef(start), EndDateTime: stringRef(end)}
}

func periodResponse(id int, start, end string, holidays ...contract.Holiday) contract.OnCallPeriodResponse {
	if holidays == nil {
		holidays = []contract.Holiday{}
	}
	return contract.OnCallPeriodResponse{
		ID:            id,
		StartDateTime: start + ":00",
		EndDateTime:   end + ":00",
		Holidays:      holidays,
		CreatedAt:     "2026-01-05T14:00:00",
	}
}

func TestOnCallPeriodIPC(t *testing.T) {
	const periodStart = "2025-12-01T14:00"
	const periodEnd = "2025-12-08T14:00"
	const nextStart = "2025-12-08T14:00"
	const nextEnd = "2025-12-15T14:00"
	const lastStart = "2025-12-15T14:00"
	const lastEnd = "2025-12-22T14:00"

	newFixture := func(t *testing.T) (*OnCallPeriodService, *fakeOnCallPeriods, *fakeHolidays) {
		t.Helper()
		holidays := newFakeHolidays()
		periods := newFakeOnCallPeriods(holidays)
		return NewOnCallPeriodService(
			periods,
			holidays,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			immediateTransactions{},
		), periods, holidays
	}

	create := func(t *testing.T, service *OnCallPeriodService, start, end string) contract.OnCallPeriodResponse {
		t.Helper()
		got, err := service.Create(mustPeriodWindow(start, end))
		if err != nil {
			t.Fatalf("create(%s, %s): %v", start, end, err)
		}
		return got
	}

	t.Run("create stores the range, stamps with the business clock and answers API timestamps", func(t *testing.T) {
		service, periods, _ := newFixture(t)

		got, err := service.Create(mustPeriodWindow(periodStart, periodEnd))
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, periodResponse(1, periodStart, periodEnd)) {
			t.Errorf("response = %+v", got)
		}
		row, _ := periods.FindById(1)
		wantRow := usecase.PeriodRow{ID: 1, StartDateTime: periodStart, EndDateTime: periodEnd, CreatedAt: "2026-01-05T14:00"}
		if row == nil || !reflect.DeepEqual(*row, wantRow) {
			t.Errorf("stored row = %+v, want %+v", row, wantRow)
		}
	})

	t.Run("create refuses an overlap by an hour, and accepts a boundary touch", func(t *testing.T) {
		service, _, _ := newFixture(t)
		create(t, service, periodStart, periodEnd)

		_, err := service.Create(mustPeriodWindow("2025-12-08T13:00", "2025-12-09T13:00"))
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_OVERLAP" ||
			refusal.Message != "The requested period overlaps with an existing on-call period." {
			t.Errorf("overlap refusal = %+v", refusal)
		}

		got, err := service.Create(mustPeriodWindow(nextStart, nextEnd))
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, periodResponse(2, nextStart, nextEnd)) {
			t.Errorf("next = %+v", got)
		}
	})

	t.Run("create refuses a short period and an inverted range, in the validator's order", func(t *testing.T) {
		service, _, _ := newFixture(t)

		_, err := service.Create(mustPeriodWindow("2025-12-01T14:00", "2025-12-01T14:59"))
		refusal := appError(t, err)
		if refusal.Code != "INVALID_ON_CALL_PERIOD" || refusal.Message != "Period must be at least 1 hour" {
			t.Errorf("short refusal = %+v", refusal)
		}

		_, err = service.Create(mustPeriodWindow("2025-12-01T14:00", "2025-12-01T13:00"))
		refusal = appError(t, err)
		if refusal.Code != "INVALID_ON_CALL_PERIOD" ||
			refusal.Message != "endDateTime must be after startDateTime" {
			t.Errorf("inverted refusal = %+v", refusal)
		}
	})

	t.Run("create refuses an impossible calendar day at the boundary with its field path", func(t *testing.T) {
		service, _, _ := newFixture(t)

		_, err := service.Create(mustPeriodWindow("2026-02-30T10:00", "2026-03-02T10:00"))
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "startDateTime" ||
			refusal.Details[0].Message != "Expected a date and a time of day that exist" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses payloads whose timestamps are not the store form", func(t *testing.T) {
		service, _, _ := newFixture(t)

		_, err := service.Create(mustPeriodWindow("2025-12-01", "2025-12-08"))
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 2 ||
			refusal.Details[0].Field != "startDateTime" ||
			refusal.Details[1].Field != "endDateTime" {
			t.Errorf("refusal = %+v", refusal)
		}

		_, err = service.Create(contract.NewOnCallPeriod{})
		refusal = appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 2 ||
			refusal.Details[0].Message != "Invalid input: expected string, received undefined" {
			t.Errorf("missing refusal = %+v", refusal)
		}
	})

	t.Run("get answers the period with its holidays in date order and refuses a missing id", func(t *testing.T) {
		service, _, holidays := newFixture(t)
		created := create(t, service, periodStart, periodEnd)
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: created.ID, Name: "Later", Date: "2025-12-05"})
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: created.ID, Name: "Earlier", Date: "2025-12-02"})

		got, err := service.Get(contract.OnCallPeriodRequest{ID: created.ID})
		if err != nil {
			t.Fatal(err)
		}
		want := periodResponse(created.ID, periodStart, periodEnd,
			contract.Holiday{Date: "2025-12-02", Name: "Earlier"},
			contract.Holiday{Date: "2025-12-05", Name: "Later"},
		)
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}

		_, err = service.Get(contract.OnCallPeriodRequest{ID: 99})
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 99" {
			t.Errorf("missing refusal = %+v", refusal)
		}
	})

	t.Run("list answers newest first with page holidays, paging, sorting and totals", func(t *testing.T) {
		service, _, holidays := newFixture(t)
		first := create(t, service, periodStart, periodEnd)
		second := create(t, service, nextStart, nextEnd)
		third := create(t, service, lastStart, lastEnd)
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: first.ID, Name: "Company day", Date: "2025-12-02"})

		got, err := service.List(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallPeriodList{
			Content: []contract.OnCallPeriodResponse{
				periodResponse(third.ID, lastStart, lastEnd),
				periodResponse(second.ID, nextStart, nextEnd),
				periodResponse(first.ID, periodStart, periodEnd,
					contract.Holiday{Date: "2025-12-02", Name: "Company day"}),
			},
			Page: 0, Size: 20, TotalElements: 3, TotalPages: 1,
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}

		pageNumber := 1
		size := 2
		sortSpec := "endDateTime,asc"
		paged, err := service.List(contract.PageQuery{Page: &pageNumber, Size: &size, Sort: &sortSpec})
		if err != nil {
			t.Fatal(err)
		}
		if len(paged.Content) != 1 || paged.Content[0].ID != third.ID ||
			paged.Page != 1 || paged.Size != 2 || paged.TotalElements != 3 || paged.TotalPages != 2 {
			t.Errorf("paged = %+v", paged)
		}

		createdSort := "createdAt,desc"
		byCreation, err := service.List(contract.PageQuery{Sort: &createdSort})
		if err != nil {
			t.Fatal(err)
		}
		ids := []int{}
		for _, period := range byCreation.Content {
			ids = append(ids, period.ID)
		}
		if !reflect.DeepEqual(ids, []int{first.ID, second.ID, third.ID}) {
			t.Errorf("tie-broken ids = %v, want [1 2 3]", ids)
		}
	})

	t.Run("list answers an empty page with totalPages 0 and refuses invalid queries", func(t *testing.T) {
		service, _, _ := newFixture(t)

		empty, err := service.List(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		wantEmpty := contract.OnCallPeriodList{
			Content: []contract.OnCallPeriodResponse{},
			Page:    0, Size: 20, TotalElements: 0, TotalPages: 0,
		}
		if !reflect.DeepEqual(empty, wantEmpty) {
			t.Errorf("empty = %+v, want %+v", empty, wantEmpty)
		}

		bogus := "bogus"
		_, err = service.List(contract.PageQuery{Sort: &bogus})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_PAGINATION" ||
			refusal.Message != "Unknown sort field 'bogus'. Allowed fields: [createdAt, endDateTime, id, startDateTime]." {
			t.Errorf("bogus sort = %+v", refusal)
		}

		page := -1
		_, err = service.List(contract.PageQuery{Page: &page})
		refusal = appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 || refusal.Details[0].Field != "page" {
			t.Errorf("page refusal = %+v", refusal)
		}

		size := 101
		_, err = service.List(contract.PageQuery{Size: &size})
		refusal = appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 || refusal.Details[0].Field != "size" {
			t.Errorf("size refusal = %+v", refusal)
		}
	})

	t.Run("update rewrites the range, keeps createdAt, prunes holidays and refuses overlap or missing row", func(t *testing.T) {
		service, _, holidays := newFixture(t)
		created := create(t, service, periodStart, periodEnd)
		create(t, service, nextStart, nextEnd)
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: created.ID, Name: "Inside", Date: "2025-12-05"})
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: created.ID, Name: "Past the new end", Date: "2025-12-06"})

		shorterStart := periodStart
		shorterEnd := "2025-12-05T14:00"
		got, err := service.Update(contract.OnCallPeriodUpdate{
			ID: created.ID, StartDateTime: &shorterStart, EndDateTime: &shorterEnd,
		})
		if err != nil {
			t.Fatal(err)
		}
		want := periodResponse(created.ID, periodStart, "2025-12-05T14:00",
			contract.Holiday{Date: "2025-12-05", Name: "Inside"})
		if !reflect.DeepEqual(got, want) {
			t.Errorf("update response = %+v, want %+v", got, want)
		}

		// Updating a row to the range it already holds does not count itself as overlapping.
		got, err = service.Update(contract.OnCallPeriodUpdate{
			ID: created.ID, StartDateTime: &shorterStart, EndDateTime: &shorterEnd,
		})
		if err != nil || got.ID != created.ID {
			t.Errorf("self update = (%+v, %v)", got, err)
		}

		overlapStart := "2025-12-15T13:00"
		overlapEnd := "2025-12-16T13:00"
		_, err = service.Update(contract.OnCallPeriodUpdate{
			ID: created.ID, StartDateTime: &overlapStart, EndDateTime: &overlapEnd,
		})
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_OVERLAP" ||
			refusal.Message != "The requested period overlaps with an existing on-call period." {
			t.Errorf("overlap refusal = %+v", refusal)
		}

		// Next period ends 2025-12-15T14:00, so a range inside it overlaps.
		insideStart := "2025-12-10T00:00"
		insideEnd := "2025-12-11T00:00"
		_, err = service.Update(contract.OnCallPeriodUpdate{
			ID: created.ID, StartDateTime: &insideStart, EndDateTime: &insideEnd,
		})
		refusal = appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_OVERLAP" {
			t.Errorf("inside next period refusal = %+v", refusal)
		}

		missingStart := "2025-12-22T14:00"
		missingEnd := "2025-12-23T14:00"
		_, err = service.Update(contract.OnCallPeriodUpdate{
			ID: 42, StartDateTime: &missingStart, EndDateTime: &missingEnd,
		})
		refusal = appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("missing refusal = %+v", refusal)
		}
	})

	t.Run("delete removes the period with its holidays and answers the same for an already-gone id", func(t *testing.T) {
		service, periods, holidays := newFixture(t)
		created := create(t, service, periodStart, periodEnd)
		_, _ = holidays.Create(usecase.HolidayValues{OnCallPeriodID: created.ID, Name: "Company day", Date: "2025-12-02"})

		if err := service.Delete(contract.OnCallPeriodRequest{ID: created.ID}); err != nil {
			t.Fatal(err)
		}
		found, _ := periods.FindById(created.ID)
		if found != nil {
			t.Errorf("period after delete = %+v, want nil", found)
		}
		rows, _ := holidays.FindByPeriodId(created.ID)
		if len(rows) != 0 {
			t.Errorf("holidays after delete = %+v, want empty", rows)
		}

		if err := service.Delete(contract.OnCallPeriodRequest{ID: 7}); err != nil {
			t.Errorf("delete missing = %v, want nil", err)
		}
	})

}
