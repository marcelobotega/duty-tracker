package usecase

import (
	"sort"
	"strings"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// Pagination defaults and bounds shared by every paginated list.
const (
	DefaultPage = 0
	DefaultSize = 20
	MaxSize     = 100
)

// SortDirection is the order a sort field is read in.
type SortDirection string

const (
	SortAscending  SortDirection = "ASC"
	SortDescending SortDirection = "DESC"
)

// SortOrder is one field and its direction in a page request.
type SortOrder struct {
	Field     string
	Direction SortDirection
}

// PageRequest is the page a use case asks the store for: zero-based, and always with its sorts
// resolved.
type PageRequest struct {
	Page  int
	Size  int
	Sorts []SortOrder
}

// Pager is a table that can answer one page of itself and count all of itself.
type Pager[Row any] interface {
	FindPage(limit, offset int, sorts []SortOrder) ([]Row, error)
	Count() (int, error)
}

// PagedRows is one page of rows plus the computed pagination metadata.
type PagedRows[Row any] struct {
	Rows          []Row
	Page          int
	Size          int
	TotalElements int
	TotalPages    int
}

// ReadPage reads the requested page from the table and calculates its metadata. TotalPages is 0
// for an empty table rather than 1.
func ReadPage[Row any](pager Pager[Row], request PageRequest) (PagedRows[Row], error) {
	totalElements, err := pager.Count()
	if err != nil {
		return PagedRows[Row]{}, err
	}

	rows, err := pager.FindPage(request.Size, request.Page*request.Size, request.Sorts)
	if err != nil {
		return PagedRows[Row]{}, err
	}

	return PagedRows[Row]{
		Rows:          rows,
		Page:          request.Page,
		Size:          request.Size,
		TotalElements: totalElements,
		TotalPages:    (totalElements + request.Size - 1) / request.Size,
	}, nil
}

// PaginationRules names the fields a list may sort on and the order when it names no sort.
type PaginationRules struct {
	SortableFields []string
	DefaultSort    []SortOrder
}

// ToPageRequest turns a wire page query into the page the store is asked for. The numeric bounds
// are checked defensively too, so invalid values cannot page from a negative offset, and the sort
// whitelist is enforced here rather than silently ignored.
func ToPageRequest(query contract.PageQuery, rules PaginationRules) (PageRequest, error) {
	page := DefaultPage
	if query.Page != nil {
		page = *query.Page
	}

	size := DefaultSize
	if query.Size != nil {
		size = *query.Size
	}

	if page < 0 {
		return PageRequest{}, domain.NewInvalidPaginationError("Page index must be zero or positive.")
	}

	if size < 1 {
		return PageRequest{}, domain.NewInvalidPaginationError("Page size must be at least 1.")
	}

	if size > MaxSize {
		return PageRequest{}, domain.NewInvalidPaginationError("Page size must not exceed 100.")
	}

	var orders []SortOrder
	if query.Sort == nil || strings.TrimSpace(*query.Sort) == "" {
		orders = append([]SortOrder(nil), rules.DefaultSort...)
	} else {
		parsed, err := parseSort(*query.Sort, rules.SortableFields)
		if err != nil {
			return PageRequest{}, err
		}
		orders = parsed
	}

	return PageRequest{Page: page, Size: size, Sorts: orders}, nil
}

// WithIDTieBreaker appends id ascending unless the request already sorts by id. A page sorted on a
// column with ties has no defined order without one, so two periods of the same length must not
// swap places between requests.
func WithIDTieBreaker(request PageRequest) PageRequest {
	for _, order := range request.Sorts {
		if order.Field == "id" {
			return request
		}
	}

	sorts := make([]SortOrder, 0, len(request.Sorts)+1)
	sorts = append(sorts, request.Sorts...)
	sorts = append(sorts, SortOrder{Field: "id", Direction: SortAscending})

	return PageRequest{Page: request.Page, Size: request.Size, Sorts: sorts}
}

// parseSort parses `field`, `-field`, `field,asc|desc` and semicolon-separated specifications.
func parseSort(sortText string, sortableFields []string) ([]SortOrder, error) {
	specs := strings.Split(sortText, ";")
	orders := make([]SortOrder, 0, len(specs))

	// Keep a trailing empty spec: it is an error rather than a spec that is quietly dropped, so
	// `sort=id;` is refused, not read as `id`.
	for _, spec := range specs {
		token := strings.TrimSpace(spec)

		if token == "" {
			return nil, domain.NewInvalidPaginationError(
				"Invalid sort specification: empty sort field is not allowed.",
			)
		}

		order, err := parseSortToken(token, sortableFields)
		if err != nil {
			return nil, err
		}
		orders = append(orders, order)
	}

	return orders, nil
}

func parseSortToken(token string, sortableFields []string) (SortOrder, error) {
	direction := SortAscending
	field := token

	if strings.HasPrefix(token, "-") {
		// Checked before the comma: `-field,desc` is the field `field,desc`, which is not in the
		// whitelist.
		direction = SortDescending
		field = strings.TrimSpace(token[1:])
	} else if strings.Contains(token, ",") {
		parts := strings.Split(token, ",")

		if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) == "" {
			return SortOrder{}, domain.NewInvalidPaginationError(
				"Invalid sort specification '" + token + "'. Use 'field', '-field', or 'field,asc|desc'.",
			)
		}

		field = strings.TrimSpace(parts[0])
		parsedDirection, err := parseDirection(strings.TrimSpace(parts[1]))
		if err != nil {
			return SortOrder{}, err
		}
		direction = parsedDirection
	}

	if !containsField(sortableFields, field) {
		return SortOrder{}, domain.NewInvalidPaginationError(
			"Unknown sort field '" + field + "'. Allowed fields: " + allowedFields(sortableFields) + ".",
		)
	}

	return SortOrder{Field: field, Direction: direction}, nil
}

func parseDirection(raw string) (SortDirection, error) {
	direction := strings.ToLower(raw)

	if direction != "asc" && direction != "desc" {
		return "", domain.NewInvalidPaginationError(
			"Invalid sort direction '" + raw + "'. Use 'asc' or 'desc'.",
		)
	}

	if direction == "desc" {
		return SortDescending, nil
	}

	return SortAscending, nil
}

func containsField(fields []string, field string) bool {
	for _, candidate := range fields {
		if candidate == field {
			return true
		}
	}

	return false
}

// allowedFields formats the whitelist as the message spells it: sorted, with brackets.
func allowedFields(sortableFields []string) string {
	sorted := append([]string(nil), sortableFields...)
	sort.Strings(sorted)

	return "[" + strings.Join(sorted, ", ") + "]"
}
