package store

import "github.com/marcelorodrigo/duty-tracker/app/internal/usecase"

// The shapes the five tables hand back and take in. Dates, times, timestamps and money stay the
// strings the database stores: turning '0.06700' into money for a calculation is domain's job, and
// turning '2026-04-27T09:00' into a wall-clock value is the same job. A repository that parsed
// them here would give the domain two ways to interpret the same column.

// EngineerProfileRecord is one row of engineer_profile. It is the use-case layer's row shape,
// which keeps the repository implementing the consumer-side port directly.
type EngineerProfileRecord = usecase.ProfileRow

// EngineerProfileValues is everything an update may write; CreatedAt is the row's own history.
type EngineerProfileValues = usecase.ProfileColumns

// EngineerProfileInsert is everything a create writes; the id is the database's.
type EngineerProfileInsert struct {
	WorkingDays               string
	WorkStartTime             string
	WorkEndTime               string
	HourlyRate                string
	StandbyWeekdaySaturdayPct string
	StandbySundayHolidayPct   string
	CalendarFeedURL           *string
	CreatedAt                 string
}

// CompensationRateRecord is one row of compensation_rate, in the use-case layer's row shape.
type CompensationRateRecord = usecase.RateRow

// CompensationRateInsert is everything a create writes; the id is the database's.
type CompensationRateInsert = usecase.RateColumns

// CompensationRateEdits is the only values an update writes: what the row is stays put.
type CompensationRateEdits struct {
	Label      string
	Percentage string
}

// OnCallPeriodRecord is one row of on_call_period, in the use-case layer's row shape.
type OnCallPeriodRecord = usecase.PeriodRow

// HolidayRecord is one row of holiday, in the use-case layer's row shape.
type HolidayRecord = usecase.HolidayRow

// HolidayValues is everything a create writes; the id is the database's.
type HolidayValues = usecase.HolidayValues

// IncidentRecord is one row of incident, in the use-case layer's row shape.
type IncidentRecord = usecase.IncidentRow

// IncidentValues is everything an update may write; CreatedAt and the period stay put.
type IncidentValues = usecase.IncidentEdits
