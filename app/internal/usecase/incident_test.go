package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

const (
	incidentStamp    = "2026-01-05T14:00"
	incidentAPIStamp = "2026-01-05T14:00:00"
)

var incidentPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-01T14:00",
	EndDateTime:   "2025-12-08T14:00",
	CreatedAt:     "2025-12-01T09:00",
}

var incidentRow = IncidentRow{
	ID:             7,
	OnCallPeriodID: incidentPeriod.ID,
	Name:           "INC-1981 Users cannot order picanha",
	StartDateTime:  "2025-12-02T02:00",
	EndDateTime:    "2025-12-02T04:00",
	CreatedAt:      "2025-12-02T09:00",
}

var incidentResponse = contract.IncidentResponse{
	ID:             incidentRow.ID,
	OnCallPeriodID: incidentRow.OnCallPeriodID,
	Name:           incidentRow.Name,
	StartDateTime:  "2025-12-02T02:00:00",
	EndDateTime:    "2025-12-02T04:00:00",
	CreatedAt:      "2025-12-02T09:00:00",
}

var incidentLogged = NewIncident{
	OnCallPeriodID: incidentPeriod.ID,
	Name:           "INC-1982 Checkout is down",
	StartDateTime:  "2025-12-03T20:00",
	EndDateTime:    "2025-12-03T22:00",
}

type fakeIncidentLogger struct {
	overlapping bool
	createCalls int
	values      IncidentColumns
	created     *IncidentRow
	overlapArgs struct {
		periodID  int
		start     string
		end       string
		excludeID *int
	}
}

func (f *fakeIncidentLogger) Create(values IncidentColumns) (*IncidentRow, error) {
	f.createCalls++
	f.values = values
	if f.created != nil {
		return f.created, nil
	}
	return &IncidentRow{
		ID:             8,
		OnCallPeriodID: values.OnCallPeriodID,
		Name:           values.Name,
		StartDateTime:  values.StartDateTime,
		EndDateTime:    values.EndDateTime,
		CreatedAt:      values.CreatedAt,
	}, nil
}

func (f *fakeIncidentLogger) ExistsOverlapping(
	onCallPeriodID int,
	start, end string,
	excludeID *int,
) (bool, error) {
	f.overlapArgs.periodID = onCallPeriodID
	f.overlapArgs.start = start
	f.overlapArgs.end = end
	f.overlapArgs.excludeID = excludeID
	return f.overlapping, nil
}

type fakeIncidentPager struct {
	rows        []IncidentRow
	total       int
	lastPage    IncidentPage
	totalFilter *int
}

func (f *fakeIncidentPager) FindPage(page IncidentPage) ([]IncidentRow, error) {
	f.lastPage = page
	return append([]IncidentRow(nil), f.rows...), nil
}

func (f *fakeIncidentPager) Count(onCallPeriodID *int) (int, error) {
	f.totalFilter = onCallPeriodID
	return f.total, nil
}

type fakeIncidentFinder struct {
	row *IncidentRow
}

func (f *fakeIncidentFinder) FindById(id int) (*IncidentRow, error) {
	if f.row == nil || f.row.ID != id {
		return nil, nil
	}
	row := *f.row
	return &row, nil
}

type fakeIncidentStore struct {
	rows        map[int]IncidentRow
	nextID      int
	overlapping bool
	updateCalls int
	deleteCalls []int
	lastEdits   IncidentEdits
}

func newFakeIncidentStore(rows ...IncidentRow) *fakeIncidentStore {
	store := &fakeIncidentStore{rows: map[int]IncidentRow{}, nextID: 1}
	for _, row := range rows {
		store.rows[row.ID] = row
		if row.ID >= store.nextID {
			store.nextID = row.ID + 1
		}
	}
	return store
}

func (f *fakeIncidentStore) Create(values IncidentColumns) (*IncidentRow, error) {
	row := IncidentRow{
		ID:             f.nextID,
		OnCallPeriodID: values.OnCallPeriodID,
		Name:           values.Name,
		StartDateTime:  values.StartDateTime,
		EndDateTime:    values.EndDateTime,
		CreatedAt:      values.CreatedAt,
	}
	f.nextID++
	f.rows[row.ID] = row
	return &row, nil
}

func (f *fakeIncidentStore) FindById(id int) (*IncidentRow, error) {
	row, ok := f.rows[id]
	if !ok {
		return nil, nil
	}
	return &row, nil
}

func (f *fakeIncidentStore) Update(id int, edits IncidentEdits) (bool, error) {
	f.updateCalls++
	f.lastEdits = edits
	row, ok := f.rows[id]
	if !ok {
		return false, nil
	}
	row.Name = edits.Name
	row.StartDateTime = edits.StartDateTime
	row.EndDateTime = edits.EndDateTime
	f.rows[id] = row
	return true, nil
}

func (f *fakeIncidentStore) ExistsOverlapping(
	onCallPeriodID int,
	start, end string,
	excludeID *int,
) (bool, error) {
	return f.overlapping, nil
}

func (f *fakeIncidentStore) DeleteById(id int) (bool, error) {
	f.deleteCalls = append(f.deleteCalls, id)
	if _, ok := f.rows[id]; !ok {
		return false, nil
	}
	delete(f.rows, id)
	return true, nil
}

func (f *fakeIncidentStore) FindPage(page IncidentPage) ([]IncidentRow, error) {
	return []IncidentRow{}, nil
}

func (f *fakeIncidentStore) Count(onCallPeriodID *int) (int, error) {
	return len(f.rows), nil
}

func TestLogIncident(t *testing.T) {
	periods := &fakePeriodFinder{period: &incidentPeriod}

	t.Run("stamps the row with the business clock and answers the API text", func(t *testing.T) {
		incidents := newFakeIncidentStore()
		log := LogIncident(periods, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		got, err := log(incidentLogged)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.IncidentResponse{
			ID:             1,
			OnCallPeriodID: incidentLogged.OnCallPeriodID,
			Name:           incidentLogged.Name,
			StartDateTime:  "2025-12-03T20:00:00",
			EndDateTime:    "2025-12-03T22:00:00",
			CreatedAt:      incidentAPIStamp,
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		stored := incidents.rows[1]
		if stored.CreatedAt != incidentStamp ||
			stored.StartDateTime != incidentLogged.StartDateTime ||
			stored.EndDateTime != incidentLogged.EndDateTime {
			t.Errorf("stored row = %+v", stored)
		}
	})

	t.Run("accepts an incident wholly inside working hours", func(t *testing.T) {
		incidents := newFakeIncidentStore()
		log := LogIncident(periods, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(NewIncident{
			OnCallPeriodID: incidentPeriod.ID,
			Name:           "INC-1983 Users cannot log in",
			StartDateTime:  "2025-12-01T15:00",
			EndDateTime:    "2025-12-01T16:00",
		})
		if err != nil {
			t.Fatal(err)
		}
	})

	t.Run("refuses an overlap with the period it writes to and stores nothing", func(t *testing.T) {
		incidents := &fakeIncidentLogger{overlapping: true}
		log := LogIncident(periods, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(incidentLogged)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_OVERLAP" ||
			refusal.Message != "Incident overlaps with an existing incident in the same on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
		if incidents.overlapArgs.periodID != incidentPeriod.ID ||
			incidents.overlapArgs.start != incidentLogged.StartDateTime ||
			incidents.overlapArgs.end != incidentLogged.EndDateTime ||
			incidents.overlapArgs.excludeID != nil {
			t.Errorf("overlap args = %+v", incidents.overlapArgs)
		}
		if incidents.createCalls != 0 {
			t.Errorf("create calls = %d, want 0", incidents.createCalls)
		}
	})

	t.Run("answers the field rules before it looks the period up", func(t *testing.T) {
		missing := &fakePeriodFinder{}
		incidents := &fakeIncidentLogger{}
		log := LogIncident(missing, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(NewIncident{
			OnCallPeriodID: incidentPeriod.ID,
			Name:           "  ",
			StartDateTime:  "2026-01-06T10:00",
			EndDateTime:    "2026-01-06T12:00",
		})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "name is required" {
			t.Errorf("refusal = %+v", refusal)
		}
		if missing.reads != 0 {
			t.Errorf("period lookups = %d, want 0", missing.reads)
		}
	})

	t.Run("reports a missing period with the app message before asking about overlaps", func(t *testing.T) {
		incidents := &fakeIncidentLogger{}
		log := LogIncident(&fakePeriodFinder{}, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(incidentLogged)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "Period not found" {
			t.Errorf("refusal = %+v", refusal)
		}
		if incidents.overlapArgs.periodID != 0 {
			t.Errorf("overlap was asked: %+v", incidents.overlapArgs)
		}
	})

	t.Run("refuses a period id that is not positive", func(t *testing.T) {
		incidents := &fakeIncidentLogger{}
		log := LogIncident(periods, incidents, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(NewIncident{
			OnCallPeriodID: 0,
			Name:           incidentLogged.Name,
			StartDateTime:  incidentLogged.StartDateTime,
			EndDateTime:    incidentLogged.EndDateTime,
		})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "onCallPeriodId must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
		if incidents.createCalls != 0 {
			t.Errorf("create calls = %d, want 0", incidents.createCalls)
		}
	})

	t.Run("refuses a window that is not inside the period", func(t *testing.T) {
		log := LogIncident(periods, &fakeIncidentLogger{}, usecaseFixedClock(t, "2026-01-05T13:00:00Z"))

		_, err := log(NewIncident{
			OnCallPeriodID: incidentPeriod.ID,
			Name:           incidentLogged.Name,
			StartDateTime:  "2025-11-30T20:00",
			EndDateTime:    incidentLogged.EndDateTime,
		})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident startDateTime must be within the on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func appErrorFrom(t *testing.T, err error) *domain.AppError {
	t.Helper()
	if err == nil {
		t.Fatal("err = nil, want *domain.AppError")
	}
	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %T (%v), want *domain.AppError", err, err)
	}
	return appErr
}

func TestGetIncident(t *testing.T) {
	t.Run("answers the stored row in API text", func(t *testing.T) {
		get := GetIncident(&fakeIncidentFinder{row: &incidentRow})

		got, err := get(contract.IncidentRequest{ID: incidentRow.ID})
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, incidentResponse) {
			t.Errorf("got = %+v, want %+v", got, incidentResponse)
		}
	})

	t.Run("reports a missing incident with its id", func(t *testing.T) {
		get := GetIncident(&fakeIncidentFinder{})

		_, err := get(contract.IncidentRequest{ID: 42})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses an id that is not positive before it looks the row up", func(t *testing.T) {
		finder := &fakeIncidentFinder{row: &incidentRow}
		get := GetIncident(finder)

		_, err := get(contract.IncidentRequest{ID: 0})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident id must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestListIncidents(t *testing.T) {
	t.Run("pages the app default with startDateTime ascending and no tie breaker", func(t *testing.T) {
		pager := &fakeIncidentPager{rows: []IncidentRow{incidentRow}, total: 1}
		list := ListIncidents(pager)

		got, err := list(contract.IncidentListQuery{})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.IncidentList{
			Content:       []contract.IncidentResponse{incidentResponse},
			Page:          0,
			Size:          20,
			TotalElements: 1,
			TotalPages:    1,
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		wantSorts := []SortOrder{{Field: "startDateTime", Direction: SortAscending}}
		if pager.lastPage.Limit != 20 || pager.lastPage.Offset != 0 ||
			!reflect.DeepEqual(pager.lastPage.Sorts, wantSorts) ||
			pager.lastPage.OnCallPeriodID != nil {
			t.Errorf("page request = %+v", pager.lastPage)
		}
	})

	t.Run("filters by period when the query names one and passes the page through", func(t *testing.T) {
		pager := &fakeIncidentPager{rows: []IncidentRow{incidentRow}, total: 1}
		list := ListIncidents(pager)
		periodID := incidentPeriod.ID
		page := 1
		size := 5
		sort := "-endDateTime"

		_, err := list(contract.IncidentListQuery{
			OnCallPeriodID: &periodID,
			Page:           &page,
			Size:           &size,
			Sort:           &sort,
		})
		if err != nil {
			t.Fatal(err)
		}
		wantSorts := []SortOrder{{Field: "endDateTime", Direction: SortDescending}}
		if pager.lastPage.Limit != 5 || pager.lastPage.Offset != 5 ||
			!reflect.DeepEqual(pager.lastPage.Sorts, wantSorts) ||
			pager.lastPage.OnCallPeriodID == nil || *pager.lastPage.OnCallPeriodID != periodID {
			t.Errorf("page request = %+v", pager.lastPage)
		}
		if pager.totalFilter == nil || *pager.totalFilter != periodID {
			t.Errorf("count filter = %v", pager.totalFilter)
		}
	})

	t.Run("answers the app pagination message for a sort outside the whitelist", func(t *testing.T) {
		list := ListIncidents(&fakeIncidentPager{})
		sort := "start_date_time"

		_, err := list(contract.IncidentListQuery{Sort: &sort})
		refusal := appErrorFrom(t, err)
		want := "Unknown sort field 'start_date_time'. Allowed fields: [createdAt, endDateTime, id, name, onCallPeriodId, startDateTime]."
		if refusal.Code != "INVALID_PAGINATION" || refusal.Message != want {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestUpdateIncident(t *testing.T) {
	periods := &fakePeriodFinder{period: &incidentPeriod}
	edit := IncidentUpdate{
		ID:            incidentRow.ID,
		Name:          "INC-1981 Users cannot order picanha (escalated)",
		StartDateTime: "2025-12-02T01:00",
		EndDateTime:   "2025-12-02T05:00",
	}

	t.Run("rewrites the name and the window, keeping period and creation time", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		update := UpdateIncident(incidents, periods)

		got, err := update(edit)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.IncidentResponse{
			ID:             edit.ID,
			OnCallPeriodID: incidentPeriod.ID,
			Name:           edit.Name,
			StartDateTime:  "2025-12-02T01:00:00",
			EndDateTime:    "2025-12-02T05:00:00",
			CreatedAt:      "2025-12-02T09:00:00",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
		wantEdits := IncidentEdits{
			Name:          edit.Name,
			StartDateTime: edit.StartDateTime,
			EndDateTime:   edit.EndDateTime,
		}
		if !reflect.DeepEqual(incidents.lastEdits, wantEdits) {
			t.Errorf("edits = %+v, want %+v", incidents.lastEdits, wantEdits)
		}
	})

	t.Run("keeps the sub-minute part of a stored row whose minute did not move", func(t *testing.T) {
		stored := incidentRow
		stored.StartDateTime = "2025-12-02T02:00:37.527185"
		stored.EndDateTime = "2025-12-02T04:00:37.527185"
		incidents := newFakeIncidentStore(stored)
		update := UpdateIncident(incidents, periods)

		_, err := update(IncidentUpdate{
			ID:            stored.ID,
			Name:          edit.Name,
			StartDateTime: "2025-12-02T02:00",
			EndDateTime:   "2025-12-02T05:00",
		})
		if err != nil {
			t.Fatal(err)
		}
		want := IncidentEdits{
			Name:          edit.Name,
			StartDateTime: "2025-12-02T02:00:37.527185",
			EndDateTime:   "2025-12-02T05:00",
		}
		if !reflect.DeepEqual(incidents.lastEdits, want) {
			t.Errorf("edits = %+v, want %+v", incidents.lastEdits, want)
		}
	})

	t.Run("excludes the row under update from the overlap query", func(t *testing.T) {
		logger := &fakeIncidentLogger{}
		incidents := &fakeIncidentUpdateStore{fakeIncidentStore: newFakeIncidentStore(incidentRow), logger: logger}
		update := UpdateIncident(incidents, periods)

		_, err := update(IncidentUpdate{
			ID:            incidentRow.ID,
			Name:          edit.Name,
			StartDateTime: incidentRow.StartDateTime,
			EndDateTime:   incidentRow.EndDateTime,
		})
		if err != nil {
			t.Fatal(err)
		}
		if logger.overlapArgs.excludeID == nil || *logger.overlapArgs.excludeID != incidentRow.ID {
			t.Errorf("exclude = %v, want %d", logger.overlapArgs.excludeID, incidentRow.ID)
		}
	})

	t.Run("refuses an overlap with another incident", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		incidents.overlapping = true
		update := UpdateIncident(incidents, periods)

		_, err := update(edit)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_OVERLAP" ||
			refusal.Message != "Incident overlaps with an existing incident in the same on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
		if incidents.updateCalls != 0 {
			t.Errorf("update calls = %d, want 0", incidents.updateCalls)
		}
	})

	t.Run("reports a missing incident before it validates values", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		update := UpdateIncident(incidents, periods)

		_, err := update(IncidentUpdate{ID: 42, Name: "", StartDateTime: edit.StartDateTime, EndDateTime: edit.EndDateTime})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("reports a missing period with the update message", func(t *testing.T) {
		update := UpdateIncident(newFakeIncidentStore(incidentRow), &fakePeriodFinder{})

		_, err := update(edit)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "On-call period not found" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses an id that is not positive", func(t *testing.T) {
		update := UpdateIncident(newFakeIncidentStore(incidentRow), periods)

		_, err := update(IncidentUpdate{ID: 0, Name: edit.Name, StartDateTime: edit.StartDateTime, EndDateTime: edit.EndDateTime})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident id must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

type fakeIncidentUpdateStore struct {
	*fakeIncidentStore
	logger *fakeIncidentLogger
}

func (f *fakeIncidentUpdateStore) ExistsOverlapping(
	onCallPeriodID int,
	start, end string,
	excludeID *int,
) (bool, error) {
	return f.logger.ExistsOverlapping(onCallPeriodID, start, end, excludeID)
}

func TestDeleteIncident(t *testing.T) {
	t.Run("reports a missing incident with its id and deletes nothing", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		remove := DeleteIncident(incidents)

		err := remove(contract.IncidentRequest{ID: 42})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(incidents.deleteCalls) != 0 {
			t.Errorf("delete calls = %v, want none", incidents.deleteCalls)
		}
	})

	t.Run("deletes the row and answers nothing", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		remove := DeleteIncident(incidents)

		if err := remove(contract.IncidentRequest{ID: incidentRow.ID}); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(incidents.deleteCalls, []int{incidentRow.ID}) {
			t.Errorf("delete calls = %v", incidents.deleteCalls)
		}
	})

	t.Run("refuses an id that is not positive", func(t *testing.T) {
		incidents := newFakeIncidentStore(incidentRow)
		remove := DeleteIncident(incidents)

		err := remove(contract.IncidentRequest{ID: -1})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident id must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}
