package store

import (
	"fmt"
	"strings"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// HolidayRepository is the holiday table as the holiday use cases see it.
type HolidayRepository interface {
	FindByPeriodId(periodID int) ([]usecase.HolidayRow, error)
	FindByPeriodIds(periodIDs []int) ([]usecase.HolidayRow, error)
	Create(values usecase.HolidayValues) (*usecase.HolidayRow, error)
	ReplaceForPeriod(periodID int, holidays []domain.HolidayInput) ([]usecase.HolidayRow, error)
	DeleteOutOfRange(periodID int, startDate, endDate string) error
}

func newHolidayRepository(database Database) HolidayRepository {
	return &holidayRepository{database: database}
}

type holidayRepository struct {
	database Database
}

func (r *holidayRepository) FindByPeriodId(periodID int) ([]usecase.HolidayRow, error) {
	rows, err := r.database.All(
		"SELECT "+holidayColumns+" FROM holiday WHERE on_call_period_id = ? ORDER BY date",
		periodID,
	)
	if err != nil {
		return nil, err
	}

	return holidaysFromRows(rows)
}

func (r *holidayRepository) FindByPeriodIds(periodIDs []int) ([]usecase.HolidayRow, error) {
	if len(periodIDs) == 0 {
		return []usecase.HolidayRow{}, nil
	}

	placeholders := make([]string, len(periodIDs))
	parameters := make([]SqlParameter, len(periodIDs))
	for index, periodID := range periodIDs {
		placeholders[index] = "?"
		parameters[index] = periodID
	}

	rows, err := r.database.All(
		"SELECT "+holidayColumns+" FROM holiday WHERE on_call_period_id IN ("+
			strings.Join(placeholders, ", ")+") ORDER BY date, id",
		parameters...,
	)
	if err != nil {
		return nil, err
	}

	return holidaysFromRows(rows)
}

func (r *holidayRepository) Create(values usecase.HolidayValues) (*usecase.HolidayRow, error) {
	result, err := r.database.Run(
		"INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)",
		values.OnCallPeriodID, values.Name, values.Date,
	)
	if err != nil {
		return nil, err
	}

	row, ok, err := r.database.Get(
		"SELECT "+holidayColumns+" FROM holiday WHERE id = ?",
		result.LastInsertRowid,
	)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf(
			"holiday %d is missing right after it was inserted",
			result.LastInsertRowid,
		)
	}

	created, err := holidayFromRow(row)
	if err != nil {
		return nil, err
	}

	return &created, nil
}

func (r *holidayRepository) ReplaceForPeriod(
	periodID int,
	holidays []domain.HolidayInput,
) ([]usecase.HolidayRow, error) {
	err := r.database.Transaction(func() error {
		if _, err := r.database.Run("DELETE FROM holiday WHERE on_call_period_id = ?", periodID); err != nil {
			return err
		}
		for _, holiday := range holidays {
			if _, err := r.database.Run(
				"INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)",
				periodID, holiday.Name, holiday.Date,
			); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return nil, err
	}

	return r.FindByPeriodId(periodID)
}

func (r *holidayRepository) DeleteOutOfRange(periodID int, startDate, endDate string) error {
	_, err := r.database.Run(
		`DELETE FROM holiday
		  WHERE on_call_period_id = ? AND (date < ? OR date > ?)`,
		periodID, startDate, endDate,
	)

	return err
}

func holidaysFromRows(rows []Row) ([]usecase.HolidayRow, error) {
	holidays := make([]usecase.HolidayRow, 0, len(rows))
	for _, row := range rows {
		holiday, err := holidayFromRow(row)
		if err != nil {
			return nil, err
		}
		holidays = append(holidays, holiday)
	}

	return holidays, nil
}
