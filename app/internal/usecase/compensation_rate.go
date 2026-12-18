package usecase

import (
	"fmt"
	"strings"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// RateRow is one compensation_rate row in the strings the store keeps. The use-case layer declares
// its own consumer-side row shape so it cannot reach the database.
type RateRow struct {
	ID              int
	RateCategory    string
	OvertimeDayType *string
	Label           string
	TimeFrom        *string
	TimeTo          *string
	Percentage      string
}

// RateColumns is the store columns a create writes.
type RateColumns struct {
	RateCategory    string
	OvertimeDayType *string
	Label           string
	TimeFrom        *string
	TimeTo          *string
	Percentage      string
}

// RateEdit is the editable values an update writes: the slot, day type and category stay put.
type RateEdit struct {
	ID         int
	Label      string
	Percentage string
}

// ToRateResponse maps a stored row to the wire shape: the slot leaves the column's 'HH:MM:SS' as
// the boundary's 'HH:mm', while the percentage stays the exact decimal spelling the column keeps.
func ToRateResponse(row RateRow) (contract.CompensationRateResponse, error) {
	timeFrom, err := boundaryTime(row.TimeFrom)
	if err != nil {
		return contract.CompensationRateResponse{}, err
	}
	timeTo, err := boundaryTime(row.TimeTo)
	if err != nil {
		return contract.CompensationRateResponse{}, err
	}

	return contract.CompensationRateResponse{
		ID:              row.ID,
		RateCategory:    row.RateCategory,
		OvertimeDayType: row.OvertimeDayType,
		Label:           row.Label,
		TimeFrom:        timeFrom,
		TimeTo:          timeTo,
		Percentage:      row.Percentage,
	}, nil
}

func boundaryTime(value *string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	boundary, err := domain.BoundarySlot(*value)
	if err != nil {
		return nil, err
	}

	return &boundary, nil
}

// RateCreator is the create port.
type RateCreator interface {
	FindByCategoryAndOvertimeDayType(category, overtimeDayType string) ([]RateRow, error)
	Create(values RateColumns) (*RateRow, error)
}

// RateDeleter is the delete port.
type RateDeleter interface {
	FindById(id int) (*RateRow, error)
	DeleteById(id int) (bool, error)
}

// RateUpdater is the update port.
type RateUpdater interface {
	FindById(id int) (*RateRow, error)
	Update(id int, label, percentage string) (bool, error)
}

// CompensationRateRepository is everything the four rate operations need.
type CompensationRateRepository interface {
	RateCreator
	RateDeleter
	RateUpdater
	Pager[RateRow]
}

// CreateCompensationRate validates the input, refuses a duplicate slot and writes an
// OVERTIME_ALLOWANCE row. The duplicate lookup compares time values, so '18:00' collides with
// the column's '18:00:00'; the unique index is guarded as well so a race answers the same refusal.
func CreateCompensationRate(rates RateCreator) func(domain.RateInput) (contract.CompensationRateResponse, error) {
	return func(input domain.RateInput) (contract.CompensationRateResponse, error) {
		validated, err := domain.ValidateRateInput(input)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}

		existing, err := rates.FindByCategoryAndOvertimeDayType(
			domain.CreatedRateCategory,
			validated.OvertimeDayType,
		)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}

		refuseDuplicate := func() error {
			appErr, err := domain.DuplicateRateError(
				validated.OvertimeDayType,
				validated.TimeFrom,
				validated.TimeTo,
			)
			if err != nil {
				return err
			}

			return appErr
		}

		for _, row := range existing {
			same, err := domain.IsSameSlot(row.TimeFrom, row.TimeTo, validated.TimeFrom, validated.TimeTo)
			if err != nil {
				return contract.CompensationRateResponse{}, err
			}
			if same {
				return contract.CompensationRateResponse{}, refuseDuplicate()
			}
		}

		storedFrom, err := domain.StoredSlot(validated.TimeFrom)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}
		storedTo, err := domain.StoredSlot(validated.TimeTo)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}

		values := RateColumns{
			RateCategory:    domain.CreatedRateCategory,
			OvertimeDayType: &validated.OvertimeDayType,
			Label:           validated.Label,
			TimeFrom:        &storedFrom,
			TimeTo:          &storedTo,
			Percentage:      validated.Percentage,
		}

		created, err := rates.Create(values)
		if err != nil {
			if isUniqueViolation(err) {
				return contract.CompensationRateResponse{}, refuseDuplicate()
			}

			return contract.CompensationRateResponse{}, err
		}
		if created == nil {
			return contract.CompensationRateResponse{}, fmt.Errorf("created compensation rate was not returned")
		}

		return ToRateResponse(*created)
	}
}

// isUniqueViolation recognises the table's unique index refusal: SQLite names either the table's
// columns or the index itself, and both carry the table's name.
func isUniqueViolation(err error) bool {
	message := err.Error()

	return strings.Contains(message, "UNIQUE constraint failed") &&
		strings.Contains(message, "compensation_rate")
}

// UpdateCompensationRate writes the label and percentage. The percentage rule runs before the row
// lookup: an invalid payload on a table with no such row answers the field rule, not the missing
// rate.
func UpdateCompensationRate(rates RateUpdater) func(RateEdit) (contract.CompensationRateResponse, error) {
	return func(input RateEdit) (contract.CompensationRateResponse, error) {
		percentage, err := domain.ValidateRatePercentage(input.Percentage)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}

		existing, err := rates.FindById(input.ID)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}
		if existing == nil {
			return contract.CompensationRateResponse{}, domain.NewCompensationRateNotFoundError(
				fmt.Sprintf("Rate not found: %d", input.ID),
			)
		}

		if _, err := rates.Update(existing.ID, input.Label, percentage); err != nil {
			return contract.CompensationRateResponse{}, err
		}

		saved, err := rates.FindById(existing.ID)
		if err != nil {
			return contract.CompensationRateResponse{}, err
		}
		if saved == nil {
			return contract.CompensationRateResponse{}, fmt.Errorf(
				"compensation rate %d is missing right after it was updated",
				existing.ID,
			)
		}

		return ToRateResponse(*saved)
	}
}

// DeleteCompensationRate removes an OVERTIME_ALLOWANCE row. The three base rates are protected by
// id and refused; a row that does not exist answers the not-found code the update uses.
func DeleteCompensationRate(rates RateDeleter) func(int) error {
	return func(id int) error {
		rate, err := rates.FindById(id)
		if err != nil {
			return err
		}
		if rate == nil {
			return domain.NewCompensationRateNotFoundError(fmt.Sprintf("Rate not found: %d", id))
		}
		if rate.RateCategory != domain.CreatedRateCategory {
			return domain.NewProtectedCompensationRateError(rate.ID)
		}

		_, err = rates.DeleteById(rate.ID)

		return err
	}
}

// RateSortableFields is the sortable-field whitelist; anything else is refused by pagination.
var RateSortableFields = []string{
	"id",
	"rateCategory",
	"overtimeDayType",
	"label",
	"timeFrom",
	"timeTo",
	"percentage",
}

// RateDefaultSort is the seed's order: base rates first.
var RateDefaultSort = []SortOrder{{Field: "id", Direction: SortAscending}}

// ListCompensationRates answers one page of the rate table. Unlike the period list, it appends no
// id tie-breaker: a fixture that wants a stable order names its second key.
func ListCompensationRates(rates Pager[RateRow]) func(contract.PageQuery) (contract.CompensationRateList, error) {
	return func(input contract.PageQuery) (contract.CompensationRateList, error) {
		request, err := ToPageRequest(input, PaginationRules{
			SortableFields: RateSortableFields,
			DefaultSort:    RateDefaultSort,
		})
		if err != nil {
			return contract.CompensationRateList{}, err
		}

		page, err := ReadPage(rates, request)
		if err != nil {
			return contract.CompensationRateList{}, err
		}

		content := make([]contract.CompensationRateResponse, len(page.Rows))
		for index, row := range page.Rows {
			response, err := ToRateResponse(row)
			if err != nil {
				return contract.CompensationRateList{}, err
			}
			content[index] = response
		}

		return contract.CompensationRateList{
			Content:       content,
			Page:          page.Page,
			Size:          page.Size,
			TotalElements: page.TotalElements,
			TotalPages:    page.TotalPages,
		}, nil
	}
}
