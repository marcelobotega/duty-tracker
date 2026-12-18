package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// HolidayService is the bound service for the holiday operations on onCallPeriods:getHolidays and
// onCallPeriods:replaceHolidays.
type HolidayService struct {
	get     func(int) ([]contract.Holiday, error)
	replace func(usecase.HolidaySet) ([]contract.Holiday, error)
}

// NewHolidayService wires the holiday use cases to the period lookup and holiday repository.
func NewHolidayService(periods usecase.PeriodFinder, holidays usecase.HolidayRepository) *HolidayService {
	return &HolidayService{
		get:     usecase.GetHolidays(periods, holidays),
		replace: usecase.ReplaceHolidays(periods, holidays),
	}
}

// GetHolidays answers onCallPeriods:getHolidays.
func (s *HolidayService) GetHolidays(input contract.HolidayPeriodRequest) ([]contract.Holiday, error) {
	return Execute("onCallPeriods:getHolidays", input, nil, func(input contract.HolidayPeriodRequest) ([]contract.Holiday, error) {
		return s.get(input.ID)
	})
}

// ReplaceHolidays answers onCallPeriods:replaceHolidays.
func (s *HolidayService) ReplaceHolidays(input contract.HolidaySetRequest) ([]contract.Holiday, error) {
	return Execute("onCallPeriods:replaceHolidays", input, validateHolidaySetRequest, func(input contract.HolidaySetRequest) ([]contract.Holiday, error) {
		holidays := make([]domain.HolidayInput, len(input.Holidays))
		for index, holiday := range input.Holidays {
			holidays[index] = domain.HolidayInput{Date: holiday.Date, Name: holiday.Name}
		}

		return s.replace(usecase.HolidaySet{ID: input.ID, Holidays: holidays})
	})
}
