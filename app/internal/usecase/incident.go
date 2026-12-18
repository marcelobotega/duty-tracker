package usecase

import (
	"fmt"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// IncidentRow is one incident row in the strings the store keeps.
type IncidentRow struct {
	ID             int
	OnCallPeriodID int
	Name           string
	StartDateTime  string
	EndDateTime    string
	CreatedAt      string
}

// IncidentColumns is everything a create writes; the id is the database's.
type IncidentColumns struct {
	OnCallPeriodID int
	Name           string
	StartDateTime  string
	EndDateTime    string
	CreatedAt      string
}

// IncidentEdits is everything an update may write; the period and creation time stay put.
type IncidentEdits struct {
	Name          string
	StartDateTime string
	EndDateTime   string
}

// NewIncident is the log request after the boundary checked its text formats.
type NewIncident struct {
	OnCallPeriodID int
	Name           string
	StartDateTime  string
	EndDateTime    string
}

// IncidentUpdate is the update request after the boundary checked its text formats.
type IncidentUpdate struct {
	ID            int
	Name          string
	StartDateTime string
	EndDateTime   string
}

// IncidentPage is one page of incidents, narrowed to a period when OnCallPeriodID is non-nil.
type IncidentPage struct {
	Limit          int
	Offset         int
	Sorts          []SortOrder
	OnCallPeriodID *int
}

// IncidentLogger writes a new incident and answers whether another one overlaps the range.
type IncidentLogger interface {
	Create(values IncidentColumns) (*IncidentRow, error)
	ExistsOverlapping(onCallPeriodID int, start, end string, excludeID *int) (bool, error)
}

// IncidentUpdater rewrites an incident's editable values and answers whether another overlaps.
type IncidentUpdater interface {
	FindById(id int) (*IncidentRow, error)
	Update(id int, edits IncidentEdits) (bool, error)
	ExistsOverlapping(onCallPeriodID int, start, end string, excludeID *int) (bool, error)
}

// IncidentFinder finds one incident by id.
type IncidentFinder interface {
	FindById(id int) (*IncidentRow, error)
}

// IncidentDeleter removes an incident.
type IncidentDeleter interface {
	FindById(id int) (*IncidentRow, error)
	DeleteById(id int) (bool, error)
}

// IncidentPageReader reads one page of incidents and its matching total.
type IncidentPageReader interface {
	FindPage(page IncidentPage) ([]IncidentRow, error)
	Count(onCallPeriodID *int) (int, error)
}

// IncidentRepository is everything the incident CRUD operations need from the store.
type IncidentRepository interface {
	IncidentLogger
	IncidentUpdater
	IncidentDeleter
	IncidentPageReader
}

// ToIncidentResponse maps a stored row to the wire shape: the store keeps minutes and the API
// writes seconds.
func ToIncidentResponse(incident IncidentRow) (contract.IncidentResponse, error) {
	startDateTime, err := domain.FormatAPITimestamp(incident.StartDateTime)
	if err != nil {
		return contract.IncidentResponse{}, err
	}
	endDateTime, err := domain.FormatAPITimestamp(incident.EndDateTime)
	if err != nil {
		return contract.IncidentResponse{}, err
	}
	createdAt, err := domain.FormatAPITimestamp(incident.CreatedAt)
	if err != nil {
		return contract.IncidentResponse{}, err
	}

	return contract.IncidentResponse{
		ID:             incident.ID,
		OnCallPeriodID: incident.OnCallPeriodID,
		Name:           incident.Name,
		StartDateTime:  startDateTime,
		EndDateTime:    endDateTime,
		CreatedAt:      createdAt,
	}, nil
}

// LogIncident checks, in order: the period id, the incident's own values, the period lookup, the
// window inside it, then the overlap question. A blank name on a missing period answers the field
// rule, and a window outside its period is refused before any overlap query runs.
func LogIncident(
	periods PeriodFinder,
	incidents IncidentLogger,
	clock domain.Clock,
) func(NewIncident) (contract.IncidentResponse, error) {
	return func(input NewIncident) (contract.IncidentResponse, error) {
		if input.OnCallPeriodID <= 0 {
			return contract.IncidentResponse{}, domain.NewInvalidIncidentError(
				"onCallPeriodId must be a positive number",
			)
		}

		now := clock.Now()
		start, err := domain.ParseLocalDateTime(input.StartDateTime)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		end, err := domain.ParseLocalDateTime(input.EndDateTime)
		if err != nil {
			return contract.IncidentResponse{}, err
		}

		if err := domain.ValidateIncidentFields(domain.IncidentWindow{
			Name:          input.Name,
			StartDateTime: start,
			EndDateTime:   end,
		}); err != nil {
			return contract.IncidentResponse{}, err
		}

		period, window, err := findIncidentPeriod(periods, input.OnCallPeriodID, "Period not found")
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		_ = period

		if err := domain.ValidateIncidentWindow(start, end, window); err != nil {
			return contract.IncidentResponse{}, err
		}

		overlapping, err := incidents.ExistsOverlapping(
			input.OnCallPeriodID,
			input.StartDateTime,
			input.EndDateTime,
			nil,
		)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if overlapping {
			return contract.IncidentResponse{}, domain.NewIncidentOverlapError()
		}

		created, err := incidents.Create(IncidentColumns{
			OnCallPeriodID: input.OnCallPeriodID,
			Name:           input.Name,
			StartDateTime:  domain.FormatLocalDateTime(start),
			EndDateTime:    domain.FormatLocalDateTime(end),
			CreatedAt:      domain.FormatLocalDateTime(now),
		})
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if created == nil {
			return contract.IncidentResponse{}, fmt.Errorf("created incident was not returned")
		}

		return ToIncidentResponse(*created)
	}
}

// findIncidentPeriod reads the period an incident belongs to and parses its stored window.
func findIncidentPeriod(
	periods PeriodFinder,
	periodID int,
	missingMessage string,
) (*PeriodRow, domain.PeriodWindow, error) {
	period, err := periods.FindById(periodID)
	if err != nil {
		return nil, domain.PeriodWindow{}, err
	}
	if period == nil {
		return nil, domain.PeriodWindow{}, domain.NewInvalidIncidentError(missingMessage)
	}

	start, err := domain.ParseLocalDateTime(period.StartDateTime)
	if err != nil {
		return nil, domain.PeriodWindow{}, err
	}
	end, err := domain.ParseLocalDateTime(period.EndDateTime)
	if err != nil {
		return nil, domain.PeriodWindow{}, err
	}

	return period, domain.PeriodWindow{StartDateTime: start, EndDateTime: end}, nil
}

// GetIncident requires a positive id before looking the row up, so an id of 0 is a field refusal
// rather than a missing-row answer.
func GetIncident(incidents IncidentFinder) func(contract.IncidentRequest) (contract.IncidentResponse, error) {
	return func(input contract.IncidentRequest) (contract.IncidentResponse, error) {
		if err := domain.RequirePositiveIncidentID(input.ID); err != nil {
			return contract.IncidentResponse{}, err
		}

		incident, err := incidents.FindById(input.ID)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if incident == nil {
			return contract.IncidentResponse{}, domain.NewIncidentNotFoundError(input.ID)
		}

		return ToIncidentResponse(*incident)
	}
}

// IncidentSortableFields is the sortable-field whitelist; anything else is refused by pagination.
var IncidentSortableFields = []string{
	"id",
	"onCallPeriodId",
	"name",
	"startDateTime",
	"endDateTime",
	"createdAt",
}

// IncidentDefaultSort is the default order: earliest incident first. Unlike the period list there
// is deliberately no id tie-breaker, matching the existing list ordering.
var IncidentDefaultSort = []SortOrder{{Field: "startDateTime", Direction: SortAscending}}

// ListIncidents applies the period filter to both the page and its total, reading each from the
// same filtered set.
func ListIncidents(
	incidents IncidentPageReader,
) func(contract.IncidentListQuery) (contract.IncidentList, error) {
	return func(input contract.IncidentListQuery) (contract.IncidentList, error) {
		request, err := ToPageRequest(contract.PageQuery{
			Page: input.Page,
			Size: input.Size,
			Sort: input.Sort,
		}, PaginationRules{
			SortableFields: IncidentSortableFields,
			DefaultSort:    IncidentDefaultSort,
		})
		if err != nil {
			return contract.IncidentList{}, err
		}

		pager := &incidentPagePager{
			reader:         incidents,
			onCallPeriodID: input.OnCallPeriodID,
		}
		page, err := ReadPage(pager, request)
		if err != nil {
			return contract.IncidentList{}, err
		}

		content := make([]contract.IncidentResponse, len(page.Rows))
		for index, row := range page.Rows {
			response, err := ToIncidentResponse(row)
			if err != nil {
				return contract.IncidentList{}, err
			}
			content[index] = response
		}

		return contract.IncidentList{
			Content:       content,
			Page:          page.Page,
			Size:          page.Size,
			TotalElements: page.TotalElements,
			TotalPages:    page.TotalPages,
		}, nil
	}
}

type incidentPagePager struct {
	reader         IncidentPageReader
	onCallPeriodID *int
}

func (p *incidentPagePager) FindPage(limit, offset int, sorts []SortOrder) ([]IncidentRow, error) {
	return p.reader.FindPage(IncidentPage{
		Limit:          limit,
		Offset:         offset,
		Sorts:          sorts,
		OnCallPeriodID: p.onCallPeriodID,
	})
}

func (p *incidentPagePager) Count() (int, error) {
	return p.reader.Count(p.onCallPeriodID)
}

// UpdateIncident checks, in order: the id, the row it names, the values, the period that row
// belongs to, the window inside it, then overlap with the row itself excluded.
func UpdateIncident(
	incidents IncidentUpdater,
	periods PeriodFinder,
) func(IncidentUpdate) (contract.IncidentResponse, error) {
	return func(input IncidentUpdate) (contract.IncidentResponse, error) {
		if err := domain.RequirePositiveIncidentID(input.ID); err != nil {
			return contract.IncidentResponse{}, err
		}

		existing, err := incidents.FindById(input.ID)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if existing == nil {
			return contract.IncidentResponse{}, domain.NewIncidentNotFoundError(input.ID)
		}

		start, err := domain.ParseLocalDateTime(input.StartDateTime)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		end, err := domain.ParseLocalDateTime(input.EndDateTime)
		if err != nil {
			return contract.IncidentResponse{}, err
		}

		if err := domain.ValidateIncidentFields(domain.IncidentWindow{
			Name:          input.Name,
			StartDateTime: start,
			EndDateTime:   end,
		}); err != nil {
			return contract.IncidentResponse{}, err
		}

		_, window, err := findIncidentPeriod(periods, existing.OnCallPeriodID, "On-call period not found")
		if err != nil {
			return contract.IncidentResponse{}, err
		}

		if err := domain.ValidateIncidentWindow(start, end, window); err != nil {
			return contract.IncidentResponse{}, err
		}

		overlapping, err := incidents.ExistsOverlapping(
			existing.OnCallPeriodID,
			input.StartDateTime,
			input.EndDateTime,
			&existing.ID,
		)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if overlapping {
			return contract.IncidentResponse{}, domain.NewIncidentOverlapError()
		}

		startDateTime := domain.FormatLocalDateTime(start)
		if keepsStoredText(existing.StartDateTime, input.StartDateTime) {
			startDateTime = existing.StartDateTime
		}
		endDateTime := domain.FormatLocalDateTime(end)
		if keepsStoredText(existing.EndDateTime, input.EndDateTime) {
			endDateTime = existing.EndDateTime
		}

		if _, err := incidents.Update(existing.ID, IncidentEdits{
			Name:          input.Name,
			StartDateTime: startDateTime,
			EndDateTime:   endDateTime,
		}); err != nil {
			return contract.IncidentResponse{}, err
		}

		saved, err := incidents.FindById(existing.ID)
		if err != nil {
			return contract.IncidentResponse{}, err
		}
		if saved == nil {
			return contract.IncidentResponse{}, fmt.Errorf(
				"incident %d is missing right after it was updated",
				existing.ID,
			)
		}

		return ToIncidentResponse(*saved)
	}
}

// keepsStoredText reports whether the requested minute is the stored text's minute, so the stored
// text (including any sub-minute fraction) can stand.
func keepsStoredText(stored, requested string) bool {
	return firstSixteen(stored) == firstSixteen(requested)
}

func firstSixteen(text string) string {
	if len(text) <= 16 {
		return text
	}

	return text[:16]
}

// DeleteIncident checks the id and looks the row up, so a repeated delete answers INCIDENT_MISSING
// rather than the quiet success a repeated period delete gets.
func DeleteIncident(incidents IncidentDeleter) func(contract.IncidentRequest) error {
	return func(input contract.IncidentRequest) error {
		if err := domain.RequirePositiveIncidentID(input.ID); err != nil {
			return err
		}

		if incident, err := incidents.FindById(input.ID); err != nil {
			return err
		} else if incident == nil {
			return domain.NewIncidentNotFoundError(input.ID)
		}

		_, err := incidents.DeleteById(input.ID)

		return err
	}
}
