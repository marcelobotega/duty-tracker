package usecase

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// StandbyEntriesFor computes one period's standby day entries from its row, the profile and the
// period's holidays. The rules live in domain/standby_hours.go; this module parses the rows and
// hands the domain its values. The earnings calculation prices the same entries.
func StandbyEntriesFor(
	period PeriodRow,
	profile ProfileRow,
	holidays []HolidayRow,
) ([]domain.StandbyDayEntry, error) {
	start, err := domain.ParseLocalDateTime(period.StartDateTime)
	if err != nil {
		return nil, err
	}
	end, err := domain.ParseLocalDateTime(period.EndDateTime)
	if err != nil {
		return nil, err
	}
	workingDays, err := domain.ParseWorkingDays(profile.WorkingDays)
	if err != nil {
		return nil, err
	}
	holidayDates := make(map[string]bool, len(holidays))
	for _, holiday := range holidays {
		holidayDates[holiday.Date] = true
	}
	workStart, err := domain.ParseLocalTime(profile.WorkStartTime)
	if err != nil {
		return nil, err
	}
	workEnd, err := domain.ParseLocalTime(profile.WorkEndTime)
	if err != nil {
		return nil, err
	}

	return domain.StandbyDayEntries(
		domain.StandbyPeriod{Start: start, End: end},
		workingDays,
		holidayDates,
		domain.WorkWindow{Start: workStart, End: workEnd},
	)
}

// ToDayEntryResponse maps a domain standby entry to the wire shape: hours at scale 4, which is
// the scale the fixtures compare.
func ToDayEntryResponse(entry domain.StandbyDayEntry) contract.OnCallDayEntry {
	return contract.OnCallDayEntry{
		Date:     domain.FormatLocalDate(entry.Date),
		DayLabel: entry.DayLabel,
		Hours:    domain.Format(entry.Hours, domain.HoursScale),
		RateType: string(entry.RateType),
		Capped:   entry.Capped,
	}
}

// CalculateDayEntries is the onCallPeriods:calculate use case: find the period, require a profile,
// then answer its standby day entries. A missing period is refused before the profile is read.
func CalculateDayEntries(
	periods PeriodFinder,
	holidays HolidayReader,
	profiles ProfileReader,
) func(int) (contract.OnCallDayEntries, error) {
	return func(id int) (contract.OnCallDayEntries, error) {
		period, err := periods.FindById(id)
		if err != nil {
			return contract.OnCallDayEntries{}, err
		}
		if period == nil {
			return contract.OnCallDayEntries{}, domain.NewOnCallPeriodNotFoundError(id)
		}

		profile, err := RequireProfile(profiles)
		if err != nil {
			return contract.OnCallDayEntries{}, err
		}

		holidayRows, err := holidays.FindByPeriodId(period.ID)
		if err != nil {
			return contract.OnCallDayEntries{}, err
		}

		entries, err := StandbyEntriesFor(*period, *profile, holidayRows)
		if err != nil {
			return contract.OnCallDayEntries{}, err
		}

		responses := make([]contract.OnCallDayEntry, len(entries))
		for index, entry := range entries {
			responses[index] = ToDayEntryResponse(entry)
		}

		return contract.OnCallDayEntries{
			PeriodID: period.ID,
			Entries:  responses,
		}, nil
	}
}
