package store

import (
	"reflect"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

var repositoryIncident = usecase.IncidentColumns{
	OnCallPeriodID: 1,
	Name:           "INC-1 Database failover",
	StartDateTime:  "2026-04-28T02:00",
	EndDateTime:    "2026-04-28T04:00",
	CreatedAt:      "2026-04-28T05:00",
}

func createRepositoryPeriod(t *testing.T, store *Store, start, end string) int {
	t.Helper()
	period, err := store.Periods.Create(usecase.PeriodColumns{
		StartDateTime: start,
		EndDateTime:   end,
		CreatedAt:     "2026-04-20T10:00",
	})
	if err != nil {
		t.Fatal(err)
	}
	return period.ID
}

func TestIncidentRepository(t *testing.T) {
	t.Run("creates an incident and reads it with its period", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		values := repositoryIncident
		values.OnCallPeriodID = periodID

		created, err := store.Incidents.Create(values)
		if err != nil {
			t.Fatal(err)
		}
		want := usecase.IncidentRow{
			ID:             created.ID,
			OnCallPeriodID: periodID,
			Name:           values.Name,
			StartDateTime:  values.StartDateTime,
			EndDateTime:    values.EndDateTime,
			CreatedAt:      values.CreatedAt,
		}
		if !reflect.DeepEqual(*created, want) {
			t.Errorf("created = %+v, want %+v", *created, want)
		}
		found, err := store.Incidents.FindById(created.ID)
		if err != nil || found == nil || !reflect.DeepEqual(*found, *created) {
			t.Errorf("find = (%+v, %v), want %+v", found, err, created)
		}
		byPeriod, err := store.Incidents.FindByPeriodId(periodID)
		if err != nil || !reflect.DeepEqual(byPeriod, []usecase.IncidentRow{*created}) {
			t.Errorf("by period = (%+v, %v), want [%+v]", byPeriod, err, created)
		}
	})

	t.Run("updates name and window but not the creation time", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		values := repositoryIncident
		values.OnCallPeriodID = periodID
		incident, err := store.Incidents.Create(values)
		if err != nil {
			t.Fatal(err)
		}

		updated, err := store.Incidents.Update(incident.ID, usecase.IncidentEdits{
			Name:          "INC-1 Database failover (escalated)",
			StartDateTime: "2026-04-28T01:30",
			EndDateTime:   "2026-04-28T04:30",
		})
		if err != nil || !updated {
			t.Fatalf("update = (%v, %v), want true", updated, err)
		}
		found, err := store.Incidents.FindById(incident.ID)
		if err != nil {
			t.Fatal(err)
		}
		want := *incident
		want.Name = "INC-1 Database failover (escalated)"
		want.StartDateTime = "2026-04-28T01:30"
		want.EndDateTime = "2026-04-28T04:30"
		if found == nil || !reflect.DeepEqual(*found, want) {
			t.Errorf("found = %+v, want %+v", found, want)
		}
	})

	t.Run("reports false when there is no incident with that id", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		updated, err := store.Incidents.Update(999, usecase.IncidentEdits{
			Name:          "missing",
			StartDateTime: "2026-04-28T01:30",
			EndDateTime:   "2026-04-28T04:30",
		})
		if err != nil || updated {
			t.Fatalf("update = (%v, %v), want false", updated, err)
		}
	})

	t.Run("deletes an incident and reports whether anything was deleted", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		values := repositoryIncident
		values.OnCallPeriodID = periodID
		incident, err := store.Incidents.Create(values)
		if err != nil {
			t.Fatal(err)
		}

		deleted, err := store.Incidents.DeleteById(incident.ID)
		if err != nil || !deleted {
			t.Fatalf("delete = (%v, %v), want true", deleted, err)
		}
		rows, err := store.Incidents.FindByPeriodId(periodID)
		if err != nil || len(rows) != 0 {
			t.Errorf("rows after delete = (%+v, %v), want empty", rows, err)
		}
		deleted, err = store.Incidents.DeleteById(incident.ID)
		if err != nil || deleted {
			t.Errorf("second delete = (%v, %v), want false", deleted, err)
		}
	})

	t.Run("pages every incident in the order asked for and counts all of them", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		first := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		second := createRepositoryPeriod(t, store, "2026-05-04T00:00", "2026-05-11T00:00")

		create := func(periodID int, name, start, end string) {
			t.Helper()
			if _, err := store.Incidents.Create(usecase.IncidentColumns{
				OnCallPeriodID: periodID,
				Name:           name,
				StartDateTime:  start,
				EndDateTime:    end,
				CreatedAt:      "2026-05-04T12:00",
			}); err != nil {
				t.Fatal(err)
			}
		}
		create(first, "INC-1", "2026-04-28T02:00", "2026-04-28T04:00")
		create(first, "INC-2", "2026-04-29T20:00", "2026-04-30T02:00")
		create(second, "INC-3", "2026-05-05T10:00", "2026-05-05T12:00")
		create(second, "INC-4", "2026-05-06T09:00", "2026-05-06T09:30")

		page, err := store.Incidents.FindPage(usecase.IncidentPage{
			Limit:  2,
			Offset: 0,
			Sorts:  []usecase.SortOrder{{Field: "startDateTime", Direction: usecase.SortAscending}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(page) != 2 || page[0].Name != "INC-1" || page[1].Name != "INC-2" {
			t.Errorf("page = %+v, want INC-1, INC-2", page)
		}
		count, err := store.Incidents.Count(nil)
		if err != nil || count != 4 {
			t.Errorf("count = (%d, %v), want 4", count, err)
		}
	})

	t.Run("filters by period and counts only that period", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		first := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		second := createRepositoryPeriod(t, store, "2026-05-04T00:00", "2026-05-11T00:00")
		for index, item := range []struct {
			periodID int
			name     string
			start    string
			end      string
		}{
			{first, "INC-1", "2026-04-28T02:00", "2026-04-28T04:00"},
			{second, "INC-2", "2026-05-05T10:00", "2026-05-05T12:00"},
			{second, "INC-3", "2026-05-06T09:00", "2026-05-06T09:30"},
		} {
			_ = index
			if _, err := store.Incidents.Create(usecase.IncidentColumns{
				OnCallPeriodID: item.periodID,
				Name:           item.name,
				StartDateTime:  item.start,
				EndDateTime:    item.end,
				CreatedAt:      "2026-05-04T12:00",
			}); err != nil {
				t.Fatal(err)
			}
		}

		page, err := store.Incidents.FindPage(usecase.IncidentPage{
			Limit:          10,
			Offset:         0,
			Sorts:          []usecase.SortOrder{{Field: "startDateTime", Direction: usecase.SortAscending}},
			OnCallPeriodID: &second,
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(page) != 2 || page[0].Name != "INC-2" || page[1].Name != "INC-3" {
			t.Errorf("filtered page = %+v, want INC-2, INC-3", page)
		}
		countSecond, err := store.Incidents.Count(&second)
		if err != nil || countSecond != 2 {
			t.Errorf("count second = (%d, %v), want 2", countSecond, err)
		}
		countFirst, err := store.Incidents.Count(&first)
		if err != nil || countFirst != 1 {
			t.Errorf("count first = (%d, %v), want 1", countFirst, err)
		}
	})

	t.Run("orders a column in both directions and refuses an unknown sort field", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		periodID := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		for _, item := range []struct {
			name, start, end string
		}{
			{"INC-1", "2026-04-28T02:00", "2026-04-28T04:00"},
			{"INC-2", "2026-04-29T10:00", "2026-04-29T12:00"},
		} {
			if _, err := store.Incidents.Create(usecase.IncidentColumns{
				OnCallPeriodID: periodID,
				Name:           item.name,
				StartDateTime:  item.start,
				EndDateTime:    item.end,
				CreatedAt:      "2026-05-04T12:00",
			}); err != nil {
				t.Fatal(err)
			}
		}

		rows, err := store.Incidents.FindPage(usecase.IncidentPage{
			Limit:  2,
			Offset: 0,
			Sorts:  []usecase.SortOrder{{Field: "endDateTime", Direction: usecase.SortDescending}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != 2 || rows[0].Name != "INC-2" || rows[1].Name != "INC-1" {
			t.Errorf("descending = %+v, want INC-2, INC-1", rows)
		}

		_, err = store.Incidents.FindPage(usecase.IncidentPage{
			Limit:  1,
			Offset: 0,
			Sorts:  []usecase.SortOrder{{Field: "name; DROP TABLE incident", Direction: usecase.SortAscending}},
		})
		if err == nil || !strings.Contains(err.Error(), "it is not a column of incident") {
			t.Fatalf("error = %v, want unknown column refusal", err)
		}
	})

	t.Run("answers the overlap query against the interval, not dates", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		first := createRepositoryPeriod(t, store, "2026-04-27T00:00", "2026-05-04T00:00")
		second := createRepositoryPeriod(t, store, "2026-05-04T00:00", "2026-05-11T00:00")
		existing, err := store.Incidents.Create(usecase.IncidentColumns{
			OnCallPeriodID: first,
			Name:           "INC-1",
			StartDateTime:  "2026-04-28T02:00",
			EndDateTime:    "2026-04-28T04:00",
			CreatedAt:      "2026-05-04T12:00",
		})
		if err != nil {
			t.Fatal(err)
		}

		touching, err := store.Incidents.ExistsOverlapping(first, "2026-04-28T04:00", "2026-04-28T06:00", nil)
		if err != nil || touching {
			t.Errorf("touching = (%v, %v), want false", touching, err)
		}
		overlapping, err := store.Incidents.ExistsOverlapping(first, "2026-04-28T03:59", "2026-04-28T06:00", nil)
		if err != nil || !overlapping {
			t.Errorf("overlapping = (%v, %v), want true", overlapping, err)
		}
		self, err := store.Incidents.ExistsOverlapping(first, "2026-04-28T02:00", "2026-04-28T04:00", &existing.ID)
		if err != nil || self {
			t.Errorf("self = (%v, %v), want false", self, err)
		}
		otherPeriod, err := store.Incidents.ExistsOverlapping(second, "2026-04-28T02:00", "2026-04-28T04:00", nil)
		if err != nil || otherPeriod {
			t.Errorf("other period = (%v, %v), want false", otherPeriod, err)
		}
	})
}
