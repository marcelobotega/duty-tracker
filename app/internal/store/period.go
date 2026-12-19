package store

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// OnCallPeriodRepository is the on_call_period table as the period use cases see it.
type OnCallPeriodRepository interface {
	FindAll() ([]usecase.PeriodRow, error)
	FindById(id int) (*usecase.PeriodRow, error)
	FindByFeedKey(feedKey string) (*usecase.PeriodRow, error)
	FindPage(limit, offset int, sorts []usecase.SortOrder) ([]usecase.PeriodRow, error)
	Count() (int, error)
	Create(values usecase.PeriodColumns) (*usecase.PeriodRow, error)
	Update(id int, edits usecase.PeriodEdits) (bool, error)
	FollowFeedRange(id int, start, end string) (bool, error)
	ExistsOverlapping(start, end string, excludeID *int) (bool, error)
	DeleteById(id int) (bool, error)
	DeleteWithDismissal(id int, feedKey, dismissedAt string) (bool, error)
	CreateImported(values usecase.PeriodColumns) (created *usecase.PeriodRow, inserted bool, err error)
}

// periodSortColumns maps the API's field names to the table's columns.
var periodSortColumns = map[string]SortableColumn{
	"id":            {Expression: "id"},
	"startDateTime": {Expression: "start_date_time"},
	"endDateTime":   {Expression: "end_date_time"},
	"createdAt":     {Expression: "created_at"},
}

func newOnCallPeriodRepository(database Database) OnCallPeriodRepository {
	return &onCallPeriodRepository{database: database}
}

type onCallPeriodRepository struct {
	database Database
}

// periodSelect is the one column list every period read starts from.
const periodSelect = "SELECT " + periodColumns + " FROM on_call_period"

const periodInsertColumns = "(start_date_time, end_date_time, created_at, feed_key, last_fed_start_date_time, last_fed_end_date_time)"

const periodMissingAfterInsert = "on-call period %d is missing right after it was inserted"

func (r *onCallPeriodRepository) FindAll() ([]usecase.PeriodRow, error) {
	rows, err := r.database.All(
		periodSelect + " ORDER BY start_date_time, id",
	)
	if err != nil {
		return nil, err
	}

	return periodsFromRows(rows)
}

func (r *onCallPeriodRepository) FindById(id int) (*usecase.PeriodRow, error) {
	row, ok, err := r.database.Get(
		periodSelect+" WHERE id = ?", id,
	)
	if err != nil || !ok {
		return nil, err
	}

	period, err := periodFromRow(row)
	if err != nil {
		return nil, err
	}

	return &period, nil
}

func (r *onCallPeriodRepository) FindByFeedKey(feedKey string) (*usecase.PeriodRow, error) {
	if feedKey == "" {
		return nil, nil
	}

	row, ok, err := r.database.Get(
		periodSelect+" WHERE feed_key = ? ORDER BY id LIMIT 1", feedKey,
	)
	if err != nil || !ok {
		return nil, err
	}

	period, err := periodFromRow(row)
	if err != nil {
		return nil, err
	}

	return &period, nil
}

func (r *onCallPeriodRepository) FindPage(
	limit, offset int,
	sorts []usecase.SortOrder,
) ([]usecase.PeriodRow, error) {
	converted := make([]Sort, len(sorts))
	for index, sort := range sorts {
		converted[index] = Sort{Field: sort.Field, Direction: string(sort.Direction)}
	}
	order, err := OrderBy(converted, periodSortColumns, "on_call_period")
	if err != nil {
		return nil, err
	}

	rows, err := r.database.All(
		periodSelect+`
		  ORDER BY `+order+` LIMIT ? OFFSET ?`,
		limit, offset,
	)
	if err != nil {
		return nil, err
	}

	return periodsFromRows(rows)
}

func (r *onCallPeriodRepository) Count() (int, error) {
	row, ok, err := r.database.Get("SELECT COUNT(*) AS total FROM on_call_period")
	if err != nil || !ok {
		return 0, err
	}

	return row.intValue("total")
}

func (r *onCallPeriodRepository) Create(values usecase.PeriodColumns) (*usecase.PeriodRow, error) {
	result, err := r.database.Run(
		`INSERT INTO on_call_period `+periodInsertColumns+`
		 VALUES (?, ?, ?, ?, ?, ?)`,
		values.StartDateTime,
		values.EndDateTime,
		values.CreatedAt,
		values.FeedKey,
		values.LastFedStartDateTime,
		values.LastFedEndDateTime,
	)
	if err != nil {
		return nil, err
	}

	created, err := r.FindById(result.LastInsertRowid)
	if err != nil {
		return nil, err
	}
	if created == nil {
		return nil, fmt.Errorf(periodMissingAfterInsert, result.LastInsertRowid)
	}

	return created, nil
}

func (r *onCallPeriodRepository) CreateImported(
	values usecase.PeriodColumns,
) (created *usecase.PeriodRow, inserted bool, err error) {
	err = r.database.Transaction(func() error {
		result, err := r.database.Run(
			`INSERT INTO on_call_period `+periodInsertColumns+`
			 SELECT ?, ?, ?, ?, ?, ?
			 WHERE NOT EXISTS (SELECT 1 FROM dismissed_occurrence WHERE feed_key = ?)`,
			values.StartDateTime,
			values.EndDateTime,
			values.CreatedAt,
			values.FeedKey,
			values.LastFedStartDateTime,
			values.LastFedEndDateTime,
			values.FeedKey,
		)
		if err != nil {
			return err
		}
		if result.Changes == 0 {
			return nil
		}

		created, err = r.FindById(result.LastInsertRowid)
		if err != nil {
			return err
		}
		if created == nil {
			return fmt.Errorf(periodMissingAfterInsert, result.LastInsertRowid)
		}
		inserted = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}

	return created, inserted, nil
}

func (r *onCallPeriodRepository) Update(id int, edits usecase.PeriodEdits) (bool, error) {
	result, err := r.database.Run(
		"UPDATE on_call_period SET start_date_time = ?, end_date_time = ? WHERE id = ?",
		edits.StartDateTime,
		edits.EndDateTime,
		id,
	)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *onCallPeriodRepository) FollowFeedRange(id int, start, end string) (bool, error) {
	result, err := r.database.Run(
		`UPDATE on_call_period
		 SET start_date_time = ?, end_date_time = ?, last_fed_start_date_time = ?, last_fed_end_date_time = ?
		 WHERE id = ?`,
		start, end, start, end, id,
	)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *onCallPeriodRepository) ExistsOverlapping(start, end string, excludeID *int) (bool, error) {
	var exclude any
	if excludeID != nil {
		exclude = *excludeID
	}

	row, ok, err := r.database.Get(
		`SELECT EXISTS (
		   SELECT 1 FROM on_call_period
		   WHERE start_date_time < ? AND end_date_time > ? AND (? IS NULL OR id <> ?)
		 ) AS overlapping`,
		end,
		start,
		exclude,
		exclude,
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

func (r *onCallPeriodRepository) DeleteById(id int) (bool, error) {
	result, err := r.database.Run("DELETE FROM on_call_period WHERE id = ?", id)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *onCallPeriodRepository) DeleteWithDismissal(id int, feedKey, dismissedAt string) (bool, error) {
	var deleted bool
	err := r.database.Transaction(func() error {
		result, err := r.database.Run("DELETE FROM on_call_period WHERE id = ?", id)
		if err != nil {
			return err
		}
		deleted = result.Changes > 0
		if !deleted || feedKey == "" {
			return nil
		}

		_, err = r.database.Run(
			`INSERT INTO dismissed_occurrence (feed_key, dismissed_at) VALUES (?, ?)
			 ON CONFLICT (feed_key) DO UPDATE SET dismissed_at = excluded.dismissed_at`,
			feedKey,
			dismissedAt,
		)
		return err
	})
	if err != nil {
		return false, err
	}

	return deleted, nil
}

func periodsFromRows(rows []Row) ([]usecase.PeriodRow, error) {
	periods := make([]usecase.PeriodRow, 0, len(rows))
	for _, row := range rows {
		period, err := periodFromRow(row)
		if err != nil {
			return nil, err
		}
		periods = append(periods, period)
	}

	return periods, nil
}
