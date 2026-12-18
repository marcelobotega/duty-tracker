package ipc

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

func appError(t *testing.T, err error) *domain.AppError {
	t.Helper()

	if err == nil {
		t.Fatal("err = nil, want *domain.AppError")
	}
	var parsed *domain.AppError
	if !errors.As(err, &parsed) {
		t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
	}

	return parsed
}

func assertProfile(t *testing.T, got, want any) {
	t.Helper()

	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got = %+v, want %+v", got, want)
	}
}

// fakeProfileRepository is an in-memory profile table for the IPC tests. The real store is
// exercised by the golden replay and the store suite; the IPC layer only needs the port.
type fakeProfileRepository struct {
	rows map[int]usecase.ProfileRow
}

func newFakeProfileRepository() *fakeProfileRepository {
	repo := &fakeProfileRepository{rows: map[int]usecase.ProfileRow{}}
	repo.rows[1] = usecase.ProfileRow{
		ID:                        1,
		WorkingDays:               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
		WorkStartTime:             "09:00:00",
		WorkEndTime:               "17:00:00",
		HourlyRate:                "1.00",
		StandbyWeekdaySaturdayPct: "0.06700",
		StandbySundayHolidayPct:   "0.08400",
		CreatedAt:                 "1970-01-01T00:00",
	}

	return repo
}

func (r *fakeProfileRepository) Find() (*usecase.ProfileRow, error) {
	if len(r.rows) == 0 {
		return nil, nil
	}
	lowest := 0
	for id := range r.rows {
		if lowest == 0 || id < lowest {
			lowest = id
		}
	}
	row := r.rows[lowest]

	return &row, nil
}

func (r *fakeProfileRepository) Create(
	values usecase.ProfileColumns,
	createdAt string,
) (*usecase.ProfileRow, error) {
	maxID := 0
	for id := range r.rows {
		if id > maxID {
			maxID = id
		}
	}
	id := maxID + 1
	row := usecase.ProfileRow{
		ID:                        id,
		WorkingDays:               values.WorkingDays,
		WorkStartTime:             values.WorkStartTime,
		WorkEndTime:               values.WorkEndTime,
		HourlyRate:                values.HourlyRate,
		StandbyWeekdaySaturdayPct: values.StandbyWeekdaySaturdayPct,
		StandbySundayHolidayPct:   values.StandbySundayHolidayPct,
		CalendarFeedURL:           values.CalendarFeedURL,
		CreatedAt:                 createdAt,
	}
	r.rows[id] = row

	return &row, nil
}

func (r *fakeProfileRepository) Update(id int, values usecase.ProfileColumns) (bool, error) {
	existing, ok := r.rows[id]
	if !ok {
		return false, nil
	}
	existing.WorkingDays = values.WorkingDays
	existing.WorkStartTime = values.WorkStartTime
	existing.WorkEndTime = values.WorkEndTime
	existing.HourlyRate = values.HourlyRate
	existing.StandbyWeekdaySaturdayPct = values.StandbyWeekdaySaturdayPct
	existing.StandbySundayHolidayPct = values.StandbySundayHolidayPct
	existing.CalendarFeedURL = values.CalendarFeedURL
	r.rows[id] = existing

	return true, nil
}

func (r *fakeProfileRepository) DeleteById(id int) (bool, error) {
	if _, ok := r.rows[id]; !ok {
		return false, nil
	}
	delete(r.rows, id)

	return true, nil
}

// fakeSettings is the app_setting table for the IPC tests.
type fakeSettings struct {
	preference domain.ThemePreference
}

func newFakeSettings() *fakeSettings {
	return &fakeSettings{preference: domain.ThemeSystem}
}

func (s *fakeSettings) ReadTheme() (domain.ThemePreference, error) {
	switch s.preference {
	case domain.ThemeLight, domain.ThemeDark, domain.ThemeSystem:
		return s.preference, nil
	default:
		return domain.ThemeSystem, nil
	}
}

func (s *fakeSettings) WriteTheme(preference domain.ThemePreference) error {
	s.preference = preference

	return nil
}

// fakeSetup is the first-run bookkeeping and seed state for the IPC tests.
type fakeSetup struct {
	completedAt *string
	seeded      bool
	settings    *fakeSettings
}

func newFakeSetup() *fakeSetup {
	return &fakeSetup{seeded: true}
}

func (s *fakeSetup) Read() (usecase.SetupRecord, error) {
	return usecase.SetupRecord{CompletedAt: s.completedAt}, nil
}

func (s *fakeSetup) Complete(completedAt string) error {
	value := completedAt
	s.completedAt = &value

	return nil
}

func (s *fakeSetup) HoldsOnlySeed() (bool, error) {
	return s.seeded, nil
}

func (s *fakeSetup) ResetToSeed() error {
	s.completedAt = nil
	s.seeded = true
	if s.settings != nil {
		s.settings.preference = domain.ThemeSystem
	}

	return nil
}
