package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func usecaseFixedClock(t *testing.T, instant string) domain.Clock {
	t.Helper()
	clock, err := domain.FixedClockFromString(instant)
	if err != nil {
		t.Fatalf("FixedClockFromString(%q): %v", instant, err)
	}
	return clock
}

type fakePeriodCreator struct {
	overlapping bool
	created     *PeriodRow
	values      PeriodColumns
	existsArgs  struct {
		start, end string
		exclude    *int
	}
}

func (f *fakePeriodCreator) ExistsOverlapping(start, end string, excludeID *int) (bool, error) {
	f.existsArgs.start = start
	f.existsArgs.end = end
	f.existsArgs.exclude = excludeID
	return f.overlapping, nil
}

func (f *fakePeriodCreator) Create(values PeriodColumns) (*PeriodRow, error) {
	f.values = values
	if f.created != nil {
		return f.created, nil
	}
	return &PeriodRow{
		ID:            1,
		StartDateTime: values.StartDateTime,
		EndDateTime:   values.EndDateTime,
		CreatedAt:     values.CreatedAt,
	}, nil
}

type fakePeriodByID struct {
	rows map[int]PeriodRow
}

func (f *fakePeriodByID) FindById(id int) (*PeriodRow, error) {
	row, ok := f.rows[id]
	if !ok {
		return nil, nil
	}
	return &row, nil
}

func (f *fakePeriodByID) FindByPeriodId(periodID int) ([]HolidayRow, error) {
	return []HolidayRow{
		{ID: 2, OnCallPeriodID: periodID, Date: "2025-12-05", Name: "Later"},
		{ID: 1, OnCallPeriodID: periodID, Date: "2025-12-02", Name: "Earlier"},
	}, nil
}

type fakePeriodDeleter struct {
	period      *PeriodRow
	findErr     error
	deleteErr   error
	deleted     []int
	feedKey     string
	dismissedAt string
	deleteCalls int
}

func (f *fakePeriodDeleter) FindById(int) (*PeriodRow, error) {
	return f.period, f.findErr
}

func (f *fakePeriodDeleter) DeleteById(id int) (bool, error) {
	f.deleted = append(f.deleted, id)
	return id == 1, nil
}

func (f *fakePeriodDeleter) DeleteWithDismissal(id int, feedKey, dismissedAt string) (bool, error) {
	f.deleteCalls++
	f.deleted = append(f.deleted, id)
	f.feedKey = feedKey
	f.dismissedAt = dismissedAt
	return id == 1, f.deleteErr
}

type fakePeriodPager struct {
	rows        []PeriodRow
	total       int
	lastLimit   int
	lastOffset  int
	lastSorts   []SortOrder
	holidayRows []HolidayRow
	holidayIDs  []int
}

func (f *fakePeriodPager) Count() (int, error) { return f.total, nil }

func (f *fakePeriodPager) FindPage(limit, offset int, sorts []SortOrder) ([]PeriodRow, error) {
	f.lastLimit = limit
	f.lastOffset = offset
	f.lastSorts = append([]SortOrder(nil), sorts...)
	if offset >= len(f.rows) {
		return []PeriodRow{}, nil
	}
	end := offset + limit
	if end > len(f.rows) {
		end = len(f.rows)
	}
	return append([]PeriodRow(nil), f.rows[offset:end]...), nil
}

func (f *fakePeriodPager) FindByPeriodIds(periodIDs []int) ([]HolidayRow, error) {
	f.holidayIDs = append([]int(nil), periodIDs...)
	return f.holidayRows, nil
}

func TestPeriodUseCases(t *testing.T) {
	t.Run("create validates, refuses overlap, stamps with the business clock and answers API timestamps", func(t *testing.T) {
		creator := &fakePeriodCreator{}
		create := CreateOnCallPeriod(creator, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		got, err := create(NewOnCallPeriod{
			StartDateTime: "2025-12-01T14:00",
			EndDateTime:   "2025-12-08T14:00",
		})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallPeriodResponse{
			ID:            1,
			StartDateTime: "2025-12-01T14:00:00",
			EndDateTime:   "2025-12-08T14:00:00",
			Holidays:      []contract.Holiday{},
			CreatedAt:     "2026-01-05T14:00:00",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		if creator.values.StartDateTime != "2025-12-01T14:00" ||
			creator.values.EndDateTime != "2025-12-08T14:00" ||
			creator.values.CreatedAt != "2026-01-05T14:00" {
			t.Errorf("create values = %+v", creator.values)
		}
		if creator.existsArgs.exclude != nil {
			t.Errorf("exclude = %v, want nil on create", *creator.existsArgs.exclude)
		}
	})

	t.Run("create refuses an overlap before writing", func(t *testing.T) {
		creator := &fakePeriodCreator{overlapping: true}
		create := CreateOnCallPeriod(creator, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := create(NewOnCallPeriod{
			StartDateTime: "2025-12-01T14:00",
			EndDateTime:   "2025-12-08T14:00",
		})
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_OVERLAP" {
			t.Fatalf("err = %v, want ON_CALL_PERIOD_OVERLAP", err)
		}
		if creator.values != (PeriodColumns{}) {
			t.Errorf("create ran despite overlap: %+v", creator.values)
		}
	})

	t.Run("get answers the period with its holidays or refuses a missing one", func(t *testing.T) {
		periods := &fakePeriodByID{rows: map[int]PeriodRow{
			1: {
				ID:            1,
				StartDateTime: "2025-12-01T14:00",
				EndDateTime:   "2025-12-08T14:00",
				CreatedAt:     "2026-01-05T14:00",
			},
		}}
		get := GetOnCallPeriod(periods, periods)

		got, err := get(1)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallPeriodResponse{
			ID:            1,
			StartDateTime: "2025-12-01T14:00:00",
			EndDateTime:   "2025-12-08T14:00:00",
			Holidays: []contract.Holiday{
				{Date: "2025-12-05", Name: "Later"},
				{Date: "2025-12-02", Name: "Earlier"},
			},
			CreatedAt: "2026-01-05T14:00:00",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}

		_, err = get(99)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_MISSING" ||
			appErr.Message != "On-call period not found: 99" {
			t.Fatalf("missing err = %v", err)
		}
	})

	t.Run("list applies default sort and id tie-breaker, groups page holidays and keeps totals", func(t *testing.T) {
		pager := &fakePeriodPager{
			total: 3,
			rows: []PeriodRow{
				{ID: 2, StartDateTime: "2025-12-08T14:00", EndDateTime: "2025-12-15T14:00", CreatedAt: "2026-01-05T14:00"},
				{ID: 1, StartDateTime: "2025-12-01T14:00", EndDateTime: "2025-12-08T14:00", CreatedAt: "2026-01-05T14:00"},
			},
			holidayRows: []HolidayRow{
				{ID: 5, OnCallPeriodID: 1, Date: "2025-12-02", Name: "Company day"},
				{ID: 6, OnCallPeriodID: 2, Date: "2025-12-09", Name: "Later"},
			},
		}
		list := ListOnCallPeriods(pager, pager)

		got, err := list(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		wantSorts := []SortOrder{
			{Field: "startDateTime", Direction: SortDescending},
			{Field: "id", Direction: SortAscending},
		}
		if !reflect.DeepEqual(pager.lastSorts, wantSorts) ||
			pager.lastLimit != DefaultSize || pager.lastOffset != 0 {
			t.Errorf("page request = limit %d offset %d sorts %+v", pager.lastLimit, pager.lastOffset, pager.lastSorts)
		}
		if !reflect.DeepEqual(pager.holidayIDs, []int{2, 1}) {
			t.Errorf("holiday ids = %v, want [2 1]", pager.holidayIDs)
		}
		if got.Page != 0 || got.Size != 20 || got.TotalElements != 3 || got.TotalPages != 1 ||
			len(got.Content) != 2 {
			t.Fatalf("list metadata = %+v", got)
		}
		if len(got.Content[0].Holidays) != 1 || got.Content[0].Holidays[0].Name != "Later" {
			t.Errorf("period 2 holidays = %+v", got.Content[0].Holidays)
		}
		if len(got.Content[1].Holidays) != 1 || got.Content[1].Holidays[0].Name != "Company day" {
			t.Errorf("period 1 holidays = %+v", got.Content[1].Holidays)
		}
	})

	t.Run("list answers an empty page with totalPages 0 and does not query holidays", func(t *testing.T) {
		pager := &fakePeriodPager{total: 0, rows: []PeriodRow{}, holidayIDs: []int{99}}
		list := ListOnCallPeriods(pager, pager)

		got, err := list(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		if got.TotalPages != 0 || len(got.Content) != 0 || got.Content == nil {
			t.Errorf("empty page = %+v", got)
		}
		if len(pager.holidayIDs) != 1 || pager.holidayIDs[0] != 99 {
			t.Errorf("holidays queried for empty page: %v", pager.holidayIDs)
		}
	})
}

func TestDeleteOnCallPeriodImported(t *testing.T) {
	period := &PeriodRow{ID: 8, FeedKey: "rotation|2026-01-12T09:00"}
	deleter := &fakePeriodDeleter{period: period}
	remove := DeleteOnCallPeriod(deleter, usecaseFixedClock(t, "2026-01-05T13:07:59Z"))

	if err := remove(period.ID); err != nil {
		t.Fatal(err)
	}
	if deleter.deleteCalls != 1 || !reflect.DeepEqual(deleter.deleted, []int{period.ID}) ||
		deleter.feedKey != period.FeedKey || deleter.dismissedAt != "2026-01-05T14:07" {
		t.Errorf("delete args = calls %d, ids %v, key %q, timestamp %q", deleter.deleteCalls, deleter.deleted, deleter.feedKey, deleter.dismissedAt)
	}
}

func TestDeleteOnCallPeriodHandMade(t *testing.T) {
	period := &PeriodRow{ID: 9}
	deleter := &fakePeriodDeleter{period: period}
	remove := DeleteOnCallPeriod(deleter, usecaseFixedClock(t, "2026-01-05T13:07:59Z"))

	if err := remove(period.ID); err != nil {
		t.Fatal(err)
	}
	if deleter.deleteCalls != 1 || deleter.feedKey != "" {
		t.Errorf("delete args = calls %d, key %q; want one call with empty key", deleter.deleteCalls, deleter.feedKey)
	}
}

func TestDeleteOnCallPeriodMissing(t *testing.T) {
	deleter := &fakePeriodDeleter{}
	remove := DeleteOnCallPeriod(deleter, usecaseFixedClock(t, "2026-01-05T13:07:59Z"))

	if err := remove(99); err != nil {
		t.Fatal(err)
	}
	if deleter.deleteCalls != 0 || len(deleter.deleted) != 0 {
		t.Errorf("delete calls = %d, ids = %v; want no store write", deleter.deleteCalls, deleter.deleted)
	}
}

func TestDeleteOnCallPeriodStoreErrors(t *testing.T) {
	failure := errors.New("store failed")
	deleter := &fakePeriodDeleter{period: &PeriodRow{ID: 1}, deleteErr: failure}
	remove := DeleteOnCallPeriod(deleter, usecaseFixedClock(t, "2026-01-05T13:07:59Z"))
	if err := remove(1); err != failure {
		t.Errorf("delete err = %v, want %v", err, failure)
	}

	deleter = &fakePeriodDeleter{findErr: failure}
	remove = DeleteOnCallPeriod(deleter, usecaseFixedClock(t, "2026-01-05T13:07:59Z"))
	if err := remove(1); err != failure || deleter.deleteCalls != 0 {
		t.Errorf("find error = %v; delete calls = %d, want original error and no write", err, deleter.deleteCalls)
	}
}

type fakeCurrentPeriodLister struct {
	rows []PeriodRow
}

func (f *fakeCurrentPeriodLister) FindAll() ([]PeriodRow, error) {
	return append([]PeriodRow(nil), f.rows...), nil
}

func TestReadCurrentOnCall(t *testing.T) {
	clock := usecaseFixedClock(t, "2026-01-07T08:00:00Z") // 09:00 Amsterdam

	period := func(id int, startDateTime, endDateTime string) PeriodRow {
		return PeriodRow{ID: id, StartDateTime: startDateTime, EndDateTime: endDateTime, CreatedAt: "2026-01-01T10:00"}
	}
	reading := func(rows ...PeriodRow) func() (CurrentOnCall, error) {
		return ReadCurrentOnCall(&fakeCurrentPeriodLister{rows: rows}, clock)
	}

	t.Run("answers the period the clock is inside, with status active", func(t *testing.T) {
		rows := []PeriodRow{
			period(1, "2025-12-29T14:00", "2026-01-05T14:00"),
			period(2, "2026-01-05T14:00", "2026-01-12T14:00"),
			period(3, "2026-01-12T14:00", "2026-01-19T14:00"),
		}
		got, err := reading(rows...)()
		if err != nil {
			t.Fatal(err)
		}
		wantPeriod := rows[1]
		if got.Status != OnCallStatusActive || got.Period == nil || !reflect.DeepEqual(*got.Period, wantPeriod) {
			t.Errorf("got = %+v, want active %+v", got, wantPeriod)
		}
	})

	t.Run("answers the next handover as scheduled when nothing is in progress", func(t *testing.T) {
		next := period(3, "2026-01-12T14:00", "2026-01-19T14:00")
		got, err := reading(next)()
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != OnCallStatusScheduled || got.Period == nil || !reflect.DeepEqual(*got.Period, next) {
			t.Errorf("got = %+v, want scheduled %+v", got, next)
		}
	})

	t.Run("picks the earliest of several future periods, not the order the store returned", func(t *testing.T) {
		later := period(4, "2026-01-19T14:00", "2026-01-26T14:00")
		sooner := period(3, "2026-01-12T14:00", "2026-01-19T14:00")
		got, err := reading(later, sooner)()
		if err != nil {
			t.Fatal(err)
		}
		if got.Period == nil || got.Period.ID != 3 {
			t.Errorf("period = %+v, want id 3", got.Period)
		}
	})

	t.Run("treats the handover minute as the next period, the end being exclusive", func(t *testing.T) {
		ending := period(2, "2026-01-05T14:00", "2026-01-07T09:00")
		starting := period(3, "2026-01-07T09:00", "2026-01-12T14:00")
		got, err := reading(ending, starting)()
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != OnCallStatusActive || got.Period == nil || got.Period.ID != 3 {
			t.Errorf("got = %+v, want active id 3", got)
		}
	})

	t.Run("answers none when the store holds only past periods", func(t *testing.T) {
		past := period(1, "2025-12-29T14:00", "2026-01-05T14:00")
		got, err := reading(past)()
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != OnCallStatusNone || got.Period != nil {
			t.Errorf("got = %+v, want none", got)
		}
	})
}
