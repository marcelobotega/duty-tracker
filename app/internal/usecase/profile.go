package usecase

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// ProfileRow is the profile as the store keeps it — strings, never parsed values. The use-case
// layer declares its own consumer-side row shape so it cannot reach the database.
type ProfileRow struct {
	ID                        int
	WorkingDays               string
	WorkStartTime             string
	WorkEndTime               string
	HourlyRate                string
	StandbyWeekdaySaturdayPct string
	StandbySundayHolidayPct   string
	CalendarFeedURL           *string
	CreatedAt                 string
}

// ProfileColumns is the store columns a create or update writes.
type ProfileColumns struct {
	WorkingDays               string
	WorkStartTime             string
	WorkEndTime               string
	HourlyRate                string
	StandbyWeekdaySaturdayPct string
	StandbySundayHolidayPct   string
	CalendarFeedURL           *string
}

// ToProfileValues maps a row to the editable values an update falls back to.
func ToProfileValues(row ProfileRow) (domain.ProfileValues, error) {
	days, err := domain.ParseWorkingDays(row.WorkingDays)
	if err != nil {
		return domain.ProfileValues{}, err
	}

	return domain.ProfileValues{
		WorkingDays:                           days,
		WorkStartTime:                         row.WorkStartTime,
		WorkEndTime:                           row.WorkEndTime,
		HourlyRate:                            row.HourlyRate,
		StandbyWeekdaySaturdayPercentage:      row.StandbyWeekdaySaturdayPct,
		StandbyWeekdaySundayHolidayPercentage: row.StandbySundayHolidayPct,
		CalendarFeedURL:                       row.CalendarFeedURL,
	}, nil
}

// ToProfileColumns maps values to the store's column names, with working days written the way the
// app converter stored them.
func ToProfileColumns(values domain.ProfileValues) ProfileColumns {
	return ProfileColumns{
		WorkingDays:               domain.StoreWorkingDays(values.WorkingDays),
		WorkStartTime:             values.WorkStartTime,
		WorkEndTime:               values.WorkEndTime,
		HourlyRate:                values.HourlyRate,
		StandbyWeekdaySaturdayPct: values.StandbyWeekdaySaturdayPercentage,
		StandbySundayHolidayPct:   values.StandbyWeekdaySundayHolidayPercentage,
		CalendarFeedURL:           values.CalendarFeedURL,
	}
}

// ToProfileResponse maps a row to the wire profile: days in calendar order.
func ToProfileResponse(row ProfileRow) (contract.EngineerProfileResponse, error) {
	days, err := domain.ParseWorkingDays(row.WorkingDays)
	if err != nil {
		return contract.EngineerProfileResponse{}, err
	}

	ordered := domain.CalendarOrder(days)
	workingDays := make([]contract.DayOfWeek, len(ordered))
	for i, day := range ordered {
		workingDays[i] = string(day)
	}

	return contract.EngineerProfileResponse{
		ID:                                    row.ID,
		WorkingDays:                           workingDays,
		WorkStartTime:                         row.WorkStartTime,
		WorkEndTime:                           row.WorkEndTime,
		HourlyRate:                            row.HourlyRate,
		StandbyWeekdaySaturdayPercentage:      row.StandbyWeekdaySaturdayPct,
		StandbyWeekdaySundayHolidayPercentage: row.StandbySundayHolidayPct,
		CalendarFeedURL:                       row.CalendarFeedURL,
	}, nil
}

// ProfileReader is the read port for profile:get.
type ProfileReader interface {
	Find() (*ProfileRow, error)
}

// ProfileCreator is the create port for profile:create.
type ProfileCreator interface {
	Find() (*ProfileRow, error)
	Create(values ProfileColumns, createdAt string) (*ProfileRow, error)
}

// ProfileUpdater is the write port for profile:update.
type ProfileUpdater interface {
	Find() (*ProfileRow, error)
	Update(id int, values ProfileColumns) (bool, error)
}

// ProfileDeleter is the delete port for profile:delete.
type ProfileDeleter interface {
	Find() (*ProfileRow, error)
	DeleteById(id int) (bool, error)
}

// ProfileRepository is everything the four profile operations need from the store.
type ProfileRepository interface {
	ProfileCreator
	ProfileUpdater
	ProfileDeleter
}

// CreateProfile validates the input, refuses a second profile and writes the profile with defaults
// for omitted values. The existence check comes after every field rule.
func CreateProfile(profiles ProfileCreator, clock domain.Clock) func(domain.ProfileInput) (contract.EngineerProfileResponse, error) {
	return func(input domain.ProfileInput) (contract.EngineerProfileResponse, error) {
		validated, err := domain.ValidateProfileInput(input)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}

		existing, err := profiles.Find()
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		if existing != nil {
			return contract.EngineerProfileResponse{}, domain.NewProfileAlreadyExistsError("An engineer profile already exists")
		}

		values, err := domain.ResolveProfileValues(validated, nil)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}

		created, err := profiles.Create(
			ToProfileColumns(values),
			domain.FormatLocalDateTime(clock.Now()),
		)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		if created == nil {
			return contract.EngineerProfileResponse{}, fmt.Errorf("created engineer profile was not returned")
		}

		return ToProfileResponse(*created)
	}
}

// GetProfile reads the one profile, or refuses with PROFILE_MISSING.
func GetProfile(profiles ProfileReader) func() (contract.EngineerProfileResponse, error) {
	return func() (contract.EngineerProfileResponse, error) {
		row, err := profiles.Find()
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		if row == nil {
			return contract.EngineerProfileResponse{}, domain.NewProfileNotFoundError()
		}

		return ToProfileResponse(*row)
	}
}

// UpdateProfile writes the whole profile; omitted values keep the row's existing values, while a
// blank calendarFeedUrl clears it. Field rules run before the row is looked up.
func UpdateProfile(profiles ProfileUpdater) func(domain.ProfileInput) (contract.EngineerProfileResponse, error) {
	return func(input domain.ProfileInput) (contract.EngineerProfileResponse, error) {
		validated, err := domain.ValidateProfileInput(input)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}

		existing, err := profiles.Find()
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		if existing == nil {
			return contract.EngineerProfileResponse{}, domain.NewProfileNotFoundError()
		}

		existingValues, err := ToProfileValues(*existing)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		values, err := domain.ResolveProfileValues(validated, &existingValues)
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}

		if _, err := profiles.Update(existing.ID, ToProfileColumns(values)); err != nil {
			return contract.EngineerProfileResponse{}, err
		}

		saved, err := profiles.Find()
		if err != nil {
			return contract.EngineerProfileResponse{}, err
		}
		if saved == nil {
			return contract.EngineerProfileResponse{}, fmt.Errorf(
				"engineer profile %d is missing right after it was updated",
				existing.ID,
			)
		}

		return ToProfileResponse(*saved)
	}
}

// DeleteProfile removes the profile, or refuses with PROFILE_MISSING when there is none.
func DeleteProfile(profiles ProfileDeleter) func() error {
	return func() error {
		profile, err := profiles.Find()
		if err != nil {
			return err
		}
		if profile == nil {
			return domain.NewProfileNotFoundError()
		}

		_, err = profiles.DeleteById(profile.ID)

		return err
	}
}
