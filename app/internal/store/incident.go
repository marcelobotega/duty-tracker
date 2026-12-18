package store

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// IncidentRepository is the incident table as the incident use cases see it.
type IncidentRepository interface {
	FindByPeriodId(periodID int) ([]usecase.IncidentRow, error)
	FindById(id int) (*usecase.IncidentRow, error)
	FindPage(page usecase.IncidentPage) ([]usecase.IncidentRow, error)
	Count(onCallPeriodID *int) (int, error)
	Create(values usecase.IncidentColumns) (*usecase.IncidentRow, error)
	Update(id int, edits usecase.IncidentEdits) (bool, error)
	ExistsOverlapping(onCallPeriodID int, start, end string, excludeID *int) (bool, error)
	DeleteById(id int) (bool, error)
}

// incidentSortColumns maps the API's field names to the table's columns.
var incidentSortColumns = map[string]SortableColumn{
	"id":             {Expression: "id"},
	"onCallPeriodId": {Expression: "on_call_period_id"},
	"name":           {Expression: "name"},
	"startDateTime":  {Expression: "start_date_time"},
	"endDateTime":    {Expression: "end_date_time"},
	"createdAt":      {Expression: "created_at"},
}

func newIncidentRepository(database Database) IncidentRepository {
	return &incidentRepository{database: database}
}

type incidentRepository struct {
	database Database
}

func (r *incidentRepository) FindByPeriodId(periodID int) ([]usecase.IncidentRow, error) {
	rows, err := r.database.All(
		"SELECT "+incidentColumns+" FROM incident WHERE on_call_period_id = ? ORDER BY start_date_time, id",
		periodID,
	)
	if err != nil {
		return nil, err
	}

	return incidentsFromRows(rows)
}

func (r *incidentRepository) FindById(id int) (*usecase.IncidentRow, error) {
	row, ok, err := r.database.Get(
		"SELECT "+incidentColumns+" FROM incident WHERE id = ?", id,
	)
	if err != nil || !ok {
		return nil, err
	}

	incident, err := incidentFromRow(row)
	if err != nil {
		return nil, err
	}

	return &incident, nil
}

func (r *incidentRepository) FindPage(page usecase.IncidentPage) ([]usecase.IncidentRow, error) {
	converted := make([]Sort, len(page.Sorts))
	for index, sort := range page.Sorts {
		converted[index] = Sort{Field: sort.Field, Direction: string(sort.Direction)}
	}
	order, err := OrderBy(converted, incidentSortColumns, "incident")
	if err != nil {
		return nil, err
	}

	rows, err := r.database.All(
		`SELECT `+incidentColumns+` FROM incident
		  WHERE (? IS NULL OR on_call_period_id = ?)
		  ORDER BY `+order+` LIMIT ? OFFSET ?`,
		nullableIntParameter(page.OnCallPeriodID),
		nullableIntParameter(page.OnCallPeriodID),
		page.Limit,
		page.Offset,
	)
	if err != nil {
		return nil, err
	}

	return incidentsFromRows(rows)
}

func (r *incidentRepository) Count(onCallPeriodID *int) (int, error) {
	row, ok, err := r.database.Get(
		`SELECT COUNT(*) AS total FROM incident
		  WHERE (? IS NULL OR on_call_period_id = ?)`,
		nullableIntParameter(onCallPeriodID),
		nullableIntParameter(onCallPeriodID),
	)
	if err != nil || !ok {
		return 0, err
	}

	return row.intValue("total")
}

func (r *incidentRepository) Create(values usecase.IncidentColumns) (*usecase.IncidentRow, error) {
	result, err := r.database.Run(
		`INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
		values.OnCallPeriodID,
		values.Name,
		values.StartDateTime,
		values.EndDateTime,
		values.CreatedAt,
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
			"incident %d is missing right after it was inserted",
			result.LastInsertRowid,
		)
	}

	return created, nil
}

func (r *incidentRepository) Update(id int, edits usecase.IncidentEdits) (bool, error) {
	result, err := r.database.Run(
		"UPDATE incident SET name = ?, start_date_time = ?, end_date_time = ? WHERE id = ?",
		edits.Name,
		edits.StartDateTime,
		edits.EndDateTime,
		id,
	)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *incidentRepository) ExistsOverlapping(
	onCallPeriodID int,
	start, end string,
	excludeID *int,
) (bool, error) {
	row, ok, err := r.database.Get(
		`SELECT EXISTS (
		   SELECT 1 FROM incident
		   WHERE on_call_period_id = ?
		     AND start_date_time < ?
		     AND end_date_time > ?
		     AND (? IS NULL OR id <> ?)
		 ) AS overlapping`,
		onCallPeriodID,
		end,
		start,
		nullableIntParameter(excludeID),
		nullableIntParameter(excludeID),
	)
	if err != nil || !ok {
		return false, err
	}

	overlapping, err := row.intValue("overlapping")
	if err != nil {
		return false, err
	}

	return overlapping == 1, nil
}

func (r *incidentRepository) DeleteById(id int) (bool, error) {
	result, err := r.database.Run("DELETE FROM incident WHERE id = ?", id)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func incidentsFromRows(rows []Row) ([]usecase.IncidentRow, error) {
	incidents := make([]usecase.IncidentRow, 0, len(rows))
	for _, row := range rows {
		incident, err := incidentFromRow(row)
		if err != nil {
			return nil, err
		}
		incidents = append(incidents, incident)
	}

	return incidents, nil
}

func nullableIntParameter(value *int) any {
	if value == nil {
		return nil
	}

	return *value
}
