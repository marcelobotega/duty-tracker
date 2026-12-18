package usecase

import (
	"errors"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func strPtr(value string) *string { return &value }

func rateRowPtr(id int, category string, dayType *string, timeFrom, timeTo *string, percentage string) RateRow {
	return RateRow{
		ID:              id,
		RateCategory:    category,
		OvertimeDayType: dayType,
		Label:           "Weekday 00:00-01:00",
		TimeFrom:        timeFrom,
		TimeTo:          timeTo,
		Percentage:      percentage,
	}
}

func newRateInput() domain.RateInput {
	return domain.RateInput{
		OvertimeDayType: strPtr("WEEKDAY"),
		Label:           "Weekday 22:30-22:45",
		TimeFrom:        strPtr("22:30"),
		TimeTo:          strPtr("22:45"),
		Percentage:      "62.5000",
	}
}

type fakeRateCreateRepo struct {
	findRows []RateRow
	createFn func(RateColumns) (*RateRow, error)
}

func (r *fakeRateCreateRepo) FindByCategoryAndOvertimeDayType(category, overtimeDayType string) ([]RateRow, error) {
	return r.findRows, nil
}

func (r *fakeRateCreateRepo) Create(values RateColumns) (*RateRow, error) {
	return r.createFn(values)
}

func TestCompensationRateUseCases(t *testing.T) {
	t.Run("create turns the unique index's refusal into the duplicate code, never a database error", func(t *testing.T) {
		create := CreateCompensationRate(&fakeRateCreateRepo{
			findRows: []RateRow{},
			createFn: func(RateColumns) (*RateRow, error) {
				return nil, errors.New("UNIQUE constraint failed: index 'uq_compensation_rate'")
			},
		})

		_, err := create(newRateInput())
		var appErr *domain.AppError
		if !errors.As(err, &appErr) {
			t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
		}
		if appErr.Code != "DUPLICATE_COMPENSATION_RATE" ||
			appErr.Message != "An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=22:30 timeTo=22:45" {
			t.Errorf("refusal = %+v", appErr)
		}
	})

	t.Run("create lets any other failure through, because it is not the index saying so", func(t *testing.T) {
		failure := errors.New("disk I/O error")
		create := CreateCompensationRate(&fakeRateCreateRepo{
			findRows: []RateRow{},
			createFn: func(RateColumns) (*RateRow, error) { return nil, failure },
		})

		_, err := create(newRateInput())
		if !errors.Is(err, failure) {
			t.Fatalf("err = %v, want the original failure", err)
		}
	})

	t.Run("create writes the stored slot spelling and answers the boundary spelling", func(t *testing.T) {
		var written RateColumns
		create := CreateCompensationRate(&fakeRateCreateRepo{
			findRows: []RateRow{},
			createFn: func(values RateColumns) (*RateRow, error) {
				written = values
				row := rateRowPtr(76, values.RateCategory, values.OvertimeDayType,
					values.TimeFrom, values.TimeTo, values.Percentage)
				row.Label = values.Label
				return &row, nil
			},
		})

		got, err := create(newRateInput())
		if err != nil {
			t.Fatal(err)
		}
		if written.TimeFrom == nil || *written.TimeFrom != "22:30:00" ||
			written.TimeTo == nil || *written.TimeTo != "22:45:00" ||
			written.Percentage != "62.5000" || written.RateCategory != "OVERTIME_ALLOWANCE" {
			t.Errorf("written = %+v", written)
		}
		if got.ID != 76 || got.TimeFrom == nil || *got.TimeFrom != "22:30" ||
			got.TimeTo == nil || *got.TimeTo != "22:45" || got.Percentage != "62.5000" {
			t.Errorf("response = %+v", got)
		}
	})

	t.Run("update refuses a negative percentage before looking the row up, in the validator's order", func(t *testing.T) {
		lookedUp := false
		update := UpdateCompensationRate(&fakeRateUpdateRepo{
			findFn: func(id int) (*RateRow, error) { lookedUp = true; return nil, nil },
		})

		_, err := update(RateEdit{ID: 9999, Label: "Nobody", Percentage: "-1.0000"})
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "INVALID_COMPENSATION_RATE" {
			t.Fatalf("err = %v, want INVALID_COMPENSATION_RATE", err)
		}
		if lookedUp {
			t.Fatal("update looked the row up before validating the percentage")
		}
	})

	t.Run("update refuses a missing row with the id in the message", func(t *testing.T) {
		update := UpdateCompensationRate(&fakeRateUpdateRepo{
			findFn: func(id int) (*RateRow, error) { return nil, nil },
		})

		_, err := update(RateEdit{ID: 9999, Label: "Nobody", Percentage: "50.0000"})
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "COMPENSATION_RATE_MISSING" ||
			appErr.Message != "Rate not found: 9999" {
			t.Fatalf("err = %v, want Rate not found: 9999", err)
		}
	})

	t.Run("update rewrites only label and percentage and answers the stored row", func(t *testing.T) {
		row := rateRowPtr(4, "OVERTIME_ALLOWANCE", strPtr("WEEKDAY"),
			strPtr("00:00:00"), strPtr("01:00:00"), "62.5000")
		repo := &fakeRateUpdateRepo{
			findFn: func(id int) (*RateRow, error) {
				copy := row
				return &copy, nil
			},
			updateFn: func(id int, label, percentage string) (bool, error) {
				if id != 4 || label != "Edited" || percentage != "62.5000" {
					t.Errorf("update args = %d %q %q", id, label, percentage)
				}
				row.Label = label
				row.Percentage = percentage
				return true, nil
			},
		}
		update := UpdateCompensationRate(repo)

		got, err := update(RateEdit{ID: 4, Label: "Edited", Percentage: "62.5"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Label != "Edited" || got.Percentage != "62.5000" || *got.TimeFrom != "00:00" {
			t.Errorf("response = %+v", got)
		}
	})

	t.Run("delete refuses the three base rates, even though they exist", func(t *testing.T) {
		deleted := []int{}
		base := rateRowPtr(1, "ONCALL_WEEKDAY_SATURDAY", nil, nil, nil, "0.0000")
		remove := DeleteCompensationRate(&fakeRateDeleteRepo{
			findFn: func(id int) (*RateRow, error) {
				if id == base.ID {
					return &base, nil
				}
				return nil, nil
			},
			deleteFn: func(id int) (bool, error) {
				deleted = append(deleted, id)
				return true, nil
			},
		})

		err := remove(1)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "PROTECTED_COMPENSATION_RATE" ||
			!strings.Contains(appErr.Message, "Compensation rate 1 is protected") {
			t.Fatalf("err = %v, want PROTECTED_COMPENSATION_RATE", err)
		}
		if len(deleted) != 0 {
			t.Fatalf("deleted = %v, want none", deleted)
		}
	})

	t.Run("delete deletes an allowance row", func(t *testing.T) {
		deleted := []int{}
		allowance := rateRowPtr(4, "OVERTIME_ALLOWANCE", strPtr("WEEKDAY"),
			strPtr("00:00:00"), strPtr("01:00:00"), "50.0000")
		remove := DeleteCompensationRate(&fakeRateDeleteRepo{
			findFn: func(id int) (*RateRow, error) {
				if id == allowance.ID {
					return &allowance, nil
				}
				return nil, nil
			},
			deleteFn: func(id int) (bool, error) {
				deleted = append(deleted, id)
				return true, nil
			},
		})

		if err := remove(4); err != nil {
			t.Fatal(err)
		}
		if len(deleted) != 1 || deleted[0] != 4 {
			t.Fatalf("deleted = %v, want [4]", deleted)
		}
	})

	t.Run("delete refuses a row that is not there, the way the profile delete does", func(t *testing.T) {
		remove := DeleteCompensationRate(&fakeRateDeleteRepo{
			findFn:   func(id int) (*RateRow, error) { return nil, nil },
			deleteFn: func(id int) (bool, error) { return false, nil },
		})

		err := remove(9999)
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "COMPENSATION_RATE_MISSING" ||
			appErr.Message != "Rate not found: 9999" {
			t.Fatalf("err = %v, want Rate not found: 9999", err)
		}
	})
}

type fakeRateUpdateRepo struct {
	findFn   func(int) (*RateRow, error)
	updateFn func(int, string, string) (bool, error)
}

func (r *fakeRateUpdateRepo) FindById(id int) (*RateRow, error) { return r.findFn(id) }
func (r *fakeRateUpdateRepo) Update(id int, label, percentage string) (bool, error) {
	if r.updateFn == nil {
		return false, nil
	}
	return r.updateFn(id, label, percentage)
}

type fakeRateDeleteRepo struct {
	findFn   func(int) (*RateRow, error)
	deleteFn func(int) (bool, error)
}

func (r *fakeRateDeleteRepo) FindById(id int) (*RateRow, error) { return r.findFn(id) }
func (r *fakeRateDeleteRepo) DeleteById(id int) (bool, error) {
	if r.deleteFn == nil {
		return false, nil
	}
	return r.deleteFn(id)
}
