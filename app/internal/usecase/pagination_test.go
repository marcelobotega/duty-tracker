package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func intValue(value int) *int          { return &value }
func stringValue(value string) *string { return &value }

var paginationRules = PaginationRules{
	SortableFields: []string{"id", "startDateTime", "endDateTime", "createdAt"},
	DefaultSort:    []SortOrder{{Field: "startDateTime", Direction: SortDescending}},
}

func pageRequest(query contract.PageQuery) (PageRequest, error) {
	return ToPageRequest(query, paginationRules)
}

func TestToPageRequest(t *testing.T) {
	t.Run("answers the app defaults when the query names nothing", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		want := PageRequest{Page: DefaultPage, Size: DefaultSize, Sorts: paginationRules.DefaultSort}
		if !reflect.DeepEqual(request, want) {
			t.Errorf("request = %+v, want %+v", request, want)
		}
		if DefaultPage != 0 || DefaultSize != 20 {
			t.Errorf("defaults = %d/%d, want 0/20", DefaultPage, DefaultSize)
		}
	})

	t.Run("applies the default sort when sort is blank", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("   ")})
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(request.Sorts, paginationRules.DefaultSort) {
			t.Errorf("sorts = %+v", request.Sorts)
		}
	})

	t.Run("reads a bare field as ascending", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("id")})
		if err != nil {
			t.Fatal(err)
		}
		want := []SortOrder{{Field: "id", Direction: SortAscending}}
		if !reflect.DeepEqual(request.Sorts, want) {
			t.Errorf("sorts = %+v, want %+v", request.Sorts, want)
		}
	})

	t.Run("reads a leading minus as descending", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("-endDateTime")})
		if err != nil {
			t.Fatal(err)
		}
		want := []SortOrder{{Field: "endDateTime", Direction: SortDescending}}
		if !reflect.DeepEqual(request.Sorts, want) {
			t.Errorf("sorts = %+v, want %+v", request.Sorts, want)
		}
	})

	t.Run("reads the spelled-out direction in either case", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("startDateTime,desc")})
		if err != nil {
			t.Fatal(err)
		}
		want := []SortOrder{{Field: "startDateTime", Direction: SortDescending}}
		if !reflect.DeepEqual(request.Sorts, want) {
			t.Errorf("desc sorts = %+v", request.Sorts)
		}

		request, err = pageRequest(contract.PageQuery{Sort: stringValue("startDateTime, ASC")})
		if err != nil {
			t.Fatal(err)
		}
		want = []SortOrder{{Field: "startDateTime", Direction: SortAscending}}
		if !reflect.DeepEqual(request.Sorts, want) {
			t.Errorf("ASC sorts = %+v", request.Sorts)
		}
	})

	t.Run("reads several specs separated by semicolons, in order", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("createdAt,desc;id")})
		if err != nil {
			t.Fatal(err)
		}
		want := []SortOrder{
			{Field: "createdAt", Direction: SortDescending},
			{Field: "id", Direction: SortAscending},
		}
		if !reflect.DeepEqual(request.Sorts, want) {
			t.Errorf("sorts = %+v", request.Sorts)
		}
	})

	assertInvalidPagination := func(t *testing.T, query contract.PageQuery, want string) {
		t.Helper()
		_, err := pageRequest(query)
		if err == nil {
			t.Fatalf("query %+v accepted, want %q", query, want)
		}
		var appErr *domain.AppError
		if !errors.As(err, &appErr) {
			t.Fatalf("err = %v, want *domain.AppError", err)
		}
		if appErr.Code != "INVALID_PAGINATION" {
			t.Errorf("code = %q, want INVALID_PAGINATION", appErr.Code)
		}
		if appErr.Message != want {
			t.Errorf("message = %q, want %q", appErr.Message, want)
		}
	}

	t.Run("refuses a field that is not in the whitelist, naming the list", func(t *testing.T) {
		assertInvalidPagination(
			t,
			contract.PageQuery{Sort: stringValue("bogus")},
			"Unknown sort field 'bogus'. Allowed fields: [createdAt, endDateTime, id, startDateTime].",
		)
	})

	t.Run("treats everything after a leading minus as the field", func(t *testing.T) {
		assertInvalidPagination(
			t,
			contract.PageQuery{Sort: stringValue("-endDateTime,desc")},
			"Unknown sort field 'endDateTime,desc'. Allowed fields: [createdAt, endDateTime, id, startDateTime].",
		)
	})

	t.Run("refuses a direction that is neither asc nor desc, quoting it as written", func(t *testing.T) {
		assertInvalidPagination(
			t,
			contract.PageQuery{Sort: stringValue("id,UP")},
			"Invalid sort direction 'UP'. Use 'asc' or 'desc'.",
		)
	})

	t.Run("refuses an empty spec, including one a trailing semicolon leaves behind", func(t *testing.T) {
		message := "Invalid sort specification: empty sort field is not allowed."
		assertInvalidPagination(t, contract.PageQuery{Sort: stringValue("id;")}, message)
		assertInvalidPagination(t, contract.PageQuery{Sort: stringValue("id;;endDateTime")}, message)
	})

	t.Run("refuses a comma spec with a missing half", func(t *testing.T) {
		assertInvalidPagination(
			t,
			contract.PageQuery{Sort: stringValue("id,")},
			"Invalid sort specification 'id,'. Use 'field', '-field', or 'field,asc|desc'.",
		)
		assertInvalidPagination(
			t,
			contract.PageQuery{Sort: stringValue(",asc")},
			"Invalid sort specification ',asc'. Use 'field', '-field', or 'field,asc|desc'.",
		)
	})

	t.Run("refuses the numeric bounds the app binding refused", func(t *testing.T) {
		assertInvalidPagination(t, contract.PageQuery{Page: intValue(-1)}, "Page index must be zero or positive.")
		assertInvalidPagination(t, contract.PageQuery{Size: intValue(0)}, "Page size must be at least 1.")
		assertInvalidPagination(t, contract.PageQuery{Size: intValue(MaxSize + 1)}, "Page size must not exceed 100.")
	})
}

func TestWithIDTieBreaker(t *testing.T) {
	t.Run("appends id ascending, so two periods with the same start do not swap places", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{})
		if err != nil {
			t.Fatal(err)
		}
		got := WithIDTieBreaker(request)
		want := PageRequest{
			Page: 0,
			Size: 20,
			Sorts: []SortOrder{
				{Field: "startDateTime", Direction: SortDescending},
				{Field: "id", Direction: SortAscending},
			},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("request = %+v, want %+v", got, want)
		}
	})

	t.Run("leaves a query that already sorts by id alone", func(t *testing.T) {
		request, err := pageRequest(contract.PageQuery{Sort: stringValue("-id")})
		if err != nil {
			t.Fatal(err)
		}
		got := WithIDTieBreaker(request)
		if !reflect.DeepEqual(got, request) {
			t.Errorf("request = %+v, want unchanged %+v", got, request)
		}
	})
}

type slicePager struct {
	rows       []int
	lastLimit  int
	lastOffset int
	lastSorts  []SortOrder
}

func (p *slicePager) Count() (int, error) { return len(p.rows), nil }

func (p *slicePager) FindPage(limit, offset int, sorts []SortOrder) ([]int, error) {
	p.lastLimit = limit
	p.lastOffset = offset
	p.lastSorts = sorts
	if offset >= len(p.rows) {
		return []int{}, nil
	}
	end := offset + limit
	if end > len(p.rows) {
		end = len(p.rows)
	}
	return append([]int(nil), p.rows[offset:end]...), nil
}

func TestReadPage(t *testing.T) {
	pager := &slicePager{rows: []int{1, 2, 3, 4, 5}}

	page, err := ReadPage(pager, PageRequest{Page: 1, Size: 2, Sorts: []SortOrder{{Field: "id", Direction: SortAscending}}})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(page.Rows, []int{3, 4}) {
		t.Errorf("rows = %v, want [3 4]", page.Rows)
	}
	if page.Page != 1 || page.Size != 2 || page.TotalElements != 5 || page.TotalPages != 3 {
		t.Errorf("metadata = %+v", page)
	}
	if pager.lastLimit != 2 || pager.lastOffset != 2 {
		t.Errorf("limit/offset = %d/%d, want 2/2", pager.lastLimit, pager.lastOffset)
	}

	empty, err := ReadPage(&slicePager{}, PageRequest{Page: 0, Size: 20})
	if err != nil {
		t.Fatal(err)
	}
	if empty.TotalPages != 0 || empty.TotalElements != 0 {
		t.Errorf("empty page metadata = %+v, want totalPages 0", empty)
	}
}
