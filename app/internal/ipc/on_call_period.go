package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// OnCallPeriodService is the bound service for the onCallPeriods namespace: list, get, create,
// update and delete. The holiday methods live on HolidayService beside it.
type OnCallPeriodService struct {
	list   func(contract.PageQuery) (contract.OnCallPeriodList, error)
	get    func(int) (contract.OnCallPeriodResponse, error)
	create func(usecase.NewOnCallPeriod) (contract.OnCallPeriodResponse, error)
	update func(usecase.OnCallPeriodUpdate) (contract.OnCallPeriodResponse, error)
	delete func(int) error
}

// NewOnCallPeriodService wires the period use cases to the period and holiday repositories, the
// business clock and the store's transaction runner.
func NewOnCallPeriodService(
	periods usecase.PeriodRepository,
	holidays usecase.PeriodHolidayRepository,
	clock domain.Clock,
	transactions usecase.TransactionRunner,
) *OnCallPeriodService {
	return &OnCallPeriodService{
		list:   usecase.ListOnCallPeriods(periods, holidays),
		get:    usecase.GetOnCallPeriod(periods, holidays),
		create: usecase.CreateOnCallPeriod(periods, clock),
		update: usecase.UpdateOnCallPeriod(periods, holidays, transactions),
		delete: usecase.DeleteOnCallPeriod(periods, clock),
	}
}

// List answers onCallPeriods:list.
func (s *OnCallPeriodService) List(input contract.PageQuery) (contract.OnCallPeriodList, error) {
	return Execute("onCallPeriods:list", input, ValidatePageQuery, func(input contract.PageQuery) (contract.OnCallPeriodList, error) {
		return s.list(input)
	})
}

// Get answers onCallPeriods:get.
func (s *OnCallPeriodService) Get(input contract.OnCallPeriodRequest) (contract.OnCallPeriodResponse, error) {
	return Execute("onCallPeriods:get", input, nil, func(input contract.OnCallPeriodRequest) (contract.OnCallPeriodResponse, error) {
		return s.get(input.ID)
	})
}

// Create answers onCallPeriods:create.
func (s *OnCallPeriodService) Create(input contract.NewOnCallPeriod) (contract.OnCallPeriodResponse, error) {
	return Execute("onCallPeriods:create", input, validateNewOnCallPeriod, func(input contract.NewOnCallPeriod) (contract.OnCallPeriodResponse, error) {
		return s.create(usecase.NewOnCallPeriod{
			StartDateTime: *input.StartDateTime,
			EndDateTime:   *input.EndDateTime,
		})
	})
}

// Update answers onCallPeriods:update.
func (s *OnCallPeriodService) Update(input contract.OnCallPeriodUpdate) (contract.OnCallPeriodResponse, error) {
	return Execute("onCallPeriods:update", input, validateOnCallPeriodUpdate, func(input contract.OnCallPeriodUpdate) (contract.OnCallPeriodResponse, error) {
		return s.update(usecase.OnCallPeriodUpdate{
			ID:            input.ID,
			StartDateTime: *input.StartDateTime,
			EndDateTime:   *input.EndDateTime,
		})
	})
}

// Delete answers onCallPeriods:delete with no data.
func (s *OnCallPeriodService) Delete(input contract.OnCallPeriodRequest) error {
	_, err := Execute("onCallPeriods:delete", input, nil, func(input contract.OnCallPeriodRequest) (struct{}, error) {
		return struct{}{}, s.delete(input.ID)
	})

	return err
}
