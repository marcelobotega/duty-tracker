package store

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// CompensationRateRepository is the compensation_rate table as the rate use cases see it.
type CompensationRateRepository interface {
	FindAll() ([]usecase.RateRow, error)
	FindById(id int) (*usecase.RateRow, error)
	FindByCategory(category string) ([]usecase.RateRow, error)
	FindByCategoryAndOvertimeDayType(category, overtimeDayType string) ([]usecase.RateRow, error)
	FindPage(limit, offset int, sorts []usecase.SortOrder) ([]usecase.RateRow, error)
	Count() (int, error)
	Create(values usecase.RateColumns) (*usecase.RateRow, error)
	Update(id int, label, percentage string) (bool, error)
	DeleteById(id int) (bool, error)
}

// rateSortColumns maps the API's field names to the table's columns. percentage is cast because
// TEXT would order '75.0000' above '100.0000'; nullable columns restate where NULLs belong.
var rateSortColumns = map[string]SortableColumn{
	"id":              {Expression: "id"},
	"rateCategory":    {Expression: "rate_category"},
	"overtimeDayType": {Expression: "overtime_day_type", Nullable: true},
	"label":           {Expression: "label"},
	"timeFrom":        {Expression: "time_from", Nullable: true},
	"timeTo":          {Expression: "time_to", Nullable: true},
	"percentage":      {Expression: "CAST(percentage AS REAL)"},
}

func newCompensationRateRepository(database Database) CompensationRateRepository {
	return &compensationRateRepository{database: database}
}

type compensationRateRepository struct {
	database Database
}

func (r *compensationRateRepository) FindAll() ([]usecase.RateRow, error) {
	rows, err := r.database.All("SELECT " + rateColumns + " FROM compensation_rate ORDER BY id")
	if err != nil {
		return nil, err
	}

	return ratesFromRows(rows)
}

func (r *compensationRateRepository) FindById(id int) (*usecase.RateRow, error) {
	row, ok, err := r.database.Get(
		"SELECT "+rateColumns+" FROM compensation_rate WHERE id = ?", id,
	)
	if err != nil || !ok {
		return nil, err
	}

	rate, err := rateFromRow(row)
	if err != nil {
		return nil, err
	}

	return &rate, nil
}

func (r *compensationRateRepository) FindByCategory(category string) ([]usecase.RateRow, error) {
	rows, err := r.database.All(
		"SELECT "+rateColumns+" FROM compensation_rate WHERE rate_category = ? ORDER BY id",
		category,
	)
	if err != nil {
		return nil, err
	}

	return ratesFromRows(rows)
}

func (r *compensationRateRepository) FindByCategoryAndOvertimeDayType(
	category, overtimeDayType string,
) ([]usecase.RateRow, error) {
	rows, err := r.database.All(
		`SELECT `+rateColumns+` FROM compensation_rate
		  WHERE rate_category = ? AND overtime_day_type = ?
		  ORDER BY id`,
		category, overtimeDayType,
	)
	if err != nil {
		return nil, err
	}

	return ratesFromRows(rows)
}

func (r *compensationRateRepository) FindPage(
	limit, offset int,
	sorts []usecase.SortOrder,
) ([]usecase.RateRow, error) {
	converted := make([]Sort, len(sorts))
	for index, sort := range sorts {
		converted[index] = Sort{Field: sort.Field, Direction: string(sort.Direction)}
	}
	order, err := OrderBy(converted, rateSortColumns, "compensation_rate")
	if err != nil {
		return nil, err
	}

	rows, err := r.database.All(
		`SELECT `+rateColumns+` FROM compensation_rate
		  ORDER BY `+order+` LIMIT ? OFFSET ?`,
		limit, offset,
	)
	if err != nil {
		return nil, err
	}

	return ratesFromRows(rows)
}

func (r *compensationRateRepository) Count() (int, error) {
	row, ok, err := r.database.Get("SELECT COUNT(*) AS total FROM compensation_rate")
	if err != nil || !ok {
		return 0, err
	}

	return row.intValue("total")
}

func (r *compensationRateRepository) Create(values usecase.RateColumns) (*usecase.RateRow, error) {
	result, err := r.database.Run(
		`INSERT INTO compensation_rate
		   (rate_category, overtime_day_type, label, time_from, time_to, percentage)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		values.RateCategory,
		nullableParameter(values.OvertimeDayType),
		values.Label,
		nullableParameter(values.TimeFrom),
		nullableParameter(values.TimeTo),
		values.Percentage,
	)
	if err != nil {
		return nil, err
	}

	created, err := r.FindById(result.LastInsertRowid)
	if err != nil {
		return nil, err
	}
	if created == nil {
		return nil, fmt.Errorf(
			"compensation rate %d is missing right after it was inserted",
			result.LastInsertRowid,
		)
	}

	return created, nil
}

func (r *compensationRateRepository) Update(id int, label, percentage string) (bool, error) {
	result, err := r.database.Run(
		"UPDATE compensation_rate SET label = ?, percentage = ? WHERE id = ?",
		label, percentage, id,
	)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *compensationRateRepository) DeleteById(id int) (bool, error) {
	result, err := r.database.Run("DELETE FROM compensation_rate WHERE id = ?", id)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func ratesFromRows(rows []Row) ([]usecase.RateRow, error) {
	rates := make([]usecase.RateRow, 0, len(rows))
	for _, row := range rows {
		rate, err := rateFromRow(row)
		if err != nil {
			return nil, err
		}
		rates = append(rates, rate)
	}

	return rates, nil
}
