package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// IncidentService is the bound service for the incidents namespace: log, list, get, calculate,
// update and delete.
type IncidentService struct {
	log       func(usecase.NewIncident) (contract.IncidentResponse, error)
	list      func(contract.IncidentListQuery) (contract.IncidentList, error)
	get       func(contract.IncidentRequest) (contract.IncidentResponse, error)
	calculate func(contract.IncidentRequest) (contract.OvertimeEntries, error)
	update    func(usecase.IncidentUpdate) (contract.IncidentResponse, error)
	delete    func(contract.IncidentRequest) error
}

// NewIncidentService wires the incident CRUD use cases to the incident and period repositories,
// the overtime calculation to the profile, holiday and rate readers, and the business clock.
func NewIncidentService(
	incidents usecase.IncidentRepository,
	periods usecase.PeriodFinder,
	profiles usecase.ProfileReader,
	holidays usecase.HolidayReader,
	rates usecase.CalculationRateReader,
	clock domain.Clock,
) *IncidentService {
	return &IncidentService{
		log:       usecase.LogIncident(periods, incidents, clock),
		list:      usecase.ListIncidents(incidents),
		get:       usecase.GetIncident(incidents),
		calculate: usecase.CalculateIncidentOvertime(incidents, profiles, holidays, rates),
		update:    usecase.UpdateIncident(incidents, periods),
		delete:    usecase.DeleteIncident(incidents),
	}
}

// Log answers incidents:log.
func (s *IncidentService) Log(input contract.IncidentLogRequest) (contract.IncidentResponse, error) {
	return Execute("incidents:log", input, validateIncidentLog, func(input contract.IncidentLogRequest) (contract.IncidentResponse, error) {
		return s.log(usecase.NewIncident{
			OnCallPeriodID: input.OnCallPeriodID,
			Name:           *input.Name,
			StartDateTime:  *input.StartDateTime,
			EndDateTime:    *input.EndDateTime,
		})
	})
}

// List answers incidents:list.
func (s *IncidentService) List(input contract.IncidentListQuery) (contract.IncidentList, error) {
	return Execute("incidents:list", input, validateIncidentListQuery, func(input contract.IncidentListQuery) (contract.IncidentList, error) {
		return s.list(input)
	})
}

// Get answers incidents:get.
func (s *IncidentService) Get(input contract.IncidentRequest) (contract.IncidentResponse, error) {
	return Execute("incidents:get", input, nil, func(input contract.IncidentRequest) (contract.IncidentResponse, error) {
		return s.get(input)
	})
}

// Calculate answers incidents:calculate.
func (s *IncidentService) Calculate(input contract.IncidentRequest) (contract.OvertimeEntries, error) {
	return Execute("incidents:calculate", input, nil, func(input contract.IncidentRequest) (contract.OvertimeEntries, error) {
		return s.calculate(input)
	})
}

// Update answers incidents:update.
func (s *IncidentService) Update(input contract.IncidentUpdate) (contract.IncidentResponse, error) {
	return Execute("incidents:update", input, validateIncidentUpdate, func(input contract.IncidentUpdate) (contract.IncidentResponse, error) {
		return s.update(usecase.IncidentUpdate{
			ID:            input.ID,
			Name:          *input.Name,
			StartDateTime: *input.StartDateTime,
			EndDateTime:   *input.EndDateTime,
		})
	})
}

// Delete answers incidents:delete with no data.
func (s *IncidentService) Delete(input contract.IncidentRequest) error {
	_, err := Execute("incidents:delete", input, nil, func(input contract.IncidentRequest) (struct{}, error) {
		return struct{}{}, s.delete(input)
	})

	return err
}
