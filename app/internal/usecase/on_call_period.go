package usecase

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// PeriodRow is one on_call_period row in the strings the store keeps.
type PeriodRow struct {
	ID                   int
	StartDateTime        string
	EndDateTime          string
	CreatedAt            string
	FeedKey              string // Empty when the period is not imported.
	LastFedStartDateTime string // Empty when the period is not imported.
	LastFedEndDateTime   string // Empty when the period is not imported.
}

// PeriodColumns is everything a create writes; the id is the database's.
type PeriodColumns struct {
	StartDateTime        string
	EndDateTime          string
	CreatedAt            string
	FeedKey              string // Empty when the period is not imported.
	LastFedStartDateTime string // Empty when the period is not imported.
	LastFedEndDateTime   string // Empty when the period is not imported.
}

// DismissedOccurrences remembers imported occurrences the user deleted locally.
type DismissedOccurrences interface {
	Dismiss(feedKey, dismissedAt string) error
	IsDismissed(feedKey string) (bool, error)
}

// PeriodEdits is the editable range of a period; CreatedAt is the row's own history.
type PeriodEdits struct {
	StartDateTime string
	EndDateTime   string
}

// NewOnCallPeriod is the create request after the boundary checked its text formats.
type NewOnCallPeriod struct {
	StartDateTime string
	EndDateTime   string
}

// OnCallPeriodUpdate is the update request after the boundary checked its text formats.
type OnCallPeriodUpdate struct {
	ID            int
	StartDateTime string
	EndDateTime   string
}

// PeriodFinder finds one period by id.
type PeriodFinder interface {
	FindById(id int) (*PeriodRow, error)
}

// PeriodCreator writes a new period and answers whether another one overlaps the range.
type PeriodCreator interface {
	Create(values PeriodColumns) (*PeriodRow, error)
	ExistsOverlapping(start, end string, excludeID *int) (bool, error)
}

// PeriodUpdater rewrites a period's range and answers whether another one overlaps it.
type PeriodUpdater interface {
	FindById(id int) (*PeriodRow, error)
	Update(id int, edits PeriodEdits) (bool, error)
	ExistsOverlapping(start, end string, excludeID *int) (bool, error)
}

// PeriodDeleter finds a period before removing it; its holidays and incidents cascade.
type PeriodDeleter interface {
	FindById(id int) (*PeriodRow, error)
	DeleteById(id int) (bool, error)
	// DeleteWithDismissal writes the feed-key dismissal with the delete; feedKey is empty for a hand-made period.
	DeleteWithDismissal(id int, feedKey, dismissedAt string) (bool, error)
}

// PeriodLister reads every period, for the current-period question.
type PeriodLister interface {
	FindAll() ([]PeriodRow, error)
}

// PeriodRepository is everything the period operations need from the store.
type PeriodRepository interface {
	PeriodCreator
	PeriodUpdater
	PeriodFinder
	PeriodDeleter
	PeriodLister
	Pager[PeriodRow]
}

// PageHolidayReader reads the holidays of several periods in one query.
type PageHolidayReader interface {
	FindByPeriodIds(periodIDs []int) ([]HolidayRow, error)
}

// UpdateHolidayStore reads a period's holidays and prunes the ones outside a new range.
type UpdateHolidayStore interface {
	HolidayReader
	DeleteOutOfRange(periodID int, startDate, endDate string) error
}

// PeriodHolidayRepository is everything the period operations need from the holiday table.
type PeriodHolidayRepository interface {
	HolidayReader
	PageHolidayReader
	UpdateHolidayStore
	HolidayReplacer
}

// TransactionRunner runs work in one transaction, rolling back when it returns an error.
type TransactionRunner interface {
	Transaction(work func() error) error
}

// ToPeriodResponse maps a stored period and its holidays to the wire shape. The timestamps go
// through FormatAPITimestamp because the API writes seconds that the store does not keep.
func ToPeriodResponse(period PeriodRow, holidays []HolidayRow) (contract.OnCallPeriodResponse, error) {
	startDateTime, err := domain.FormatAPITimestamp(period.StartDateTime)
	if err != nil {
		return contract.OnCallPeriodResponse{}, err
	}
	endDateTime, err := domain.FormatAPITimestamp(period.EndDateTime)
	if err != nil {
		return contract.OnCallPeriodResponse{}, err
	}
	createdAt, err := domain.FormatAPITimestamp(period.CreatedAt)
	if err != nil {
		return contract.OnCallPeriodResponse{}, err
	}

	responses := make([]contract.Holiday, len(holidays))
	for index, holiday := range holidays {
		responses[index] = ToHolidayResponse(holiday)
	}

	return contract.OnCallPeriodResponse{
		ID:            period.ID,
		StartDateTime: startDateTime,
		EndDateTime:   endDateTime,
		Holidays:      responses,
		CreatedAt:     createdAt,
		Imported:      period.FeedKey != "",
	}, nil
}

// GetOnCallPeriod answers the period with its holidays, or refuses with ON_CALL_PERIOD_MISSING.
func GetOnCallPeriod(periods PeriodFinder, holidays HolidayReader) func(int) (contract.OnCallPeriodResponse, error) {
	return func(id int) (contract.OnCallPeriodResponse, error) {
		period, err := periods.FindById(id)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		if period == nil {
			return contract.OnCallPeriodResponse{}, domain.NewOnCallPeriodNotFoundError(id)
		}

		rows, err := holidays.FindByPeriodId(period.ID)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		return ToPeriodResponse(*period, rows)
	}
}

// CreateOnCallPeriod validates the range, refuses an overlap, then stamps and stores it. The
// response carries an empty holiday list: a newly created period has none.
func CreateOnCallPeriod(periods PeriodCreator, clock domain.Clock) func(NewOnCallPeriod) (contract.OnCallPeriodResponse, error) {
	return func(input NewOnCallPeriod) (contract.OnCallPeriodResponse, error) {
		start, err := domain.ParseLocalDateTime(input.StartDateTime)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		end, err := domain.ParseLocalDateTime(input.EndDateTime)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		if err := domain.ValidateOnCallPeriod(start, end); err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		overlapping, err := periods.ExistsOverlapping(input.StartDateTime, input.EndDateTime, nil)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		if overlapping {
			return contract.OnCallPeriodResponse{}, domain.NewOnCallPeriodOverlapError()
		}

		created, err := periods.Create(PeriodColumns{
			StartDateTime: domain.FormatLocalDateTime(start),
			EndDateTime:   domain.FormatLocalDateTime(end),
			CreatedAt:     domain.FormatLocalDateTime(clock.Now()),
		})
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		if created == nil {
			return contract.OnCallPeriodResponse{}, fmt.Errorf("created on-call period was not returned")
		}

		return ToPeriodResponse(*created, []HolidayRow{})
	}
}

// DeleteOnCallPeriod removes the period if it exists. Repeating a delete is not an error: already
// deleted and deleted are the same outcome.
func DeleteOnCallPeriod(periods PeriodDeleter, clock domain.Clock) func(int) error {
	return func(id int) error {
		period, err := periods.FindById(id)
		if err != nil || period == nil {
			return err
		}

		_, err = periods.DeleteWithDismissal(id, period.FeedKey, domain.FormatLocalDateTime(clock.Now()))
		return err
	}
}

// PeriodSortableFields is the sortable-field whitelist; anything else is refused by pagination.
var PeriodSortableFields = []string{"id", "startDateTime", "endDateTime", "createdAt"}

// PeriodDefaultSort is the default order: newest period first.
var PeriodDefaultSort = []SortOrder{{Field: "startDateTime", Direction: SortDescending}}

// ListOnCallPeriods applies the id tie-breaker and attaches the page's holidays grouped from one
// query over the whole page.
func ListOnCallPeriods(
	periods Pager[PeriodRow],
	holidays PageHolidayReader,
) func(contract.PageQuery) (contract.OnCallPeriodList, error) {
	return func(input contract.PageQuery) (contract.OnCallPeriodList, error) {
		request, err := ToPageRequest(input, PaginationRules{
			SortableFields: PeriodSortableFields,
			DefaultSort:    PeriodDefaultSort,
		})
		if err != nil {
			return contract.OnCallPeriodList{}, err
		}
		request = WithIDTieBreaker(request)

		page, err := ReadPage(periods, request)
		if err != nil {
			return contract.OnCallPeriodList{}, err
		}

		var holidayRows []HolidayRow
		if len(page.Rows) > 0 {
			periodIDs := make([]int, len(page.Rows))
			for index, row := range page.Rows {
				periodIDs[index] = row.ID
			}
			holidayRows, err = holidays.FindByPeriodIds(periodIDs)
			if err != nil {
				return contract.OnCallPeriodList{}, err
			}
		}

		byPeriod := groupHolidaysByPeriod(holidayRows)
		content := make([]contract.OnCallPeriodResponse, len(page.Rows))
		for index, row := range page.Rows {
			response, err := ToPeriodResponse(row, byPeriod[row.ID])
			if err != nil {
				return contract.OnCallPeriodList{}, err
			}
			content[index] = response
		}

		return contract.OnCallPeriodList{
			Content:       content,
			Page:          page.Page,
			Size:          page.Size,
			TotalElements: page.TotalElements,
			TotalPages:    page.TotalPages,
		}, nil
	}
}

func groupHolidaysByPeriod(rows []HolidayRow) map[int][]HolidayRow {
	grouped := make(map[int][]HolidayRow)
	for _, row := range rows {
		grouped[row.OnCallPeriodID] = append(grouped[row.OnCallPeriodID], HolidayRow{
			ID:             row.ID,
			OnCallPeriodID: row.OnCallPeriodID,
			Date:           row.Date,
			Name:           row.Name,
		})
	}

	return grouped
}

// UpdateOnCallPeriod validates the range and asks about overlap before looking the row up, then
// rewrites the range and prunes holidays outside it inside one transaction.
func UpdateOnCallPeriod(
	periods PeriodUpdater,
	holidays UpdateHolidayStore,
	transactions TransactionRunner,
) func(OnCallPeriodUpdate) (contract.OnCallPeriodResponse, error) {
	return func(input OnCallPeriodUpdate) (contract.OnCallPeriodResponse, error) {
		start, err := domain.ParseLocalDateTime(input.StartDateTime)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		end, err := domain.ParseLocalDateTime(input.EndDateTime)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		if err := domain.ValidateOnCallPeriod(start, end); err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		overlapping, err := periods.ExistsOverlapping(input.StartDateTime, input.EndDateTime, &input.ID)
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}
		if overlapping {
			return contract.OnCallPeriodResponse{}, domain.NewOnCallPeriodOverlapError()
		}

		var response contract.OnCallPeriodResponse
		err = transactions.Transaction(func() error {
			existing, err := periods.FindById(input.ID)
			if err != nil {
				return err
			}
			if existing == nil {
				return domain.NewOnCallPeriodNotFoundError(input.ID)
			}

			if _, err := periods.Update(existing.ID, PeriodEdits{
				StartDateTime: domain.FormatLocalDateTime(start),
				EndDateTime:   domain.FormatLocalDateTime(end),
			}); err != nil {
				return err
			}

			saved, err := periods.FindById(existing.ID)
			if err != nil {
				return err
			}
			if saved == nil {
				return fmt.Errorf("on-call period %d is missing right after it was updated", existing.ID)
			}

			if err := holidays.DeleteOutOfRange(
				saved.ID,
				domain.FormatLocalDate(start.Date),
				domain.FormatLocalDate(end.Date),
			); err != nil {
				return err
			}

			rows, err := holidays.FindByPeriodId(saved.ID)
			if err != nil {
				return err
			}

			response, err = ToPeriodResponse(*saved, rows)

			return err
		})
		if err != nil {
			return contract.OnCallPeriodResponse{}, err
		}

		return response, nil
	}
}

// OnCallStatus is the tray's current-period classification.
type OnCallStatus string

const (
	OnCallStatusActive    OnCallStatus = "active"
	OnCallStatusScheduled OnCallStatus = "scheduled"
	OnCallStatusNone      OnCallStatus = "none"
)

// CurrentOnCall is the period in progress or the next one, or none.
type CurrentOnCall struct {
	Status OnCallStatus
	Period *PeriodRow
}

// ReadCurrentOnCall answers the tray's current-period question: the period the handover is in, or
// the next one, or none. The range is half-open: at the handover the next period is active.
func ReadCurrentOnCall(periods PeriodLister, clock domain.Clock) func() (CurrentOnCall, error) {
	return func() (CurrentOnCall, error) {
		rows, err := periods.FindAll()
		if err != nil {
			return CurrentOnCall{}, err
		}

		now := clock.Now()
		var active *PeriodRow
		var activeStart domain.LocalDateTime
		var next *PeriodRow
		var nextStart domain.LocalDateTime

		for index := range rows {
			period := rows[index]
			start, err := domain.ParseLocalDateTime(period.StartDateTime)
			if err != nil {
				return CurrentOnCall{}, err
			}
			end, err := domain.ParseLocalDateTime(period.EndDateTime)
			if err != nil {
				return CurrentOnCall{}, err
			}

			if domain.CompareLocalDateTimes(start, now) <= 0 &&
				domain.CompareLocalDateTimes(now, end) < 0 {
				if active == nil || domain.CompareLocalDateTimes(start, activeStart) < 0 {
					copy := period
					active = &copy
					activeStart = start
				}
			} else if domain.CompareLocalDateTimes(start, now) > 0 &&
				(next == nil || domain.CompareLocalDateTimes(start, nextStart) < 0) {
				copy := period
				next = &copy
				nextStart = start
			}
		}

		if active != nil {
			return CurrentOnCall{Status: OnCallStatusActive, Period: active}, nil
		}
		if next != nil {
			return CurrentOnCall{Status: OnCallStatusScheduled, Period: next}, nil
		}

		return CurrentOnCall{Status: OnCallStatusNone}, nil
	}
}
