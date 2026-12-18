package store

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

func TestEngineerProfileRepository(t *testing.T) {
	t.Run("reads the seeded profile back in the format the columns store", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		profile, err := store.Profile.Find()
		if err != nil {
			t.Fatalf("find profile: %v", err)
		}
		if profile == nil {
			t.Fatal("seeded profile missing")
		}
		if profile.WorkingDays != "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY" ||
			profile.HourlyRate != "1.00" ||
			profile.StandbyWeekdaySaturdayPct != "0.06700" {
			t.Errorf("seeded profile = %+v", profile)
		}
	})

	t.Run("updates every editable column and keeps the row's creation time", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		existing, err := store.Profile.Find()
		if err != nil || existing == nil {
			t.Fatalf("find profile = (%+v, %v)", existing, err)
		}
		feed := "https://example.test/feed.ics"
		updated, err := store.Profile.Update(existing.ID, usecase.ProfileColumns{
			WorkingDays:               "SATURDAY,SUNDAY",
			WorkStartTime:             "07:30:00",
			WorkEndTime:               "19:45:00",
			HourlyRate:                "42.50",
			StandbyWeekdaySaturdayPct: "0.07000",
			StandbySundayHolidayPct:   "0.09000",
			CalendarFeedURL:           &feed,
		})
		if err != nil {
			t.Fatalf("update profile: %v", err)
		}
		if !updated {
			t.Fatal("update = false, want true")
		}

		profile, err := store.Profile.Find()
		if err != nil || profile == nil {
			t.Fatalf("find updated = (%+v, %v)", profile, err)
		}
		if profile.WorkingDays != "SATURDAY,SUNDAY" ||
			profile.WorkStartTime != "07:30:00" ||
			profile.WorkEndTime != "19:45:00" ||
			profile.HourlyRate != "42.50" ||
			profile.StandbyWeekdaySaturdayPct != "0.07000" ||
			profile.StandbySundayHolidayPct != "0.09000" ||
			profile.CalendarFeedURL == nil || *profile.CalendarFeedURL != feed ||
			profile.CreatedAt != existing.CreatedAt {
			t.Errorf("updated profile = %+v", profile)
		}
	})

	t.Run("reports false when there is no profile with that id", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		updated, err := store.Profile.Update(999, usecase.ProfileColumns{
			WorkingDays:               "MONDAY",
			WorkStartTime:             "09:00:00",
			WorkEndTime:               "17:00:00",
			HourlyRate:                "1.00",
			StandbyWeekdaySaturdayPct: "0.06700",
			StandbySundayHolidayPct:   "0.08400",
		})
		if err != nil {
			t.Fatalf("update missing: %v", err)
		}
		if updated {
			t.Fatal("update missing = true, want false")
		}
	})

	t.Run("creates a profile and returns it as stored, with the id the database assigned", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if _, err := store.Database.Run("DELETE FROM engineer_profile"); err != nil {
			t.Fatalf("delete seeded profile: %v", err)
		}

		created, err := store.Profile.Create(usecase.ProfileColumns{
			WorkingDays:               "FRIDAY,MONDAY",
			WorkStartTime:             "09:00:00",
			WorkEndTime:               "17:00:00",
			HourlyRate:                "1.00",
			StandbyWeekdaySaturdayPct: "0.06700",
			StandbySundayHolidayPct:   "0.08400",
		}, "2026-04-20T10:00")
		if err != nil {
			t.Fatalf("create profile: %v", err)
		}

		want := usecase.ProfileRow{
			ID:                        1,
			WorkingDays:               "FRIDAY,MONDAY",
			WorkStartTime:             "09:00:00",
			WorkEndTime:               "17:00:00",
			HourlyRate:                "1.00",
			StandbyWeekdaySaturdayPct: "0.06700",
			StandbySundayHolidayPct:   "0.08400",
			CalendarFeedURL:           nil,
			CreatedAt:                 "2026-04-20T10:00",
		}
		if *created != want {
			t.Errorf("created = %+v, want %+v", *created, want)
		}

		found, err := store.Profile.Find()
		if err != nil || found == nil || *found != *created {
			t.Errorf("find = (%+v, %v), want %+v", found, err, created)
		}
	})

	t.Run("deletes the profile and reports whether anything was deleted", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		deleted, err := store.Profile.DeleteById(1)
		if err != nil || !deleted {
			t.Fatalf("delete = (%v, %v), want true", deleted, err)
		}
		found, err := store.Profile.Find()
		if err != nil || found != nil {
			t.Fatalf("find after delete = (%+v, %v), want nil", found, err)
		}
		deleted, err = store.Profile.DeleteById(1)
		if err != nil || deleted {
			t.Fatalf("second delete = (%v, %v), want false", deleted, err)
		}
	})
}
