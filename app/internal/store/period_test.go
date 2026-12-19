package store

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

var repositoryPeriod = usecase.PeriodColumns{
	StartDateTime: "2026-04-27T00:00",
	EndDateTime:   "2026-05-04T00:00",
	CreatedAt:     "2026-04-20T10:00",
}

func TestOnCallPeriodRepositoryCreateImported(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	values.LastFedStartDateTime = values.StartDateTime
	values.LastFedEndDateTime = values.EndDateTime

	created, inserted, err := store.Periods.CreateImported(values)
	if err != nil || !inserted || created == nil {
		t.Fatalf("create imported = (%+v, %v, %v), want an inserted row", created, inserted, err)
	}
	want := usecase.PeriodRow{
		ID: created.ID, StartDateTime: values.StartDateTime, EndDateTime: values.EndDateTime,
		CreatedAt: values.CreatedAt, FeedKey: values.FeedKey,
		LastFedStartDateTime: values.LastFedStartDateTime, LastFedEndDateTime: values.LastFedEndDateTime,
	}
	if !reflect.DeepEqual(*created, want) {
		t.Errorf("created = %+v, want %+v", *created, want)
	}
}

func TestOnCallPeriodRepositoryCreateImportedDismissedKey(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	if err := store.Dismissed.Dismiss(values.FeedKey, "2026-04-20T10:00"); err != nil {
		t.Fatal(err)
	}

	created, inserted, err := store.Periods.CreateImported(values)
	if err != nil || inserted || created != nil {
		t.Fatalf("create imported = (%+v, %v, %v), want no inserted row", created, inserted, err)
	}
	count, err := store.Periods.Count()
	if err != nil || count != 0 {
		t.Errorf("period count = (%d, %v), want 0", count, err)
	}
}

func TestOnCallPeriodRepositoryDeleteWithDismissal(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	period, err := store.Periods.Create(values)
	if err != nil {
		t.Fatal(err)
	}

	deleted, err := store.Periods.DeleteWithDismissal(period.ID, values.FeedKey, "2026-04-20T10:00")
	if err != nil || !deleted {
		t.Fatalf("delete = (%v, %v), want true", deleted, err)
	}
	found, err := store.Periods.FindById(period.ID)
	if err != nil || found != nil {
		t.Errorf("period after delete = (%+v, %v), want nil", found, err)
	}
	dismissed, err := store.Dismissed.IsDismissed(values.FeedKey)
	if err != nil || !dismissed {
		t.Fatalf("dismissal = (%v, %v), want true", dismissed, err)
	}
}

func TestOnCallPeriodRepositoryDeleteHandMadeWithoutDismissal(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	period, err := store.Periods.Create(repositoryPeriod)
	if err != nil {
		t.Fatal(err)
	}

	deleted, err := store.Periods.DeleteWithDismissal(period.ID, "", "2026-04-20T10:00")
	if err != nil || !deleted {
		t.Fatalf("delete = (%v, %v), want true", deleted, err)
	}
	rows, err := store.Database.All("SELECT feed_key FROM dismissed_occurrence")
	if err != nil || len(rows) != 0 {
		t.Errorf("dismissals = (%+v, %v), want none", rows, err)
	}
}

func TestOnCallPeriodRepositoryDeleteUnknownIdWritesNothing(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()

	deleted, err := store.Periods.DeleteWithDismissal(999, "series-1|occurrence", "2026-04-20T10:00")
	if err != nil || deleted {
		t.Fatalf("delete = (%v, %v), want false", deleted, err)
	}
	count, err := store.Periods.Count()
	if err != nil || count != 0 {
		t.Errorf("period count = (%d, %v), want 0", count, err)
	}
	dismissed, err := store.Dismissed.IsDismissed("series-1|occurrence")
	if err != nil || dismissed {
		t.Errorf("dismissed = (%v, %v), want false", dismissed, err)
	}
}

func TestOnCallPeriodRepositoryDeleteDismissalSurvivesReopen(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	period, err := store.Periods.Create(values)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Periods.DeleteWithDismissal(period.ID, values.FeedKey, "2026-04-20T10:00"); err != nil {
		t.Fatal(err)
	}

	store = temp.open()
	dismissed, err := store.Dismissed.IsDismissed(values.FeedKey)
	if err != nil || !dismissed {
		t.Errorf("dismissal after reopen = (%v, %v), want true", dismissed, err)
	}
	row, ok, err := store.Database.Get(
		"SELECT dismissed_at AS dismissedAt FROM dismissed_occurrence WHERE feed_key = ?", values.FeedKey,
	)
	if err != nil || !ok {
		t.Fatalf("dismissal after reopen = (%v, %v), want row", ok, err)
	}
	if got := mustString(t, row, "dismissedAt"); got != "2026-04-20T10:00" {
		t.Errorf("dismissedAt = %q, want transaction timestamp", got)
	}
}

func TestOnCallPeriodRepositoryDeleteRollsBackWhenDismissalFails(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	period, err := store.Periods.Create(values)
	if err != nil {
		t.Fatal(err)
	}
	failure := errors.New("dismissal insert failed")
	failingDatabase := failingDismissalDatabase{Database: store.Database, err: failure}
	periods := newOnCallPeriodRepository(failingDatabase)

	deleted, err := periods.DeleteWithDismissal(period.ID, values.FeedKey, "2026-04-20T10:00")
	if deleted || err != failure {
		t.Fatalf("delete = (%v, %v), want false and insert failure", deleted, err)
	}
	found, err := store.Periods.FindById(period.ID)
	if err != nil || found == nil {
		t.Errorf("period after rollback = (%+v, %v), want existing row", found, err)
	}
	dismissed, err := store.Dismissed.IsDismissed(values.FeedKey)
	if err != nil || dismissed {
		t.Errorf("dismissal after rollback = (%v, %v), want false", dismissed, err)
	}
}

type failingDismissalDatabase struct {
	Database
	err error
}

func (d failingDismissalDatabase) Run(sql string, parameters ...SqlParameter) (WriteResult, error) {
	if strings.HasPrefix(strings.TrimSpace(sql), "INSERT INTO dismissed_occurrence") {
		return WriteResult{}, d.err
	}
	return d.Database.Run(sql, parameters...)
}

func TestOnCallPeriodRepository(t *testing.T) {
	t.Run("round-trips feed provenance and last-fed range", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		values := repositoryPeriod
		values.FeedKey = "series-1|2026-04-27T00:00"
		values.LastFedStartDateTime = "2026-04-27T00:00"
		values.LastFedEndDateTime = "2026-05-04T00:00"

		created, err := store.Periods.Create(values)
		if err != nil {
			t.Fatal(err)
		}
		found, err := store.Periods.FindById(created.ID)
		if err != nil {
			t.Fatal(err)
		}
		want := usecase.PeriodRow{
			ID:                   created.ID,
			StartDateTime:        values.StartDateTime,
			EndDateTime:          values.EndDateTime,
			CreatedAt:            values.CreatedAt,
			FeedKey:              values.FeedKey,
			LastFedStartDateTime: values.LastFedStartDateTime,
			LastFedEndDateTime:   values.LastFedEndDateTime,
		}
		if found == nil || !reflect.DeepEqual(*found, want) {
			t.Errorf("found = %+v, want %+v", found, want)
		}
	})

	t.Run("reads empty provenance from a hand-made period", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		created, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}
		if created.FeedKey != "" || created.LastFedStartDateTime != "" || created.LastFedEndDateTime != "" {
			t.Errorf("provenance = (%q, %q, %q), want empty strings", created.FeedKey, created.LastFedStartDateTime, created.LastFedEndDateTime)
		}
	})

	t.Run("creates a period, returns it as stored and lists it", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		created, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}
		want := usecase.PeriodRow{
			ID:            created.ID,
			StartDateTime: repositoryPeriod.StartDateTime,
			EndDateTime:   repositoryPeriod.EndDateTime,
			CreatedAt:     repositoryPeriod.CreatedAt,
		}
		if !reflect.DeepEqual(*created, want) {
			t.Errorf("created = %+v, want %+v", *created, want)
		}
		found, err := store.Periods.FindById(created.ID)
		if err != nil || found == nil || !reflect.DeepEqual(*found, *created) {
			t.Errorf("find = (%+v, %v), want %+v", found, err, created)
		}
		all, err := store.Periods.FindAll()
		if err != nil || !reflect.DeepEqual(all, []usecase.PeriodRow{*created}) {
			t.Errorf("all = (%+v, %v), want [%+v]", all, err, created)
		}
	})

	t.Run("orders the list by start date", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		later, err := store.Periods.Create(usecase.PeriodColumns{
			StartDateTime: "2026-05-04T00:00",
			EndDateTime:   "2026-05-11T00:00",
			CreatedAt:     "2026-04-20T10:00",
		})
		if err != nil {
			t.Fatal(err)
		}
		earlier, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}

		all, err := store.Periods.FindAll()
		if err != nil {
			t.Fatal(err)
		}
		ids := []int{}
		for _, row := range all {
			ids = append(ids, row.ID)
		}
		if !reflect.DeepEqual(ids, []int{earlier.ID, later.ID}) {
			t.Errorf("ids = %v, want [%d %d]", ids, earlier.ID, later.ID)
		}
	})

	t.Run("deletes a period and reports whether anything was deleted", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		period, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}

		deleted, err := store.Periods.DeleteById(period.ID)
		if err != nil || !deleted {
			t.Fatalf("delete = (%v, %v), want true", deleted, err)
		}
		found, err := store.Periods.FindById(period.ID)
		if err != nil || found != nil {
			t.Errorf("find after delete = (%+v, %v), want nil", found, err)
		}
		deleted, err = store.Periods.DeleteById(period.ID)
		if err != nil || deleted {
			t.Errorf("second delete = (%v, %v), want false", deleted, err)
		}
	})

	t.Run("deletes the period's holidays and incidents through the cascade", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		period, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := store.Holidays.Create(usecase.HolidayValues{
			OnCallPeriodID: period.ID, Name: "Koningsdag", Date: "2026-04-27",
		}); err != nil {
			t.Fatal(err)
		}
		if _, err := store.Database.Run(
			`INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
			 VALUES (?, ?, ?, ?, ?)`,
			period.ID, "INC-1 Database failover",
			"2026-04-28T02:00", "2026-04-28T04:00", "2026-04-28T05:00",
		); err != nil {
			t.Fatal(err)
		}

		if _, err := store.Periods.DeleteById(period.ID); err != nil {
			t.Fatal(err)
		}

		holidays, err := store.Holidays.FindByPeriodId(period.ID)
		if err != nil || len(holidays) != 0 {
			t.Errorf("holidays = (%+v, %v), want empty", holidays, err)
		}
		incidents, err := store.Database.All(
			"SELECT id FROM incident WHERE on_call_period_id = ?", period.ID,
		)
		if err != nil || len(incidents) != 0 {
			t.Errorf("incidents = (%+v, %v), want empty", incidents, err)
		}
	})

	t.Run("updates the range without changing imported provenance", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		values := repositoryPeriod
		values.FeedKey = "series-1|2026-04-27T00:00"
		values.LastFedStartDateTime = "2026-04-27T00:00"
		values.LastFedEndDateTime = "2026-05-04T00:00"
		period, err := store.Periods.Create(values)
		if err != nil {
			t.Fatal(err)
		}

		updated, err := store.Periods.Update(period.ID, usecase.PeriodEdits{
			StartDateTime: "2026-04-28T00:00",
			EndDateTime:   "2026-05-05T00:00",
		})
		if err != nil || !updated {
			t.Fatalf("update = (%v, %v), want true", updated, err)
		}
		found, err := store.Periods.FindById(period.ID)
		if err != nil {
			t.Fatal(err)
		}
		want := usecase.PeriodRow{
			ID:                   period.ID,
			StartDateTime:        "2026-04-28T00:00",
			EndDateTime:          "2026-05-05T00:00",
			CreatedAt:            values.CreatedAt,
			FeedKey:              values.FeedKey,
			LastFedStartDateTime: values.LastFedStartDateTime,
			LastFedEndDateTime:   values.LastFedEndDateTime,
		}
		if found == nil || !reflect.DeepEqual(*found, want) {
			t.Errorf("found = %+v, want %+v", found, want)
		}
	})

	t.Run("rewrites the range and leaves the creation time alone", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		period, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}

		updated, err := store.Periods.Update(period.ID, usecase.PeriodEdits{
			StartDateTime: "2026-04-28T00:00",
			EndDateTime:   "2026-05-05T00:00",
		})
		if err != nil || !updated {
			t.Fatalf("update = (%v, %v), want true", updated, err)
		}
		found, err := store.Periods.FindById(period.ID)
		if err != nil {
			t.Fatal(err)
		}
		want := usecase.PeriodRow{
			ID:            period.ID,
			StartDateTime: "2026-04-28T00:00",
			EndDateTime:   "2026-05-05T00:00",
			CreatedAt:     repositoryPeriod.CreatedAt,
		}
		if found == nil || !reflect.DeepEqual(*found, want) {
			t.Errorf("found = %+v, want %+v", found, want)
		}
	})

	t.Run("reports false when there is no period with that id", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		updated, err := store.Periods.Update(999, usecase.PeriodEdits{
			StartDateTime: repositoryPeriod.StartDateTime,
			EndDateTime:   repositoryPeriod.EndDateTime,
		})
		if err != nil || updated {
			t.Fatalf("update = (%v, %v), want false", updated, err)
		}
	})

	t.Run("counts every period, not just the ones on a page", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		count, err := store.Periods.Count()
		if err != nil || count != 0 {
			t.Fatalf("empty count = (%d, %v), want 0", count, err)
		}
		if _, err := store.Periods.Create(repositoryPeriod); err != nil {
			t.Fatal(err)
		}
		if _, err := store.Periods.Create(usecase.PeriodColumns{
			StartDateTime: "2026-05-04T00:00",
			EndDateTime:   "2026-05-11T00:00",
			CreatedAt:     "2026-04-20T10:00",
		}); err != nil {
			t.Fatal(err)
		}

		count, err = store.Periods.Count()
		if err != nil || count != 2 {
			t.Fatalf("count = (%d, %v), want 2", count, err)
		}
	})

	t.Run("pages in the order it is asked for, and only that order", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		first, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}
		second, err := store.Periods.Create(usecase.PeriodColumns{
			StartDateTime: "2026-05-04T00:00",
			EndDateTime:   "2026-05-11T00:00",
			CreatedAt:     "2026-04-20T10:00",
		})
		if err != nil {
			t.Fatal(err)
		}
		third, err := store.Periods.Create(usecase.PeriodColumns{
			StartDateTime: "2026-05-11T00:00",
			EndDateTime:   "2026-05-18T00:00",
			CreatedAt:     "2026-04-20T10:00",
		})
		if err != nil {
			t.Fatal(err)
		}

		page, err := store.Periods.FindPage(2, 0, []usecase.SortOrder{
			{Field: "createdAt", Direction: usecase.SortDescending},
			{Field: "id", Direction: usecase.SortAscending},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(page) != 2 || page[0].ID != first.ID || page[1].ID != second.ID {
			t.Errorf("page = %+v, want first two ids", page)
		}

		rest, err := store.Periods.FindPage(2, 2, []usecase.SortOrder{
			{Field: "startDateTime", Direction: usecase.SortAscending},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(rest) != 1 || rest[0].ID != third.ID {
			t.Errorf("rest = %+v, want only third", rest)
		}
	})

	t.Run("refuses a sort field it has no column for, rather than interpolating it", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		_, err := store.Periods.FindPage(20, 0, []usecase.SortOrder{
			{Field: "id; DROP TABLE on_call_period", Direction: usecase.SortAscending},
		})
		if err == nil || !strings.Contains(err.Error(), "cannot sort on id; DROP TABLE on_call_period") {
			t.Fatalf("error = %v, want unknown column refusal", err)
		}
	})

	t.Run("treats periods that only touch at the boundary as not overlapping", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		period, err := store.Periods.Create(repositoryPeriod)
		if err != nil {
			t.Fatal(err)
		}

		cases := []struct {
			name      string
			start     string
			end       string
			excludeID *int
			want      bool
		}{
			{"touching at the end", repositoryPeriod.EndDateTime, "2026-05-11T00:00", nil, false},
			{"touching at the start", "2026-04-20T00:00", repositoryPeriod.StartDateTime, nil, false},
			{"inside", "2026-04-27T00:00", "2026-04-27T01:00", nil, true},
			{"same range excluding itself", "2026-04-20T00:00", "2026-05-11T00:00", &period.ID, false},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				got, err := store.Periods.ExistsOverlapping(tc.start, tc.end, tc.excludeID)
				if err != nil {
					t.Fatal(err)
				}
				if got != tc.want {
					t.Errorf("overlap = %v, want %v", got, tc.want)
				}
			})
		}
	})
}

func TestOnCallPeriodRepositoryFindByFeedKey(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	values.LastFedStartDateTime = values.StartDateTime
	values.LastFedEndDateTime = values.EndDateTime
	created, err := store.Periods.Create(values)
	if err != nil {
		t.Fatal(err)
	}

	found, err := store.Periods.FindByFeedKey(values.FeedKey)
	if err != nil || found == nil || !reflect.DeepEqual(*found, *created) {
		t.Errorf("find by feed key = (%+v, %v), want %+v", found, err, created)
	}
	for _, key := range []string{"absent", ""} {
		missing, err := store.Periods.FindByFeedKey(key)
		if err != nil || missing != nil {
			t.Errorf("find by feed key %q = (%+v, %v), want nil", key, missing, err)
		}
	}
}

func TestOnCallPeriodRepositoryFollowFeedRange(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	values := repositoryPeriod
	values.FeedKey = "series-1|2026-04-27T00:00"
	values.LastFedStartDateTime = values.StartDateTime
	values.LastFedEndDateTime = values.EndDateTime
	created, err := store.Periods.Create(values)
	if err != nil {
		t.Fatal(err)
	}

	updated, err := store.Periods.FollowFeedRange(created.ID, "2026-04-28T00:00", "2026-05-05T00:00")
	if err != nil || !updated {
		t.Fatalf("follow = (%v, %v), want true", updated, err)
	}
	found, err := store.Periods.FindById(created.ID)
	if err != nil {
		t.Fatal(err)
	}
	want := usecase.PeriodRow{
		ID: created.ID, StartDateTime: "2026-04-28T00:00", EndDateTime: "2026-05-05T00:00",
		CreatedAt: values.CreatedAt, FeedKey: values.FeedKey,
		LastFedStartDateTime: "2026-04-28T00:00", LastFedEndDateTime: "2026-05-05T00:00",
	}
	if found == nil || !reflect.DeepEqual(*found, want) {
		t.Errorf("found = %+v, want %+v", found, want)
	}

	updated, err = store.Periods.FollowFeedRange(999, "2026-04-28T00:00", "2026-05-05T00:00")
	if err != nil || updated {
		t.Errorf("follow unknown id = (%v, %v), want false", updated, err)
	}
}
