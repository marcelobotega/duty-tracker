package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// periodUpdateState is the in-memory period and holiday tables the update use case writes. The
// transaction runner snapshots and restores it so rollback is observable without importing the
// store layer into a use-case test.
type periodUpdateState struct {
	periods  map[int]PeriodRow
	holidays map[int][]HolidayRow
}

func (s *periodUpdateState) clone() periodUpdateState {
	copied := periodUpdateState{
		periods:  make(map[int]PeriodRow, len(s.periods)),
		holidays: make(map[int][]HolidayRow, len(s.holidays)),
	}
	for id, period := range s.periods {
		copied.periods[id] = period
	}
	for id, rows := range s.holidays {
		copied.holidays[id] = append([]HolidayRow(nil), rows...)
	}
	return copied
}

type fakePeriodUpdateRepository struct {
	state        *periodUpdateState
	overlapError bool
	findCalls    int
}

func (r *fakePeriodUpdateRepository) FindById(id int) (*PeriodRow, error) {
	r.findCalls++
	row, ok := r.state.periods[id]
	if !ok {
		return nil, nil
	}
	return &row, nil
}

func (r *fakePeriodUpdateRepository) Update(id int, edits PeriodEdits) (bool, error) {
	row, ok := r.state.periods[id]
	if !ok {
		return false, nil
	}
	row.StartDateTime = edits.StartDateTime
	row.EndDateTime = edits.EndDateTime
	r.state.periods[id] = row
	return true, nil
}

func (r *fakePeriodUpdateRepository) ExistsOverlapping(start, end string, excludeID *int) (bool, error) {
	if r.overlapError {
		return true, nil
	}
	for id, row := range r.state.periods {
		if excludeID != nil && id == *excludeID {
			continue
		}
		if row.StartDateTime < end && row.EndDateTime > start {
			return true, nil
		}
	}
	return false, nil
}

type fakeUpdateHolidays struct {
	state       *periodUpdateState
	deleteErr   error
	deleteCalls int
}

func (h *fakeUpdateHolidays) FindByPeriodId(periodID int) ([]HolidayRow, error) {
	return append([]HolidayRow(nil), h.state.holidays[periodID]...), nil
}

func (h *fakeUpdateHolidays) DeleteOutOfRange(periodID int, startDate, endDate string) error {
	h.deleteCalls++
	kept := []HolidayRow{}
	for _, row := range h.state.holidays[periodID] {
		if row.Date >= startDate && row.Date <= endDate {
			kept = append(kept, row)
		}
	}
	h.state.holidays[periodID] = kept
	return h.deleteErr
}

type fakeTransactionRunner struct {
	state       *periodUpdateState
	active      bool
	transaction int
}

func (t *fakeTransactionRunner) Transaction(work func() error) error {
	t.transaction++
	snapshot := t.state.clone()
	t.active = true
	err := work()
	t.active = false
	if err != nil {
		*t.state = snapshot
		return err
	}
	return nil
}

func newPeriodUpdateFixture(t *testing.T) (*fakePeriodUpdateRepository, *fakeUpdateHolidays, *fakeTransactionRunner) {
	t.Helper()
	state := &periodUpdateState{
		periods: map[int]PeriodRow{
			1: {
				ID:            1,
				StartDateTime: "2025-12-01T14:00",
				EndDateTime:   "2025-12-08T14:00",
				CreatedAt:     "2026-01-05T14:00",
			},
		},
		holidays: map[int][]HolidayRow{
			1: {
				{ID: 1, OnCallPeriodID: 1, Date: "2025-12-05", Name: "Inside"},
				{ID: 2, OnCallPeriodID: 1, Date: "2025-12-06", Name: "Past the new end"},
			},
		},
	}
	periods := &fakePeriodUpdateRepository{state: state}
	holidays := &fakeUpdateHolidays{state: state}
	return periods, holidays, &fakeTransactionRunner{state: state}
}

func TestUpdateOnCallPeriod(t *testing.T) {
	shorter := OnCallPeriodUpdate{
		ID:            1,
		StartDateTime: "2025-12-01T14:00",
		EndDateTime:   "2025-12-05T14:00",
	}

	t.Run("stores the new range and the pruned holidays together, or neither", func(t *testing.T) {
		periods, holidays, transactions := newPeriodUpdateFixture(t)
		holidays.deleteErr = errors.New("the period could not be re-read")
		update := UpdateOnCallPeriod(periods, holidays, transactions)

		_, err := update(shorter)
		if err == nil || err.Error() != "the period could not be re-read" {
			t.Fatalf("err = %v, want the re-read failure", err)
		}

		period, _ := periods.FindById(1)
		if period == nil || period.EndDateTime != "2025-12-08T14:00" {
			t.Errorf("period after rollback = %+v, want original end", period)
		}
		if len(holidays.state.holidays[1]) != 2 {
			t.Errorf("holidays after rollback = %+v, want both", holidays.state.holidays[1])
		}
		if transactions.transaction != 1 || holidays.deleteCalls != 1 {
			t.Errorf("transaction calls = %d, delete calls = %d", transactions.transaction, holidays.deleteCalls)
		}
	})

	t.Run("answers the saved period with the holidays the new range keeps", func(t *testing.T) {
		periods, holidays, transactions := newPeriodUpdateFixture(t)
		update := UpdateOnCallPeriod(periods, holidays, transactions)

		got, err := update(shorter)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallPeriodResponse{
			ID:            1,
			StartDateTime: "2025-12-01T14:00:00",
			EndDateTime:   "2025-12-05T14:00:00",
			Holidays:      []contract.Holiday{{Date: "2025-12-05", Name: "Inside"}},
			CreatedAt:     "2026-01-05T14:00:00",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		if !reflect.DeepEqual(holidays.state.holidays[1], []HolidayRow{
			{ID: 1, OnCallPeriodID: 1, Date: "2025-12-05", Name: "Inside"},
		}) {
			t.Errorf("stored holidays = %+v", holidays.state.holidays[1])
		}
	})

	t.Run("refuses an overlap before looking the row up", func(t *testing.T) {
		periods, holidays, transactions := newPeriodUpdateFixture(t)
		periods.overlapError = true
		update := UpdateOnCallPeriod(periods, holidays, transactions)

		_, err := update(shorter)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_OVERLAP" {
			t.Fatalf("err = %v, want ON_CALL_PERIOD_OVERLAP", err)
		}
		if periods.findCalls != 0 || transactions.transaction != 0 || holidays.deleteCalls != 0 {
			t.Errorf("find=%d transaction=%d delete=%d, want all 0",
				periods.findCalls, transactions.transaction, holidays.deleteCalls)
		}
	})

	t.Run("reports ON_CALL_PERIOD_MISSING for an id that is not stored", func(t *testing.T) {
		periods, holidays, transactions := newPeriodUpdateFixture(t)
		update := UpdateOnCallPeriod(periods, holidays, transactions)

		_, err := update(OnCallPeriodUpdate{
			ID:            42,
			StartDateTime: "2025-12-08T14:00",
			EndDateTime:   "2025-12-09T14:00",
		})
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "ON_CALL_PERIOD_MISSING" ||
			appErr.Message != "On-call period not found: 42" {
			t.Fatalf("err = %v", err)
		}
		if transactions.transaction != 1 {
			t.Errorf("transaction calls = %d, want 1", transactions.transaction)
		}
	})
}
