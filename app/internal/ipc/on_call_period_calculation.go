package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// OnCallPeriodCalculationService is the bound service for the period calculations on the
// onCallPeriods namespace: calculate (day entries), getEarnings and getReport. The period CRUD
// lives on OnCallPeriodService and the holiday methods on HolidayService; all share the namespace
// prefix the renderer bridge nests.
type OnCallPeriodCalculationService struct {
	calculate   func(int) (contract.OnCallDayEntries, error)
	getEarnings func(int) (contract.Earnings, error)
	getReport   func(int) (contract.OnCallPeriodReport, error)
}

// NewOnCallPeriodCalculationService wires the three period-calculation use cases to the period,
// holiday, profile, incident and rate readers.
func NewOnCallPeriodCalculationService(
	periods usecase.PeriodFinder,
	holidays usecase.HolidayReader,
	profiles usecase.ProfileReader,
	incidents usecase.IncidentPeriodReader,
	rates usecase.CalculationRateReader,
) *OnCallPeriodCalculationService {
	return &OnCallPeriodCalculationService{
		calculate:   usecase.CalculateDayEntries(periods, holidays, profiles),
		getEarnings: usecase.CalculateEarnings(periods, holidays, profiles, incidents, rates),
		getReport:   usecase.GeneratePeriodReport(periods, holidays, profiles, incidents, rates),
	}
}

// Calculate answers onCallPeriods:calculate.
func (s *OnCallPeriodCalculationService) Calculate(input contract.OnCallPeriodRequest) (contract.OnCallDayEntries, error) {
	return Execute("onCallPeriods:calculate", input, nil, func(input contract.OnCallPeriodRequest) (contract.OnCallDayEntries, error) {
		return s.calculate(input.ID)
	})
}

// GetEarnings answers onCallPeriods:getEarnings.
func (s *OnCallPeriodCalculationService) GetEarnings(input contract.OnCallPeriodRequest) (contract.Earnings, error) {
	return Execute("onCallPeriods:getEarnings", input, nil, func(input contract.OnCallPeriodRequest) (contract.Earnings, error) {
		return s.getEarnings(input.ID)
	})
}

// GetReport answers onCallPeriods:getReport.
func (s *OnCallPeriodCalculationService) GetReport(input contract.OnCallPeriodRequest) (contract.OnCallPeriodReport, error) {
	return Execute("onCallPeriods:getReport", input, nil, func(input contract.OnCallPeriodRequest) (contract.OnCallPeriodReport, error) {
		return s.getReport(input.ID)
	})
}
