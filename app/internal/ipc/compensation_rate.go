package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// CompensationRateService is the bound service for the compensationRates namespace: list, create,
// update and delete.
type CompensationRateService struct {
	list   func(contract.PageQuery) (contract.CompensationRateList, error)
	create func(domain.RateInput) (contract.CompensationRateResponse, error)
	update func(usecase.RateEdit) (contract.CompensationRateResponse, error)
	delete func(int) error
}

// NewCompensationRateService wires the four rate use cases to the repository.
func NewCompensationRateService(rates usecase.CompensationRateRepository) *CompensationRateService {
	return &CompensationRateService{
		list:   usecase.ListCompensationRates(rates),
		create: usecase.CreateCompensationRate(rates),
		update: usecase.UpdateCompensationRate(rates),
		delete: usecase.DeleteCompensationRate(rates),
	}
}

// List answers compensationRates:list.
func (s *CompensationRateService) List(input contract.PageQuery) (contract.CompensationRateList, error) {
	return Execute("compensationRates:list", input, ValidatePageQuery, func(input contract.PageQuery) (contract.CompensationRateList, error) {
		return s.list(input)
	})
}

// Create answers compensationRates:create.
func (s *CompensationRateService) Create(input contract.CompensationRateInput) (contract.CompensationRateResponse, error) {
	return Execute("compensationRates:create", input, validateCompensationRateInput, func(input contract.CompensationRateInput) (contract.CompensationRateResponse, error) {
		return s.create(domain.RateInput{
			OvertimeDayType: input.OvertimeDayType,
			Label:           *input.Label,
			TimeFrom:        input.TimeFrom,
			TimeTo:          input.TimeTo,
			Percentage:      *input.Percentage,
		})
	})
}

// Update answers compensationRates:update.
func (s *CompensationRateService) Update(input contract.CompensationRateEdit) (contract.CompensationRateResponse, error) {
	return Execute("compensationRates:update", input, validateCompensationRateEdit, func(input contract.CompensationRateEdit) (contract.CompensationRateResponse, error) {
		return s.update(usecase.RateEdit{
			ID:         input.ID,
			Label:      *input.Label,
			Percentage: *input.Percentage,
		})
	})
}

// Delete answers compensationRates:delete.
func (s *CompensationRateService) Delete(input contract.CompensationRateDeleteRequest) error {
	_, err := Execute("compensationRates:delete", input, nil, func(input contract.CompensationRateDeleteRequest) (struct{}, error) {
		return struct{}{}, s.delete(input.ID)
	})

	return err
}
