package usecase

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// GeneratePeriodReport is the onCallPeriods:getReport use case: the MyHR report for one period.
// It composes the day entries and the overtime calculation with one read of the period's rows and
// one overtime context, then groups the overtime segments the way grouped_overtime.go does.
func GeneratePeriodReport(
	periods PeriodFinder,
	holidays HolidayReader,
	profiles ProfileReader,
	incidents IncidentPeriodReader,
	rates CalculationRateReader,
) func(int) (contract.OnCallPeriodReport, error) {
	return func(id int) (contract.OnCallPeriodReport, error) {
		period, err := periods.FindById(id)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		if period == nil {
			return contract.OnCallPeriodReport{}, domain.NewOnCallPeriodNotFoundError(id)
		}

		profile, err := RequireProfile(profiles)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}

		holidayRows, err := holidays.FindByPeriodId(period.ID)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		incidentRows, err := incidents.FindByPeriodId(period.ID)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}

		context, err := BuildOvertimeContext(*profile, holidayRows, rates)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}

		calculated, err := IncidentsWithOvertime(incidentRows, context)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		segments := make([]domain.ReportOvertimeSegment, 0)
		for _, group := range calculated {
			for _, entry := range group.Entries {
				segments = append(segments, domain.ReportOvertimeSegment{
					IncidentID: group.Incident.ID,
					Entry:      entry,
				})
			}
		}

		grouped, err := domain.GroupOvertimeLines(segments)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		overtimeLines := make([]contract.GroupedOvertimeEntry, len(grouped))
		for index, line := range grouped {
			var allowancePercentage *string
			if line.AllowancePercentage != nil {
				formatted := domain.Format(*line.AllowancePercentage, domain.RatePercentageScale)
				allowancePercentage = &formatted
			}
			incidentIDs := append([]int(nil), line.IncidentIDs...)
			if incidentIDs == nil {
				incidentIDs = []int{}
			}
			overtimeLines[index] = contract.GroupedOvertimeEntry{
				Date:                domain.FormatLocalDate(line.Date),
				IsAllowanceEntry:    line.IsAllowanceEntry,
				AllowancePercentage: allowancePercentage,
				Hours:               domain.Format(line.Hours, domain.HoursScale),
				IncidentIDs:         incidentIDs,
			}
		}

		standbyEntries, err := StandbyEntriesFor(*period, *profile, holidayRows)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		standbyLines := make([]contract.OnCallDayEntry, len(standbyEntries))
		for index, entry := range standbyEntries {
			standbyLines[index] = ToDayEntryResponse(entry)
		}

		holidayResponses := make([]contract.Holiday, len(holidayRows))
		for index, holiday := range holidayRows {
			holidayResponses[index] = ToHolidayResponse(holiday)
		}
		incidentIDs := make([]int, len(incidentRows))
		for index, incident := range incidentRows {
			incidentIDs[index] = incident.ID
		}

		periodStart, err := domain.FormatAPITimestamp(period.StartDateTime)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}
		periodEnd, err := domain.FormatAPITimestamp(period.EndDateTime)
		if err != nil {
			return contract.OnCallPeriodReport{}, err
		}

		return contract.OnCallPeriodReport{
			PeriodID:      period.ID,
			PeriodStart:   periodStart,
			PeriodEnd:     periodEnd,
			IncidentCount: len(incidentRows),
			IncidentIDs:   incidentIDs,
			Holidays:      holidayResponses,
			StandbyLines:  standbyLines,
			OvertimeLines: overtimeLines,
		}, nil
	}
}
