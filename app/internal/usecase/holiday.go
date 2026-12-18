package usecase

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// HolidayRow is one holiday row in the strings the store keeps.
type HolidayRow struct {
	ID             int
	OnCallPeriodID int
	Date           string
	Name           string
}

// HolidayValues is everything a create writes; the id is the database's.
type HolidayValues struct {
	OnCallPeriodID int
	Date           string
	Name           string
}

// HolidaySet is the whole set a screen submits for one period.
type HolidaySet struct {
	ID       int
	Holidays []domain.HolidayInput
}

// HolidayReader reads a period's stored holiday set.
type HolidayReader interface {
	FindByPeriodId(periodID int) ([]HolidayRow, error)
}

// HolidayReplacer replaces a period's holiday set in one transaction.
type HolidayReplacer interface {
	ReplaceForPeriod(periodID int, holidays []domain.HolidayInput) ([]HolidayRow, error)
}

// HolidayRepository is everything the holiday operations need from the store.
type HolidayRepository interface {
	HolidayReader
	HolidayReplacer
}

// ToHolidayResponse maps a row to the wire shape, dropping the row's id and period.
func ToHolidayResponse(holiday HolidayRow) contract.Holiday {
	return contract.Holiday{Date: holiday.Date, Name: holiday.Name}
}

// GetHolidays answers the period's stored set in date order, or refuses with
// ON_CALL_PERIOD_MISSING when the period is not stored.
func GetHolidays(periods PeriodFinder, holidays HolidayReader) func(int) ([]contract.Holiday, error) {
	return func(id int) ([]contract.Holiday, error) {
		period, err := periods.FindById(id)
		if err != nil {
			return nil, err
		}
		if period == nil {
			return nil, domain.NewOnCallPeriodNotFoundError(id)
		}

		rows, err := holidays.FindByPeriodId(period.ID)
		if err != nil {
			return nil, err
		}

		response := make([]contract.Holiday, len(rows))
		for index, row := range rows {
			response[index] = ToHolidayResponse(row)
		}

		return response, nil
	}
}

// ReplaceHolidays replaces a period's holidays wholesale. The period existence check runs first,
// then the field rules, and only then the transaction; the answer is the submitted set in the
// request's own order, while the read answers date order.
func ReplaceHolidays(periods PeriodFinder, holidays HolidayReplacer) func(HolidaySet) ([]contract.Holiday, error) {
	return func(input HolidaySet) ([]contract.Holiday, error) {
		period, err := periods.FindById(input.ID)
		if err != nil {
			return nil, err
		}
		if period == nil {
			return nil, domain.NewOnCallPeriodNotFoundError(input.ID)
		}

		start, err := domain.ParseLocalDateTime(period.StartDateTime)
		if err != nil {
			return nil, err
		}
		end, err := domain.ParseLocalDateTime(period.EndDateTime)
		if err != nil {
			return nil, err
		}

		if err := domain.ValidateHolidays(input.Holidays, domain.HolidayRange{
			Start: start.Date,
			End:   end.Date,
		}); err != nil {
			return nil, err
		}

		if _, err := holidays.ReplaceForPeriod(period.ID, input.Holidays); err != nil {
			return nil, err
		}

		response := make([]contract.Holiday, len(input.Holidays))
		for index, holiday := range input.Holidays {
			response[index] = contract.Holiday{Date: holiday.Date, Name: holiday.Name}
		}

		return response, nil
	}
}
