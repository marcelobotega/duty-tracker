package usecase

import (
	"fmt"
	"strconv"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// StandardMonthlyHours is the monthly-hours factor every standby line is priced with: 160 hours'
// pay, whatever the month's length.
const StandardMonthlyHours = 160

// CompensationLabels are the two MyHR option labels, verbatim — the en dash is the seed's and the
// fixture's.
var CompensationLabels = map[domain.StandbyRateType]string{
	domain.StandbyRateWeekdaySaturday: "On-call Monday–Saturday",
	domain.StandbyRateSundayHoliday:   "On-call Sunday / Holiday",
}

// IncidentPeriodReader reads the incidents of one period in start order; store.incidents satisfies
// it.
type IncidentPeriodReader interface {
	FindByPeriodId(periodID int) ([]IncidentRow, error)
}

// CalculateEarnings is the onCallPeriods:getEarnings use case: the money view of a period. Standby
// hours are priced with the profile's hourly rate, the 160-hour standard month and the day's
// standby percentage; every incident contributes its overtime's base and allowance lines; the
// grand total is the two sums added and rounded once at scale 2.
func CalculateEarnings(
	periods PeriodFinder,
	holidays HolidayReader,
	profiles ProfileReader,
	incidents IncidentPeriodReader,
	rates CalculationRateReader,
) func(int) (contract.Earnings, error) {
	return func(id int) (contract.Earnings, error) {
		period, err := periods.FindById(id)
		if err != nil {
			return contract.Earnings{}, err
		}
		if period == nil {
			return contract.Earnings{}, domain.NewOnCallPeriodNotFoundError(id)
		}

		profile, err := RequireProfile(profiles)
		if err != nil {
			return contract.Earnings{}, err
		}

		// The base rate is read before anything is calculated, so a table without one refuses even
		// a period that has no incidents and would not have used it.
		overtimeBasePercentage, err := firstRatePercentage(rates, contract.RateCategoryOvertimeBase)
		if err != nil {
			return contract.Earnings{}, err
		}

		holidayRows, err := holidays.FindByPeriodId(period.ID)
		if err != nil {
			return contract.Earnings{}, err
		}

		standbyLines, err := standbyEarnings(*period, *profile, holidayRows)
		if err != nil {
			return contract.Earnings{}, err
		}
		standbyTotal, err := domain.FromStored("0")
		if err != nil {
			return contract.Earnings{}, err
		}
		for _, line := range standbyLines {
			amount, err := domain.FromStored(line.Amount)
			if err != nil {
				return contract.Earnings{}, err
			}
			standbyTotal = standbyTotal.Add(amount)
		}

		incidentRows, err := incidents.FindByPeriodId(period.ID)
		if err != nil {
			return contract.Earnings{}, err
		}

		incidentLines, incidentTotalText, err := incidentEarnings(
			incidentRows,
			*profile,
			overtimeBasePercentage,
			holidayRows,
			rates,
		)
		if err != nil {
			return contract.Earnings{}, err
		}
		incidentTotal, err := domain.FromStored(incidentTotalText)
		if err != nil {
			return contract.Earnings{}, err
		}

		periodStart, err := domain.FormatAPITimestamp(period.StartDateTime)
		if err != nil {
			return contract.Earnings{}, err
		}
		periodEnd, err := domain.FormatAPITimestamp(period.EndDateTime)
		if err != nil {
			return contract.Earnings{}, err
		}

		return contract.Earnings{
			PeriodID:      period.ID,
			PeriodStart:   periodStart,
			PeriodEnd:     periodEnd,
			StandbyLines:  standbyLines,
			IncidentLines: incidentLines,
			GrandTotal: domain.Format(
				domain.RoundMoney(standbyTotal.Add(incidentTotal)),
				domain.MoneyScale,
			),
		}, nil
	}
}

// standbyEarnings prices one standby line per day: hours × rate × 160 × percentage ÷ 100, rounded
// once at scale 2. The caller sums the rounded line amounts, as the fixtures compare them.
func standbyEarnings(
	period PeriodRow,
	profile ProfileRow,
	holidays []HolidayRow,
) ([]contract.StandbyEarningLine, error) {
	hourlyRate, err := domain.FromStored(profile.HourlyRate)
	if err != nil {
		return nil, err
	}
	weekdayPercentage, err := domain.FromStored(profile.StandbyWeekdaySaturdayPct)
	if err != nil {
		return nil, err
	}
	sundayPercentage, err := domain.FromStored(profile.StandbySundayHolidayPct)
	if err != nil {
		return nil, err
	}
	monthlyHours, err := domain.FromStored(strconv.Itoa(StandardMonthlyHours))
	if err != nil {
		return nil, err
	}
	hundred, err := domain.FromStored("100")
	if err != nil {
		return nil, err
	}

	entries, err := StandbyEntriesFor(period, profile, holidays)
	if err != nil {
		return nil, err
	}

	lines := make([]contract.StandbyEarningLine, len(entries))
	for index, entry := range entries {
		percentage := weekdayPercentage
		if entry.RateType == domain.StandbyRateSundayHoliday {
			percentage = sundayPercentage
		}
		raw := entry.Hours.Mul(hourlyRate).Mul(monthlyHours).Mul(percentage)
		amount := domain.RoundMoney(domain.DivRound(raw, hundred))

		lines[index] = contract.StandbyEarningLine{
			Date:              domain.FormatLocalDate(entry.Date),
			DayLabel:          entry.DayLabel,
			CompensationLabel: CompensationLabels[entry.RateType],
			Hours:             domain.Format(entry.Hours, domain.HoursScale),
			Amount:            domain.Format(amount, domain.MoneyScale),
			Capped:            entry.Capped,
		}
	}

	return lines, nil
}

// incidentEarnings walks the period's incidents once with a context loaded from the profile, the
// period's holidays and the allowance table. An incident wholly inside working hours is skipped;
// every other failure propagates. The total is the sum of the rounded incident subtotals, in money
// text at scale 2.
func incidentEarnings(
	incidentRows []IncidentRow,
	profile ProfileRow,
	overtimeBasePercentageText string,
	holidayRows []HolidayRow,
	rates CalculationRateReader,
) ([]contract.IncidentEarningLine, string, error) {
	lines := make([]contract.IncidentEarningLine, 0)
	total, err := domain.FromStored("0")
	if err != nil {
		return nil, "", err
	}
	if len(incidentRows) == 0 {
		return lines, domain.Format(total, domain.MoneyScale), nil
	}

	context, err := BuildOvertimeContext(profile, holidayRows, rates)
	if err != nil {
		return nil, "", err
	}
	hourlyRate, err := domain.FromStored(profile.HourlyRate)
	if err != nil {
		return nil, "", err
	}
	overtimeBasePercentage, err := domain.FromStored(overtimeBasePercentageText)
	if err != nil {
		return nil, "", err
	}
	hundred, err := domain.FromStored("100")
	if err != nil {
		return nil, "", err
	}

	calculated, err := IncidentsWithOvertime(incidentRows, context)
	if err != nil {
		return nil, "", err
	}

	for _, group := range calculated {
		subtotal, err := domain.FromStored("0")
		if err != nil {
			return nil, "", err
		}
		for _, entry := range group.Entries {
			if entry.IsAllowanceEntry {
				if entry.AllowanceHours == nil || entry.AllowancePercentage == nil {
					return nil, "", fmt.Errorf("allowance entry is missing its hours or percentage")
				}
				amount := entry.AllowanceHours.Mul(hourlyRate).Mul(*entry.AllowancePercentage)
				subtotal = subtotal.Add(domain.RoundMoney(domain.DivRound(amount, hundred)))
			} else {
				if entry.OvertimeHours == nil {
					return nil, "", fmt.Errorf("overtime entry is missing its overtime hours")
				}
				amount := entry.OvertimeHours.Mul(hourlyRate).Mul(overtimeBasePercentage)
				subtotal = subtotal.Add(domain.RoundMoney(domain.DivRound(amount, hundred)))
			}
		}
		subtotal = domain.RoundMoney(subtotal)

		summary, err := HoursSummary(group.Entries)
		if err != nil {
			return nil, "", err
		}
		lines = append(lines, contract.IncidentEarningLine{
			IncidentID:   group.Incident.ID,
			IncidentName: group.Incident.Name,
			HoursSummary: summary,
			Subtotal:     domain.Format(subtotal, domain.MoneyScale),
		})
		total = total.Add(subtotal)
	}

	return lines, domain.Format(total, domain.MoneyScale), nil
}

// firstRatePercentage returns the category's one rate's stored percentage text, refusing when
// none or multiple rates are found. The ambiguity is a bug, not a rule, so it is a plain error
// that the boundary logs and answers INTERNAL.
func firstRatePercentage(rates CalculationRateReader, category string) (string, error) {
	found, err := rates.FindByCategory(category)
	if err != nil {
		return "", err
	}
	if len(found) == 0 {
		return "", domain.NewCompensationRateNotFoundError(
			fmt.Sprintf("No compensation rate found for: %s", category),
		)
	}
	if len(found) > 1 {
		//nolint:staticcheck // The message mirrors the TypeScript refusal text.
		return "", fmt.Errorf(
			"Ambiguous compensation rate: expected exactly one rate for %s but found %d",
			category,
			len(found),
		)
	}
	if _, err := domain.FromStored(found[0].Percentage); err != nil {
		return "", err
	}

	return found[0].Percentage, nil
}
