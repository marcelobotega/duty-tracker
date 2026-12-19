package ipc

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

const profileStamp = "2026-01-05T14:00"

func stringRef(value string) *string { return &value }

var seededProfileResponse = contract.EngineerProfileResponse{
	ID:                                    1,
	WorkingDays:                           []contract.DayOfWeek{"MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"},
	WorkStartTime:                         "09:00:00",
	WorkEndTime:                           "17:00:00",
	HourlyRate:                            "1.00",
	StandbyWeekdaySaturdayPercentage:      "0.06700",
	StandbyWeekdaySundayHolidayPercentage: "0.08400",
	CalendarFeedURL:                       nil,
}

func newProfileFixture(t *testing.T) *ProfileService {
	t.Helper()

	return NewProfileService(
		newFakeProfileRepository(),
		fixedClockAt(t, "2026-01-05T13:00:00Z"),
		nil,
	)
}

func TestProfileGetOperation(t *testing.T) {
	t.Run("reads the seeded profile", func(t *testing.T) {
		service := newProfileFixture(t)

		got, err := service.Get()
		if err != nil {
			t.Fatalf("Get: %v", err)
		}
		assertProfile(t, got, seededProfileResponse)
	})

	t.Run("reports PROFILE_MISSING when the row is gone", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		_, err := service.Get()
		refusal := appError(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "No engineer profile found to delete" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestProfileCrudOperations(t *testing.T) {
	t.Run("create applies the defaults and answers the days in calendar order", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		got, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"FRIDAY", "MONDAY", "FRIDAY"},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		want := contract.EngineerProfileResponse{
			ID:                                    1,
			WorkingDays:                           []contract.DayOfWeek{"MONDAY", "FRIDAY"},
			WorkStartTime:                         "09:00:00",
			WorkEndTime:                           "17:00:00",
			HourlyRate:                            "1.00",
			StandbyWeekdaySaturdayPercentage:      "0.06700",
			StandbyWeekdaySundayHolidayPercentage: "0.08400",
			CalendarFeedURL:                       nil,
		}
		assertProfile(t, got, want)

		row, _ := repo.Find()
		if row == nil || row.WorkingDays != "FRIDAY,MONDAY" || row.CreatedAt != profileStamp {
			t.Errorf("stored row = %+v", row)
		}
	})

	t.Run("create rounds the decimals to the scale the columns keep", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		got, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:                           []contract.DayOfWeek{"MONDAY"},
			WorkStartTime:                         stringRef("08:30:00"),
			WorkEndTime:                           stringRef("16:45:00"),
			HourlyRate:                            stringRef("42.567"),
			StandbyWeekdaySaturdayPercentage:      stringRef("0.0666666"),
			StandbyWeekdaySundayHolidayPercentage: stringRef("0.09"),
		})
		if err != nil {
			t.Fatal(err)
		}
		if got.HourlyRate != "42.57" || got.StandbyWeekdaySaturdayPercentage != "0.06667" ||
			got.StandbyWeekdaySundayHolidayPercentage != "0.09000" {
			t.Errorf("decimals = %+v", got)
		}
	})

	t.Run("create refuses a second profile", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"MONDAY"},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "PROFILE_ALREADY_EXISTS" || refusal.Message != "An engineer profile already exists" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses an empty working-day set naming the field", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_PROFILE" ||
			refusal.Message != "At least one working day must be specified" ||
			len(refusal.Details) != 1 ||
			refusal.Details[0] != (domain.FieldIssue{
				Field:   "workingDays",
				Message: "At least one working day must be specified",
			}) {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses a work window that does not advance", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"MONDAY"},
			WorkStartTime: stringRef("17:00:00"),
			WorkEndTime:   stringRef("09:00:00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_PROFILE" ||
			refusal.Message != "workEndTime must be after workStartTime" ||
			len(refusal.Details) != 1 || refusal.Details[0].Field != "workEndTime" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses an hourly rate that is not greater than one", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"MONDAY"},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
			HourlyRate:    stringRef("1.00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_HOURLY_RATE" ||
			refusal.Message != "Hourly rate must be greater than 1" ||
			len(refusal.Details) != 1 || refusal.Details[0].Field != "hourlyRate" ||
			refusal.Details[0].Message != "Hourly rate must be greater than 1" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses a standby percentage below the floor", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:                           []contract.DayOfWeek{"MONDAY"},
			WorkStartTime:                         stringRef("09:00:00"),
			WorkEndTime:                           stringRef("17:00:00"),
			StandbyWeekdaySundayHolidayPercentage: stringRef("0.00090"),
		})
		refusal := appError(t, err)
		message := "standbyWeekdaySundayHolidayPercentage must be at least 0.001 when provided"
		if refusal.Code != "INVALID_STANDBY_PERCENTAGE" || refusal.Message != message ||
			len(refusal.Details) != 1 ||
			refusal.Details[0].Field != "standbyWeekdaySundayHolidayPercentage" ||
			refusal.Details[0].Message != message {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("create refuses a feed URL outside the incident.io host and stores the trimmed one", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:     []contract.DayOfWeek{"MONDAY"},
			WorkStartTime:   stringRef("09:00:00"),
			WorkEndTime:     stringRef("17:00:00"),
			CalendarFeedURL: stringRef("https://calendar.google.com/feed.ics"),
		})
		refusal := appError(t, err)
		message := "Calendar feed URL host must be app.incident.io"
		if refusal.Code != "INVALID_CALENDAR_FEED_URL" || refusal.Message != message ||
			len(refusal.Details) != 1 || refusal.Details[0].Field != "calendarFeedUrl" ||
			refusal.Details[0].Message != message {
			t.Errorf("refusal = %+v", refusal)
		}

		got, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:     []contract.DayOfWeek{"MONDAY"},
			WorkStartTime:   stringRef("09:00:00"),
			WorkEndTime:     stringRef("17:00:00"),
			CalendarFeedURL: stringRef("  https://app.incident.io/feed/abc.ics  "),
		})
		if err != nil {
			t.Fatal(err)
		}
		if got.CalendarFeedURL == nil || *got.CalendarFeedURL != "https://app.incident.io/feed/abc.ics" {
			t.Errorf("calendarFeedUrl = %v, want trimmed", got.CalendarFeedURL)
		}
	})

	t.Run("update writes the values it is given and answers calendar order", func(t *testing.T) {
		service := newProfileFixture(t)

		got, err := service.Update(contract.EngineerProfileInput{
			WorkingDays:                           []contract.DayOfWeek{"SUNDAY", "MONDAY", "SUNDAY"},
			WorkStartTime:                         stringRef("07:00:00"),
			WorkEndTime:                           stringRef("19:00:00"),
			HourlyRate:                            stringRef("15.50"),
			StandbyWeekdaySaturdayPercentage:      stringRef("0.07100"),
			StandbyWeekdaySundayHolidayPercentage: stringRef("0.08900"),
			CalendarFeedURL:                       stringRef("https://app.incident.io/feed/rotation.ics"),
		})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.EngineerProfileResponse{
			ID:                                    1,
			WorkingDays:                           []contract.DayOfWeek{"MONDAY", "SUNDAY"},
			WorkStartTime:                         "07:00:00",
			WorkEndTime:                           "19:00:00",
			HourlyRate:                            "15.50",
			StandbyWeekdaySaturdayPercentage:      "0.07100",
			StandbyWeekdaySundayHolidayPercentage: "0.08900",
			CalendarFeedURL:                       stringRef("https://app.incident.io/feed/rotation.ics"),
		}
		assertProfile(t, got, want)
	})

	t.Run("update keeps omitted values and clears a blank feed URL", func(t *testing.T) {
		repo := newFakeProfileRepository()
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)
		feed := "https://app.incident.io/feed/kept.ics"
		if _, err := repo.Update(1, usecase.ProfileColumns{
			WorkingDays:               "MONDAY",
			WorkStartTime:             "09:00:00",
			WorkEndTime:               "17:00:00",
			HourlyRate:                "50.00",
			StandbyWeekdaySaturdayPct: "0.07000",
			StandbySundayHolidayPct:   "0.09000",
			CalendarFeedURL:           &feed,
		}); err != nil {
			t.Fatal(err)
		}

		got, err := service.Update(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"MONDAY"},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		if err != nil {
			t.Fatal(err)
		}
		if got.HourlyRate != "50.00" ||
			got.StandbyWeekdaySaturdayPercentage != "0.07000" ||
			got.StandbyWeekdaySundayHolidayPercentage != "0.09000" ||
			got.CalendarFeedURL == nil || *got.CalendarFeedURL != feed {
			t.Errorf("kept values = %+v", got)
		}

		cleared, err := service.Update(contract.EngineerProfileInput{
			WorkingDays:     []contract.DayOfWeek{"MONDAY"},
			WorkStartTime:   stringRef("09:00:00"),
			WorkEndTime:     stringRef("17:00:00"),
			CalendarFeedURL: stringRef("   "),
		})
		if err != nil {
			t.Fatal(err)
		}
		if cleared.CalendarFeedURL != nil {
			t.Errorf("calendarFeedUrl = %q, want nil", *cleared.CalendarFeedURL)
		}
	})

	t.Run("update refuses an invalid field before looking up the row", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		_, err := service.Update(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "INVALID_PROFILE" || refusal.Details[0].Field != "workingDays" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("update reports PROFILE_MISSING when there is no row to write", func(t *testing.T) {
		repo := newFakeProfileRepository()
		_, _ = repo.DeleteById(1)
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		_, err := service.Update(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"MONDAY"},
			WorkStartTime: stringRef("09:00:00"),
			WorkEndTime:   stringRef("17:00:00"),
		})
		refusal := appError(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "No engineer profile found to delete" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("delete removes the row and reports PROFILE_MISSING when there is nothing to delete", func(t *testing.T) {
		repo := newFakeProfileRepository()
		service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), nil)

		if err := service.Delete(); err != nil {
			t.Fatalf("Delete: %v", err)
		}
		row, _ := repo.Find()
		if row != nil {
			t.Fatalf("profile after delete = %+v, want nil", row)
		}

		refusal := appError(t, service.Delete())
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "No engineer profile found to delete" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("profile input validation refuses malformed wire values before the domain runs", func(t *testing.T) {
		service := newProfileFixture(t)

		_, err := service.Create(contract.EngineerProfileInput{
			WorkingDays:   []contract.DayOfWeek{"FUNDAY"},
			WorkStartTime: stringRef("09:00"),
			WorkEndTime:   stringRef("17:00:00"),
			HourlyRate:    stringRef("1"),
		})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || refusal.Message != domain.ValidationFailedMessage {
			t.Fatalf("refusal = %+v", refusal)
		}
		wantFields := []domain.FieldIssue{
			{Field: "workingDays.0", Message: dayOfWeekOptions},
			{Field: "workStartTime", Message: "Expected HH:MM:SS"},
			{Field: "hourlyRate", Message: "Expected an exact decimal, such as 1.00"},
		}
		assertProfile(t, refusal.Details, wantFields)
	})
}

func TestProfileSavedCallbackRunsOnlyAfterCreateAndUpdate(t *testing.T) {
	repo := newFakeProfileRepository()
	_, _ = repo.DeleteById(1)
	feedURL := "https://app.incident.io/feed.ics"
	var saved []*string
	service := NewProfileService(repo, fixedClockAt(t, "2026-01-05T13:00:00Z"), func(url *string) {
		saved = append(saved, url)
	})
	input := contract.EngineerProfileInput{
		WorkingDays:     []contract.DayOfWeek{"MONDAY"},
		WorkStartTime:   stringRef("09:00:00"),
		WorkEndTime:     stringRef("17:00:00"),
		CalendarFeedURL: &feedURL,
	}
	if _, err := service.Create(input); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Update(input); err != nil {
		t.Fatal(err)
	}
	if err := service.Delete(); err != nil {
		t.Fatal(err)
	}
	if len(saved) != 2 || saved[0] == nil || *saved[0] != feedURL || saved[1] == nil || *saved[1] != feedURL {
		t.Fatalf("saved URLs = %v, want the URL from Create and Update only", saved)
	}
}
