package store

import (
	"fmt"
	"reflect"
)

// StoreState is the five tables as one value, each table in id order.
//
// This is the store's whole-state seam: HoldsOnlySeed compares it with what a fresh migration
// produces, so a reset and the first-run check share one definition of what the seed is.
type StoreState struct {
	Profile           *EngineerProfileRecord
	CompensationRates []CompensationRateRecord
	OnCallPeriods     []OnCallPeriodRecord
	Holidays          []HolidayRecord
	Incidents         []IncidentRecord
}

// StateRepository is the whole-state seam of the store.
type StateRepository interface {
	// HoldsOnlySeed reports whether the store still holds exactly what the migrations seeded — the
	// reference profile and the 75-row rate table, with no on-call history. The seed is not user
	// data; anything the user wrote (a period, an edited rate, a different profile) is. Comparing
	// with a database built from the same migrations keeps that definition honest without a second
	// copy of the seed in code.
	HoldsOnlySeed() (bool, error)

	// ResetToSeed puts the store back to what the migrations left — the seed's five tables and no
	// recorded settings — in one transaction. This is the first-run state (#504), so the setup
	// record goes with it and the wizard is due again; it is the reset a store with history needs
	// to be walked through setup once more, and there is no undo.
	ResetToSeed() error
}

const (
	profileColumns = `id,
    working_days                 AS workingDays,
    work_start_time              AS workStartTime,
    work_end_time                AS workEndTime,
    hourly_rate                  AS hourlyRate,
    standby_weekday_saturday_pct AS standbyWeekdaySaturdayPct,
    standby_sunday_holiday_pct   AS standbySundayHolidayPct,
    calendar_feed_url            AS calendarFeedUrl,
    created_at                   AS createdAt`
	rateColumns = `id,
    rate_category     AS rateCategory,
    overtime_day_type AS overtimeDayType,
    label,
    time_from         AS timeFrom,
    time_to           AS timeTo,
    percentage`
	periodColumns = `id,
    start_date_time AS startDateTime,
    end_date_time   AS endDateTime,
    created_at      AS createdAt,
    feed_key        AS feedKey,
    last_fed_start_date_time AS lastFedStartDateTime,
    last_fed_end_date_time   AS lastFedEndDateTime`
	holidayColumns = `id,
    on_call_period_id AS onCallPeriodId,
    date,
    name`
	incidentColumns = `id,
    on_call_period_id AS onCallPeriodId,
    name,
    start_date_time   AS startDateTime,
    end_date_time     AS endDateTime,
    created_at        AS createdAt`
)

// idOrder is read in the same order on both sides of the HoldsOnlySeed comparison, so equality can
// be by value without depending on map ordering.
const idOrder = "ORDER BY id"

func newStateRepository(database Database) StateRepository {
	return &stateRepository{database: database}
}

type stateRepository struct {
	database Database
}

func (r *stateRepository) HoldsOnlySeed() (bool, error) {
	current, err := readState(r.database)
	if err != nil {
		return false, err
	}
	seed, err := seededState()
	if err != nil {
		return false, err
	}

	return sameState(current, seed), nil
}

func (r *stateRepository) ResetToSeed() error {
	// Read (and migrate) the reference store before the transaction opens: this connection is not
	// allowed to nest one.
	seed, err := seededState()
	if err != nil {
		return err
	}

	return r.database.Transaction(func() error {
		if err := emptyEveryTable(r.database); err != nil {
			return err
		}

		return writeState(r.database, seed)
	})
}

// emptyEveryTable deletes every table the schema holds, and not just the five this file knows: a
// reset reaches the recorded settings too, and a table a later migration adds must not survive one
// because nobody remembered to list it here. Read from sqlite_master, so the list is the database's.
func emptyEveryTable(database Database) error {
	rows, err := database.All(
		`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
	)
	if err != nil {
		return err
	}

	for _, row := range rows {
		table, err := row.stringValue("name")
		if err != nil {
			return err
		}
		if err := database.Exec("DELETE FROM " + table); err != nil {
			return err
		}
	}

	return nil
}

// writeState empties the five tables and rewrites them with state. Runs inside the caller's
// transaction.
func writeState(database Database, state StoreState) error {
	if err := deleteStateRows(database); err != nil {
		return err
	}
	if err := insertProfile(database, state.Profile); err != nil {
		return err
	}
	if err := insertRates(database, state.CompensationRates); err != nil {
		return err
	}
	if err := insertPeriods(database, state.OnCallPeriods); err != nil {
		return err
	}
	if err := insertHolidays(database, state.Holidays); err != nil {
		return err
	}
	return insertIncidents(database, state.Incidents)
}

func deleteStateRows(database Database) error {
	for _, statement := range []string{
		"DELETE FROM incident",
		"DELETE FROM holiday",
		"DELETE FROM on_call_period",
		"DELETE FROM compensation_rate",
		"DELETE FROM engineer_profile",
	} {
		if err := database.Exec(statement); err != nil {
			return err
		}
	}

	return nil
}

func insertProfile(database Database, profile *EngineerProfileRecord) error {
	if profile == nil {
		return nil
	}

	_, err := database.Run(
		`INSERT INTO engineer_profile
		   (id, working_days, work_start_time, work_end_time, hourly_rate,
		    standby_weekday_saturday_pct, standby_sunday_holiday_pct, calendar_feed_url, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		profile.ID,
		profile.WorkingDays,
		profile.WorkStartTime,
		profile.WorkEndTime,
		profile.HourlyRate,
		profile.StandbyWeekdaySaturdayPct,
		profile.StandbySundayHolidayPct,
		nullableParameter(profile.CalendarFeedURL),
		profile.CreatedAt,
	)
	return err
}

func insertRates(database Database, rates []CompensationRateRecord) error {
	for _, rate := range rates {
		if _, err := database.Run(
			`INSERT INTO compensation_rate
			   (id, rate_category, overtime_day_type, label, time_from, time_to, percentage)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			rate.ID,
			rate.RateCategory,
			nullableParameter(rate.OvertimeDayType),
			rate.Label,
			nullableParameter(rate.TimeFrom),
			nullableParameter(rate.TimeTo),
			rate.Percentage,
		); err != nil {
			return err
		}
	}

	return nil
}

func insertPeriods(database Database, periods []OnCallPeriodRecord) error {
	for _, period := range periods {
		if _, err := database.Run(
			`INSERT INTO on_call_period (id, start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?, ?)`,
			period.ID,
			period.StartDateTime,
			period.EndDateTime,
			period.CreatedAt,
		); err != nil {
			return err
		}
	}

	return nil
}

func insertHolidays(database Database, holidays []HolidayRecord) error {
	for _, holiday := range holidays {
		if _, err := database.Run(
			`INSERT INTO holiday (id, on_call_period_id, name, date) VALUES (?, ?, ?, ?)`,
			holiday.ID,
			holiday.OnCallPeriodID,
			holiday.Name,
			holiday.Date,
		); err != nil {
			return err
		}
	}

	return nil
}

func insertIncidents(database Database, incidents []IncidentRecord) error {
	for _, incident := range incidents {
		if _, err := database.Run(
			`INSERT INTO incident
			   (id, on_call_period_id, name, start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			incident.ID,
			incident.OnCallPeriodID,
			incident.Name,
			incident.StartDateTime,
			incident.EndDateTime,
			incident.CreatedAt,
		); err != nil {
			return err
		}
	}

	return nil
}

// readState reads the five tables in one transaction, so a read cannot see a row written between
// two of the five reads.
func readState(database Database) (StoreState, error) {
	var state StoreState
	err := database.Transaction(func() error {
		profile, err := readProfile(database)
		if err != nil {
			return err
		}
		state.Profile = profile

		rates, err := readRates(database)
		if err != nil {
			return err
		}
		state.CompensationRates = rates

		periods, err := readPeriods(database)
		if err != nil {
			return err
		}
		state.OnCallPeriods = periods

		holidays, err := readHolidays(database)
		if err != nil {
			return err
		}
		state.Holidays = holidays

		incidents, err := readIncidents(database)
		if err != nil {
			return err
		}
		state.Incidents = incidents

		return nil
	})
	if err != nil {
		return StoreState{}, err
	}

	return state, nil
}

func readProfile(database Database) (*EngineerProfileRecord, error) {
	row, ok, err := database.Get(
		"SELECT " + profileColumns + " FROM engineer_profile " + idOrder + " LIMIT 1",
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

func readRates(database Database) ([]CompensationRateRecord, error) {
	rows, err := database.All("SELECT " + rateColumns + " FROM compensation_rate " + idOrder)
	if err != nil {
		return nil, err
	}

	rates := make([]CompensationRateRecord, 0, len(rows))
	for _, row := range rows {
		rate, err := rateFromRow(row)
		if err != nil {
			return nil, err
		}
		rates = append(rates, rate)
	}
	return rates, nil
}

func readPeriods(database Database) ([]OnCallPeriodRecord, error) {
	rows, err := database.All("SELECT " + periodColumns + " FROM on_call_period " + idOrder)
	if err != nil {
		return nil, err
	}

	periods := make([]OnCallPeriodRecord, 0, len(rows))
	for _, row := range rows {
		period, err := periodFromRow(row)
		if err != nil {
			return nil, err
		}
		periods = append(periods, period)
	}
	return periods, nil
}

func readHolidays(database Database) ([]HolidayRecord, error) {
	rows, err := database.All("SELECT " + holidayColumns + " FROM holiday " + idOrder)
	if err != nil {
		return nil, err
	}

	holidays := make([]HolidayRecord, 0, len(rows))
	for _, row := range rows {
		holiday, err := holidayFromRow(row)
		if err != nil {
			return nil, err
		}
		holidays = append(holidays, holiday)
	}
	return holidays, nil
}

func readIncidents(database Database) ([]IncidentRecord, error) {
	rows, err := database.All("SELECT " + incidentColumns + " FROM incident " + idOrder)
	if err != nil {
		return nil, err
	}

	incidents := make([]IncidentRecord, 0, len(rows))
	for _, row := range rows {
		incident, err := incidentFromRow(row)
		if err != nil {
			return nil, err
		}
		incidents = append(incidents, incident)
	}
	return incidents, nil
}

func profileFromRow(row Row) (EngineerProfileRecord, error) {
	id, err := row.intValue("id")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	workingDays, err := row.stringValue("workingDays")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	workStartTime, err := row.stringValue("workStartTime")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	workEndTime, err := row.stringValue("workEndTime")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	hourlyRate, err := row.stringValue("hourlyRate")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	standbyWeekdaySaturdayPct, err := row.stringValue("standbyWeekdaySaturdayPct")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	standbySundayHolidayPct, err := row.stringValue("standbySundayHolidayPct")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	calendarFeedURL, err := row.stringOrNullValue("calendarFeedUrl")
	if err != nil {
		return EngineerProfileRecord{}, err
	}
	createdAt, err := row.stringValue("createdAt")
	if err != nil {
		return EngineerProfileRecord{}, err
	}

	return EngineerProfileRecord{
		ID:                        id,
		WorkingDays:               workingDays,
		WorkStartTime:             workStartTime,
		WorkEndTime:               workEndTime,
		HourlyRate:                hourlyRate,
		StandbyWeekdaySaturdayPct: standbyWeekdaySaturdayPct,
		StandbySundayHolidayPct:   standbySundayHolidayPct,
		CalendarFeedURL:           calendarFeedURL,
		CreatedAt:                 createdAt,
	}, nil
}

func rateFromRow(row Row) (CompensationRateRecord, error) {
	id, err := row.intValue("id")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	rateCategory, err := row.stringValue("rateCategory")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	overtimeDayType, err := row.stringOrNullValue("overtimeDayType")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	label, err := row.stringValue("label")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	timeFrom, err := row.stringOrNullValue("timeFrom")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	timeTo, err := row.stringOrNullValue("timeTo")
	if err != nil {
		return CompensationRateRecord{}, err
	}
	percentage, err := row.stringValue("percentage")
	if err != nil {
		return CompensationRateRecord{}, err
	}

	return CompensationRateRecord{
		ID:              id,
		RateCategory:    rateCategory,
		OvertimeDayType: overtimeDayType,
		Label:           label,
		TimeFrom:        timeFrom,
		TimeTo:          timeTo,
		Percentage:      percentage,
	}, nil
}

func periodFromRow(row Row) (OnCallPeriodRecord, error) {
	id, err := row.intValue("id")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	startDateTime, err := row.stringValue("startDateTime")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	endDateTime, err := row.stringValue("endDateTime")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	createdAt, err := row.stringValue("createdAt")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	feedKey, err := row.stringValue("feedKey")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	lastFedStartDateTime, err := row.stringValue("lastFedStartDateTime")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}
	lastFedEndDateTime, err := row.stringValue("lastFedEndDateTime")
	if err != nil {
		return OnCallPeriodRecord{}, err
	}

	return OnCallPeriodRecord{
		ID:                   id,
		StartDateTime:        startDateTime,
		EndDateTime:          endDateTime,
		CreatedAt:            createdAt,
		FeedKey:              feedKey,
		LastFedStartDateTime: lastFedStartDateTime,
		LastFedEndDateTime:   lastFedEndDateTime,
	}, nil
}

func holidayFromRow(row Row) (HolidayRecord, error) {
	id, err := row.intValue("id")
	if err != nil {
		return HolidayRecord{}, err
	}
	onCallPeriodID, err := row.intValue("onCallPeriodId")
	if err != nil {
		return HolidayRecord{}, err
	}
	date, err := row.stringValue("date")
	if err != nil {
		return HolidayRecord{}, err
	}
	name, err := row.stringValue("name")
	if err != nil {
		return HolidayRecord{}, err
	}

	return HolidayRecord{ID: id, OnCallPeriodID: onCallPeriodID, Date: date, Name: name}, nil
}

func incidentFromRow(row Row) (IncidentRecord, error) {
	id, err := row.intValue("id")
	if err != nil {
		return IncidentRecord{}, err
	}
	onCallPeriodID, err := row.intValue("onCallPeriodId")
	if err != nil {
		return IncidentRecord{}, err
	}
	name, err := row.stringValue("name")
	if err != nil {
		return IncidentRecord{}, err
	}
	startDateTime, err := row.stringValue("startDateTime")
	if err != nil {
		return IncidentRecord{}, err
	}
	endDateTime, err := row.stringValue("endDateTime")
	if err != nil {
		return IncidentRecord{}, err
	}
	createdAt, err := row.stringValue("createdAt")
	if err != nil {
		return IncidentRecord{}, err
	}

	return IncidentRecord{
		ID:             id,
		OnCallPeriodID: onCallPeriodID,
		Name:           name,
		StartDateTime:  startDateTime,
		EndDateTime:    endDateTime,
		CreatedAt:      createdAt,
	}, nil
}

// seededState is what a freshly migrated store holds. The same migrations run against an in-memory
// database, so the comparison follows a changed seed instead of drifting from it.
func seededState() (StoreState, error) {
	database, err := OpenSQLiteDatabase(":memory:")
	if err != nil {
		return StoreState{}, fmt.Errorf("open seed reference: %w", err)
	}
	defer func() { _ = database.Close() }()

	if _, err := Migrate(database, Migrations, MigrateOptions{}); err != nil {
		return StoreState{}, fmt.Errorf("migrate seed reference: %w", err)
	}

	return readState(database)
}

func sameState(left, right StoreState) bool {
	return reflect.DeepEqual(left, right)
}

func nullableParameter(value *string) any {
	if value == nil {
		return nil
	}

	return *value
}
