package store

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// EngineerProfileRepository is the engineer_profile table as the profile use cases see it.
type EngineerProfileRepository interface {
	// Find returns the one engineer profile, or nil when no profile exists.
	Find() (*usecase.ProfileRow, error)

	// Create inserts the profile and returns it as stored, including the assigned id.
	Create(values usecase.ProfileColumns, createdAt string) (*usecase.ProfileRow, error)

	// Update rewrites the row's editable columns; false means there was no row with that id.
	Update(id int, values usecase.ProfileColumns) (bool, error)

	// DeleteById deletes the profile; false means there was no row with that id.
	DeleteById(id int) (bool, error)
}

func newEngineerProfileRepository(database Database) EngineerProfileRepository {
	return &engineerProfileRepository{database: database}
}

type engineerProfileRepository struct {
	database Database
}

func (r *engineerProfileRepository) Find() (*usecase.ProfileRow, error) {
	row, ok, err := r.database.Get(
		"SELECT " + profileColumns + " FROM engineer_profile ORDER BY id LIMIT 1",
	)
	if err != nil || !ok {
		return nil, err
	}

	profile, err := profileFromRow(row)
	if err != nil {
		return nil, err
	}

	return &profile, nil
}

func (r *engineerProfileRepository) Create(
	values usecase.ProfileColumns,
	createdAt string,
) (*usecase.ProfileRow, error) {
	result, err := r.database.Run(
		`INSERT INTO engineer_profile
		   (working_days, work_start_time, work_end_time, hourly_rate,
		    standby_weekday_saturday_pct, standby_sunday_holiday_pct, calendar_feed_url, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		values.WorkingDays,
		values.WorkStartTime,
		values.WorkEndTime,
		values.HourlyRate,
		values.StandbyWeekdaySaturdayPct,
		values.StandbySundayHolidayPct,
		nullableParameter(values.CalendarFeedURL),
		createdAt,
	)
	if err != nil {
		return nil, err
	}

	row, ok, err := r.database.Get(
		"SELECT "+profileColumns+" FROM engineer_profile WHERE id = ?",
		result.LastInsertRowid,
	)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf(
			"engineer profile %d is missing right after it was inserted",
			result.LastInsertRowid,
		)
	}

	created, err := profileFromRow(row)
	if err != nil {
		return nil, err
	}

	return &created, nil
}

func (r *engineerProfileRepository) Update(id int, values usecase.ProfileColumns) (bool, error) {
	result, err := r.database.Run(
		`UPDATE engineer_profile
		    SET working_days = ?,
		        work_start_time = ?,
		        work_end_time = ?,
		        hourly_rate = ?,
		        standby_weekday_saturday_pct = ?,
		        standby_sunday_holiday_pct = ?,
		        calendar_feed_url = ?
		  WHERE id = ?`,
		values.WorkingDays,
		values.WorkStartTime,
		values.WorkEndTime,
		values.HourlyRate,
		values.StandbyWeekdaySaturdayPct,
		values.StandbySundayHolidayPct,
		nullableParameter(values.CalendarFeedURL),
		id,
	)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}

func (r *engineerProfileRepository) DeleteById(id int) (bool, error) {
	result, err := r.database.Run("DELETE FROM engineer_profile WHERE id = ?", id)
	if err != nil {
		return false, err
	}

	return result.Changes > 0, nil
}
