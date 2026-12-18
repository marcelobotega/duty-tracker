package usecase

import (
	"errors"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// CalculationRateReader is the compensation-rate table's category lookup; the store satisfies it.
type CalculationRateReader interface {
	FindByCategory(category string) ([]RateRow, error)
}

// RequireProfile reads the stored profile, or answers the one refusal every period calculation
// carries: without a profile nothing is priced against an invented default week.
func RequireProfile(profiles ProfileReader) (*ProfileRow, error) {
	profile, err := profiles.Find()
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, domain.NewProfileNotFoundError("EngineerProfile not found")
	}

	return profile, nil
}

// LoadOvertimeContext reads the period-constant inputs for one period: the profile's window and
// working days, the period's holiday dates and the allowance table.
func LoadOvertimeContext(
	profile ProfileRow,
	periodID int,
	holidays HolidayReader,
	rates CalculationRateReader,
) (domain.OvertimeContext, error) {
	holidayRows, err := holidays.FindByPeriodId(periodID)
	if err != nil {
		return domain.OvertimeContext{}, err
	}

	return BuildOvertimeContext(profile, holidayRows, rates)
}

// BuildOvertimeContext builds the same context from holiday rows the caller already read, so
// earnings and the report can read them once and hand the same rows over.
func BuildOvertimeContext(
	profile ProfileRow,
	holidayRows []HolidayRow,
	rates CalculationRateReader,
) (domain.OvertimeContext, error) {
	rateRows, err := rates.FindByCategory(contract.RateCategoryOvertimeAllowance)
	if err != nil {
		return domain.OvertimeContext{}, err
	}

	allowanceRates := make([]domain.AllowanceRateSlot, len(rateRows))
	for index, rate := range rateRows {
		var dayType *domain.OvertimeDayType
		if rate.OvertimeDayType != nil {
			value := domain.OvertimeDayType(*rate.OvertimeDayType)
			dayType = &value
		}
		allowanceRates[index] = domain.AllowanceRateSlot{
			OvertimeDayType: dayType,
			TimeFrom:        rate.TimeFrom,
			TimeTo:          rate.TimeTo,
			Percentage:      rate.Percentage,
		}
	}

	workStart, err := domain.ParseLocalTime(profile.WorkStartTime)
	if err != nil {
		return domain.OvertimeContext{}, err
	}
	workEnd, err := domain.ParseLocalTime(profile.WorkEndTime)
	if err != nil {
		return domain.OvertimeContext{}, err
	}
	workingDays, err := domain.ParseWorkingDays(profile.WorkingDays)
	if err != nil {
		return domain.OvertimeContext{}, err
	}

	holidayDates := make(map[string]bool, len(holidayRows))
	for _, holiday := range holidayRows {
		holidayDates[holiday.Date] = true
	}

	return domain.OvertimeContext{
		WorkStart:      workStart,
		WorkEnd:        workEnd,
		WorkingDays:    workingDays,
		HolidayDates:   holidayDates,
		AllowanceRates: allowanceRates,
	}, nil
}

// OvertimeEntriesFor calculates one incident against a context already loaded for its period. The
// domain refuses an incident wholly inside working hours; the caller decides whether to skip it.
func OvertimeEntriesFor(
	incident IncidentRow,
	context domain.OvertimeContext,
) ([]domain.OvertimeEntry, error) {
	start, err := domain.ParseLocalDateTime(incident.StartDateTime)
	if err != nil {
		return nil, err
	}
	end, err := domain.ParseLocalDateTime(incident.EndDateTime)
	if err != nil {
		return nil, err
	}

	return domain.CalculateOvertimeEntries(
		domain.OvertimeIncidentWindow{Start: start, End: end},
		context,
	)
}

// IncidentOvertime is one incident and the overtime segments it contributes, in the order the
// calculation emitted them.
type IncidentOvertime struct {
	Incident IncidentRow
	Entries  []domain.OvertimeEntry
}

// IncidentsWithOvertime is the per-incident loop earnings and the report share: calculate each
// incident against the context and drop the one that falls wholly inside working hours. Every
// other failure propagates.
func IncidentsWithOvertime(
	incidentRows []IncidentRow,
	context domain.OvertimeContext,
) ([]IncidentOvertime, error) {
	calculated := make([]IncidentOvertime, 0, len(incidentRows))
	for _, incident := range incidentRows {
		entries, err := OvertimeEntriesFor(incident, context)
		if err != nil {
			var appErr *domain.AppError
			if errors.As(err, &appErr) && appErr.Code == string(contract.CodeIncidentDuringWorkingHours) {
				continue
			}

			return nil, err
		}
		calculated = append(calculated, IncidentOvertime{Incident: incident, Entries: entries})
	}

	return calculated, nil
}

// ToOvertimeEntriesResponse maps the domain entries to the wire shape: hours at scale 4, the
// allowance percentage at the rate column's scale and times with seconds.
func ToOvertimeEntriesResponse(
	incidentID int,
	entries []domain.OvertimeEntry,
) (contract.OvertimeEntries, error) {
	summary, err := HoursSummary(entries)
	if err != nil {
		return contract.OvertimeEntries{}, err
	}

	responseEntries := make([]contract.OvertimeEntry, len(entries))
	for index, entry := range entries {
		var overtimeHours *string
		if entry.OvertimeHours != nil {
			formatted := domain.Format(*entry.OvertimeHours, domain.HoursScale)
			overtimeHours = &formatted
		}
		var allowanceHours *string
		if entry.AllowanceHours != nil {
			formatted := domain.Format(*entry.AllowanceHours, domain.HoursScale)
			allowanceHours = &formatted
		}
		var allowancePercentage *string
		if entry.AllowancePercentage != nil {
			formatted := domain.Format(*entry.AllowancePercentage, domain.RatePercentageScale)
			allowancePercentage = &formatted
		}
		responseEntries[index] = contract.OvertimeEntry{
			IncidentID:          incidentID,
			OvertimeHours:       overtimeHours,
			AllowanceHours:      allowanceHours,
			AllowancePercentage: allowancePercentage,
			Date:                domain.FormatLocalDate(entry.Date),
			TimeFrom:            domain.FormatLocalTimeWithSeconds(entry.TimeFrom),
			TimeTo:              domain.FormatLocalTimeWithSeconds(entry.TimeTo),
			IsAllowanceEntry:    entry.IsAllowanceEntry,
		}
	}

	return contract.OvertimeEntries{
		IncidentID:   incidentID,
		HoursSummary: summary,
		Entries:      responseEntries,
	}, nil
}

// HoursSummary builds the one sentence every earnings incident line and incidents:calculate share:
// the claimed base hours, then one figure per allowance percentage, highest percentage first,
// joined with ' + ' (`2h overtime + 2h 50% allowance`).
func HoursSummary(entries []domain.OvertimeEntry) (string, error) {
	return domain.OvertimeHoursSummary(entries)
}

// CalculateIncidentOvertime is the incidents:calculate use case: check the id, find the incident,
// require the profile, load the incident's period context and answer its overtime entries.
func CalculateIncidentOvertime(
	incidents IncidentFinder,
	profiles ProfileReader,
	holidays HolidayReader,
	rates CalculationRateReader,
) func(contract.IncidentRequest) (contract.OvertimeEntries, error) {
	return func(input contract.IncidentRequest) (contract.OvertimeEntries, error) {
		if err := domain.RequirePositiveIncidentID(input.ID); err != nil {
			return contract.OvertimeEntries{}, err
		}

		incident, err := incidents.FindById(input.ID)
		if err != nil {
			return contract.OvertimeEntries{}, err
		}
		if incident == nil {
			return contract.OvertimeEntries{}, domain.NewIncidentNotFoundError(input.ID)
		}

		profile, err := RequireProfile(profiles)
		if err != nil {
			return contract.OvertimeEntries{}, err
		}

		context, err := LoadOvertimeContext(*profile, incident.OnCallPeriodID, holidays, rates)
		if err != nil {
			return contract.OvertimeEntries{}, err
		}

		entries, err := OvertimeEntriesFor(*incident, context)
		if err != nil {
			return contract.OvertimeEntries{}, err
		}

		return ToOvertimeEntriesResponse(incident.ID, entries)
	}
}
