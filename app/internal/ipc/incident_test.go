package ipc

import (
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

type fakeIncidents struct {
	rows    map[int]usecase.IncidentRow
	nextID  int
	counted []*int
}

func newFakeIncidents() *fakeIncidents {
	return &fakeIncidents{rows: map[int]usecase.IncidentRow{}, nextID: 1}
}

func (f *fakeIncidents) FindByPeriodId(periodID int) ([]usecase.IncidentRow, error) {
	rows := make([]usecase.IncidentRow, 0)
	for _, row := range f.rows {
		if row.OnCallPeriodID == periodID {
			rows = append(rows, row)
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].StartDateTime != rows[j].StartDateTime {
			return rows[i].StartDateTime < rows[j].StartDateTime
		}
		return rows[i].ID < rows[j].ID
	})
	return rows, nil
}

func (f *fakeIncidents) FindById(id int) (*usecase.IncidentRow, error) {
	row, ok := f.rows[id]
	if !ok {
		return nil, nil
	}
	return &row, nil
}

func (f *fakeIncidents) FindPage(page usecase.IncidentPage) ([]usecase.IncidentRow, error) {
	rows := make([]usecase.IncidentRow, 0, len(f.rows))
	for _, row := range f.rows {
		if page.OnCallPeriodID != nil && row.OnCallPeriodID != *page.OnCallPeriodID {
			continue
		}
		rows = append(rows, row)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		for _, order := range page.Sorts {
			comparison := 0
			switch order.Field {
			case "id":
				comparison = rows[i].ID - rows[j].ID
			case "onCallPeriodId":
				comparison = rows[i].OnCallPeriodID - rows[j].OnCallPeriodID
			case "name":
				comparison = strings.Compare(rows[i].Name, rows[j].Name)
			case "startDateTime":
				comparison = strings.Compare(rows[i].StartDateTime, rows[j].StartDateTime)
			case "endDateTime":
				comparison = strings.Compare(rows[i].EndDateTime, rows[j].EndDateTime)
			case "createdAt":
				comparison = strings.Compare(rows[i].CreatedAt, rows[j].CreatedAt)
			}
			if comparison != 0 {
				if order.Direction == usecase.SortDescending {
					return comparison > 0
				}
				return comparison < 0
			}
		}
		return false
	})
	if page.Offset >= len(rows) {
		return []usecase.IncidentRow{}, nil
	}
	end := page.Offset + page.Limit
	if end > len(rows) {
		end = len(rows)
	}
	return append([]usecase.IncidentRow(nil), rows[page.Offset:end]...), nil
}

func (f *fakeIncidents) Count(onCallPeriodID *int) (int, error) {
	f.counted = append(f.counted, onCallPeriodID)
	if onCallPeriodID == nil {
		return len(f.rows), nil
	}
	count := 0
	for _, row := range f.rows {
		if row.OnCallPeriodID == *onCallPeriodID {
			count++
		}
	}
	return count, nil
}

func (f *fakeIncidents) Create(values usecase.IncidentColumns) (*usecase.IncidentRow, error) {
	row := usecase.IncidentRow{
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

func (f *fakeIncidents) Update(id int, edits usecase.IncidentEdits) (bool, error) {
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

func (f *fakeIncidents) ExistsOverlapping(
	onCallPeriodID int,
	start, end string,
	excludeID *int,
) (bool, error) {
	for id, row := range f.rows {
		if row.OnCallPeriodID != onCallPeriodID {
			continue
		}
		if excludeID != nil && id == *excludeID {
			continue
		}
		if row.StartDateTime < end && row.EndDateTime > start {
			return true, nil
		}
	}
	return false, nil
}

func (f *fakeIncidents) DeleteById(id int) (bool, error) {
	if _, ok := f.rows[id]; !ok {
		return false, nil
	}
	delete(f.rows, id)
	return true, nil
}

const (
	ipcIncidentPeriodStart = "2025-12-01T14:00"
	ipcIncidentPeriodEnd   = "2025-12-08T14:00"
)

type incidentIPCInput struct {
	name, start, end string
}

var (
	ipcFailover = incidentIPCInput{
		name:  "INC-1981 Database failover",
		start: "2025-12-02T02:00",
		end:   "2025-12-02T04:00",
	}
	ipcCheckout = incidentIPCInput{
		name:  "INC-1982 Checkout is down",
		start: "2025-12-03T20:00",
		end:   "2025-12-03T22:00",
	}
)

func incidentBody(id int, input incidentIPCInput, periodID int) contract.IncidentResponse {
	return contract.IncidentResponse{
		ID:             id,
		OnCallPeriodID: periodID,
		Name:           input.name,
		StartDateTime:  input.start + ":00",
		EndDateTime:    input.end + ":00",
		CreatedAt:      "2026-01-05T14:00:00",
	}
}

func newIncidentIPC(
	t *testing.T,
) (*IncidentService, *fakeIncidents, *fakeOnCallPeriods) {
	t.Helper()
	periods := newFakeOnCallPeriods(nil)
	incidents := newFakeIncidents()
	service := NewIncidentService(
		incidents,
		periods,
		newFakeProfileRepository(),
		newFakeHolidays(),
		newFakeRates(),
		fixedClockAt(t, "2026-01-05T13:00:00Z"),
	)
	return service, incidents, periods
}

func createIncidentPeriod(t *testing.T, periods *fakeOnCallPeriods, start, end string) contract.OnCallPeriodResponse {
	t.Helper()
	created, err := periods.Create(usecase.PeriodColumns{
		StartDateTime: start,
		EndDateTime:   end,
		CreatedAt:     "2026-01-05T14:00",
	})
	if err != nil {
		t.Fatal(err)
	}
	return contract.OnCallPeriodResponse{ID: created.ID, StartDateTime: start + ":00", EndDateTime: end + ":00"}
}

func logIncidentIPC(t *testing.T, service *IncidentService, periodID int, input incidentIPCInput) contract.IncidentResponse {
	t.Helper()
	name := input.name
	start := input.start
	end := input.end
	got, err := service.Log(contract.IncidentLogRequest{
		OnCallPeriodID: periodID,
		Name:           &name,
		StartDateTime:  &start,
		EndDateTime:    &end,
	})
	if err != nil {
		t.Fatalf("log %s: %v", input.name, err)
	}
	return got
}

func TestIncidentIPCLog(t *testing.T) {
	t.Run("stores the incident against its period, stamped with the business clock", func(t *testing.T) {
		service, incidents, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)

		got := logIncidentIPC(t, service, 1, ipcFailover)
		if !reflect.DeepEqual(got, incidentBody(1, ipcFailover, 1)) {
			t.Errorf("got = %+v, want %+v", got, incidentBody(1, ipcFailover, 1))
		}
		wantRow := usecase.IncidentRow{
			ID:             1,
			OnCallPeriodID: 1,
			Name:           ipcFailover.name,
			StartDateTime:  ipcFailover.start,
			EndDateTime:    ipcFailover.end,
			CreatedAt:      "2026-01-05T14:00",
		}
		if row := incidents.rows[1]; !reflect.DeepEqual(row, wantRow) {
			t.Errorf("stored row = %+v, want %+v", row, wantRow)
		}
	})

	t.Run("accepts an incident wholly inside working hours", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)

		input := incidentIPCInput{
			name:  "INC-1983 Users cannot log in",
			start: "2025-12-04T09:00",
			end:   "2025-12-04T11:00",
		}
		got := logIncidentIPC(t, service, 1, input)
		if !reflect.DeepEqual(got, incidentBody(1, input, 1)) {
			t.Errorf("got = %+v", got)
		}
	})

	t.Run("refuses an overlap with an existing incident in the same period", func(t *testing.T) {
		service, incidents, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, ipcFailover)

		name := "INC-1984 Failover follow-up"
		start := "2025-12-02T03:00"
		end := "2025-12-02T05:00"
		_, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_OVERLAP" ||
			refusal.Message != "Incident overlaps with an existing incident in the same on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(incidents.rows) != 1 {
			t.Errorf("rows = %d, want 1", len(incidents.rows))
		}
	})

	t.Run("accepts an incident that only touches the previous one's end", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, ipcFailover)

		input := ipcCheckout
		input.start = "2025-12-02T04:00"
		input.end = "2025-12-02T06:00"
		if _, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, Name: &input.name, StartDateTime: &input.start, EndDateTime: &input.end,
		}); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("refuses a window outside the period, in the past or the future", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)

		for _, rangeValue := range [][2]string{
			{"2025-11-30T02:00", "2025-11-30T04:00"},
			{"2026-01-06T02:00", "2026-01-06T04:00"},
		} {
			name := ipcFailover.name
			start, end := rangeValue[0], rangeValue[1]
			_, err := service.Log(contract.IncidentLogRequest{
				OnCallPeriodID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
			})
			refusal := appError(t, err)
			if refusal.Code != "INVALID_INCIDENT" ||
				refusal.Message != "Incident startDateTime must be within the on-call period" {
				t.Errorf("range %v refusal = %+v", rangeValue, refusal)
			}
		}
	})

	t.Run("accepts a window in the future inside its period", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, "2026-01-12T14:00", "2026-01-19T14:00")

		input := incidentIPCInput{
			name:  "INC-1985 Scheduled maintenance",
			start: "2026-01-13T02:00",
			end:   "2026-01-13T04:00",
		}
		if _, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, Name: &input.name, StartDateTime: &input.start, EndDateTime: &input.end,
		}); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("refuses a payload with no name at the boundary, naming the field", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)

		start := ipcFailover.start
		end := ipcFailover.end
		_, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "name" ||
			refusal.Details[0].Message != "Invalid input: expected string, received undefined" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("reports a period that is not there with the app message", func(t *testing.T) {
		service, _, _ := newIncidentIPC(t)
		name := ipcFailover.name
		start := ipcFailover.start
		end := ipcFailover.end
		_, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "Period not found" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a timestamp that is not the store form, naming the field", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)

		name := ipcFailover.name
		start := "2025-12-02T02:00:00Z"
		end := ipcFailover.end
		_, err := service.Log(contract.IncidentLogRequest{
			OnCallPeriodID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "startDateTime" ||
			!strings.Contains(refusal.Details[0].Message, "wall-clock") {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestIncidentIPCList(t *testing.T) {
	newSeed := func(t *testing.T) (*IncidentService, *fakeIncidents) {
		t.Helper()
		service, incidents, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		createIncidentPeriod(t, periods, "2025-12-08T14:00", "2025-12-15T14:00")
		logIncidentIPC(t, service, 1, ipcCheckout)
		logIncidentIPC(t, service, 1, ipcFailover)
		logIncidentIPC(t, service, 2, incidentIPCInput{
			name:  "INC-1986 Handover went wrong",
			start: "2025-12-09T15:00",
			end:   "2025-12-09T16:00",
		})
		return service, incidents
	}

	t.Run("pages every incident earliest first with the app envelope", func(t *testing.T) {
		service, _ := newSeed(t)

		got, err := service.List(contract.IncidentListQuery{})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.IncidentList{
			Content: []contract.IncidentResponse{
				incidentBody(2, ipcFailover, 1),
				incidentBody(1, ipcCheckout, 1),
				incidentBody(3, incidentIPCInput{
					name:  "INC-1986 Handover went wrong",
					start: "2025-12-09T15:00",
					end:   "2025-12-09T16:00",
				}, 2),
			},
			Page: 0, Size: 20, TotalElements: 3, TotalPages: 1,
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("narrows the page and the totals to one period", func(t *testing.T) {
		service, _ := newSeed(t)
		periodID := 1
		size := 1
		sortSpec := "-id"

		got, err := service.List(contract.IncidentListQuery{
			OnCallPeriodID: &periodID, Size: &size, Sort: &sortSpec,
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Content) != 1 || got.Content[0].ID != 2 ||
			got.Page != 0 || got.Size != 1 || got.TotalElements != 2 || got.TotalPages != 2 {
			t.Errorf("got = %+v", got)
		}
	})

	t.Run("refuses a sort field outside the app whitelist", func(t *testing.T) {
		service, _ := newSeed(t)
		sortSpec := "start_date_time"

		_, err := service.List(contract.IncidentListQuery{Sort: &sortSpec})
		refusal := appError(t, err)
		want := "Unknown sort field 'start_date_time'. Allowed fields: [createdAt, endDateTime, id, name, onCallPeriodId, startDateTime]."
		if refusal.Code != "INVALID_PAGINATION" || refusal.Message != want {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses invalid page bounds at the boundary", func(t *testing.T) {
		service, _ := newSeed(t)
		page := -1

		_, err := service.List(contract.IncidentListQuery{Page: &page})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "page" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestIncidentIPCGet(t *testing.T) {
	service, _, periods := newIncidentIPC(t)
	createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
	logIncidentIPC(t, service, 1, ipcFailover)

	t.Run("answers the stored incident", func(t *testing.T) {
		got, err := service.Get(contract.IncidentRequest{ID: 1})
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, incidentBody(1, ipcFailover, 1)) {
			t.Errorf("got = %+v", got)
		}
	})

	t.Run("reports a missing incident with its id", func(t *testing.T) {
		_, err := service.Get(contract.IncidentRequest{ID: 99})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 99" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a non-positive id as an invalid incident", func(t *testing.T) {
		_, err := service.Get(contract.IncidentRequest{ID: 0})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_INCIDENT" || refusal.Message != "Incident id must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestIncidentIPCUpdate(t *testing.T) {
	edit := incidentIPCInput{
		name:  "INC-1981 Database failover (escalated)",
		start: "2025-12-02T01:30",
		end:   "2025-12-02T04:30",
	}

	newFixture := func(t *testing.T) (*IncidentService, *fakeIncidents) {
		t.Helper()
		service, incidents, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, ipcFailover)
		return service, incidents
	}

	t.Run("rewrites the name and window, keeping period and creation time", func(t *testing.T) {
		service, incidents := newFixture(t)
		got, err := service.Update(contract.IncidentUpdate{
			ID: 1, Name: &edit.name, StartDateTime: &edit.start, EndDateTime: &edit.end,
		})
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, incidentBody(1, edit, 1)) {
			t.Errorf("got = %+v", got)
		}
		wantRow := usecase.IncidentRow{
			ID:             1,
			OnCallPeriodID: 1,
			Name:           edit.name,
			StartDateTime:  edit.start,
			EndDateTime:    edit.end,
			CreatedAt:      "2026-01-05T14:00",
		}
		if row := incidents.rows[1]; !reflect.DeepEqual(row, wantRow) {
			t.Errorf("stored row = %+v, want %+v", row, wantRow)
		}
	})

	t.Run("lets an incident keep its own range while it is renamed", func(t *testing.T) {
		service, _ := newFixture(t)
		name := "INC-1981 Renamed"
		start := ipcFailover.start
		end := ipcFailover.end
		got, err := service.Update(contract.IncidentUpdate{
			ID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
		})
		if err != nil {
			t.Fatal(err)
		}
		if got.Name != name {
			t.Errorf("name = %q", got.Name)
		}
	})

	t.Run("refuses a range that overlaps another incident", func(t *testing.T) {
		service, _ := newFixture(t)
		logIncidentIPC(t, service, 1, ipcCheckout)

		name := "INC-1981 Moved into INC-1982"
		start := ipcCheckout.start
		end := ipcCheckout.end
		_, err := service.Update(contract.IncidentUpdate{
			ID: 1, Name: &name, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_OVERLAP" ||
			refusal.Message != "Incident overlaps with an existing incident in the same on-call period" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("reports a missing incident before validating the values", func(t *testing.T) {
		service, _ := newFixture(t)
		blank := " "
		start := edit.start
		end := edit.end

		_, err := service.Update(contract.IncidentUpdate{
			ID: 99, Name: &blank, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 99" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses missing fields and malformed timestamps at the boundary", func(t *testing.T) {
		service, _ := newFixture(t)
		start := "not-a-timestamp"
		end := edit.end
		_, err := service.Update(contract.IncidentUpdate{
			ID: 1, StartDateTime: &start, EndDateTime: &end,
		})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || len(refusal.Details) != 2 ||
			refusal.Details[0].Field != "name" || refusal.Details[1].Field != "startDateTime" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestIncidentIPCCalculate(t *testing.T) {
	t.Run("answers the contract’s overtime entries through the envelope", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, incidentIPCInput{
			name:  "INC-1981 Users cannot order picanha",
			start: "2025-12-02T03:00",
			end:   "2025-12-02T04:00",
		})

		got, err := service.Calculate(contract.IncidentRequest{ID: 1})
		if err != nil {
			t.Fatal(err)
		}
		overtimeHours := "1.0000"
		allowanceHours := "1.0000"
		allowancePercentage := "50.0000"
		want := contract.OvertimeEntries{
			IncidentID:   1,
			HoursSummary: "1h overtime + 1h 50% allowance",
			Entries: []contract.OvertimeEntry{
				{
					IncidentID: 1, OvertimeHours: &overtimeHours,
					Date: "2025-12-02", TimeFrom: "03:00:00", TimeTo: "04:00:00",
				},
				{
					IncidentID: 1, AllowanceHours: &allowanceHours,
					AllowancePercentage: &allowancePercentage,
					Date:                "2025-12-02", TimeFrom: "03:00:00", TimeTo: "04:00:00",
					IsAllowanceEntry: true,
				},
			},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("refuses an incident entirely inside working hours", func(t *testing.T) {
		service, _, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, incidentIPCInput{
			name:  "INC-1981 Users cannot order picanha",
			start: "2025-12-02T10:00",
			end:   "2025-12-02T11:30",
		})

		_, err := service.Calculate(contract.IncidentRequest{ID: 1})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_DURING_WORKING_HOURS" ||
			refusal.Message != "All hours fall within working hours" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("reports a missing incident, and refuses a non-positive id at the validator", func(t *testing.T) {
		service, _, _ := newIncidentIPC(t)

		_, err := service.Calculate(contract.IncidentRequest{ID: 99})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 99" {
			t.Errorf("missing refusal = %+v", refusal)
		}

		_, err = service.Calculate(contract.IncidentRequest{ID: 0})
		refusal = appError(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident id must be a positive number" {
			t.Errorf("invalid refusal = %+v", refusal)
		}
	})
}

func TestIncidentIPCDelete(t *testing.T) {
	t.Run("removes the incident and answers nothing", func(t *testing.T) {
		service, incidents, periods := newIncidentIPC(t)
		createIncidentPeriod(t, periods, ipcIncidentPeriodStart, ipcIncidentPeriodEnd)
		logIncidentIPC(t, service, 1, ipcFailover)

		if err := service.Delete(contract.IncidentRequest{ID: 1}); err != nil {
			t.Fatal(err)
		}
		if _, err := incidents.FindById(1); err != nil {
			t.Fatal(err)
		}
		if len(incidents.rows) != 0 {
			t.Errorf("rows = %+v, want empty", incidents.rows)
		}
	})

	t.Run("reports a missing incident after the field rules", func(t *testing.T) {
		service, _, _ := newIncidentIPC(t)
		err := service.Delete(contract.IncidentRequest{ID: 99})
		refusal := appError(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 99" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}
