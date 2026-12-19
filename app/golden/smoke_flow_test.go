package golden

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
	"github.com/marcelorodrigo/duty-tracker/app/internal/store"
)

// TestSmokeFlowThroughRealServices proves the in-app smoke's expected figures and report shape
// through the real store and IPC service methods, for a fresh migration seed and for a copy of a
// pre-existing v3 database (#769).
func TestSmokeFlowThroughRealServices(t *testing.T) {
	legacy, err := os.ReadFile("../internal/store/testdata/legacy-v3.db")
	if err != nil {
		t.Fatalf("read legacy fixture: %v", err)
	}

	for _, existing := range []bool{false, true} {
		name := "fresh store"
		if existing {
			name = "pre-existing database"
		}
		t.Run(name, func(t *testing.T) {
			runSmokeFlow(t, existing, legacy)
		})
	}
}

type smokeServices struct {
	profiles     *ipc.ProfileService
	setup        *ipc.SetupService
	periods      *ipc.OnCallPeriodService
	incidents    *ipc.IncidentService
	calculations *ipc.OnCallPeriodCalculationService
}

func runSmokeFlow(t *testing.T, existing bool, legacy []byte) {
	t.Helper()

	opened := openSmokeStore(t, existing, legacy)
	clock, err := domain.FixedClockFromString(fixtureClock)
	if err != nil {
		t.Fatal(err)
	}
	services := smokeServices{
		profiles: ipc.NewProfileService(opened.Profile, clock, nil),
		setup:    ipc.NewSetupService(opened.Setup, opened.State, clock, opened.Settings, nil, ipc.SetupLifecycle{}),
		periods:  ipc.NewOnCallPeriodService(opened.Periods, opened.Holidays, clock, opened.Database),
		incidents: ipc.NewIncidentService(
			opened.Incidents, opened.Periods, opened.Profile, opened.Holidays, opened.Rates, clock,
		),
		calculations: ipc.NewOnCallPeriodCalculationService(
			opened.Periods, opened.Holidays, opened.Profile, opened.Incidents, opened.Rates,
		),
	}

	requireSetupStatus(t, services, existing)
	profile := requireProfile(t, services)
	saveProfile(t, services, existing, profile)
	completeSetup(t, services)
	period := createPeriod(t, services)
	incident := logIncident(t, services, period)
	assertEarningsFigures(t, services, period)
	assertReportFigures(t, services, period, incident)
}

func openSmokeStore(t *testing.T, existing bool, legacy []byte) *store.Store {
	t.Helper()

	file := filepath.Join(t.TempDir(), "Duty Tracker", "duty-tracker.db")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if existing {
		if err := os.WriteFile(file, legacy, 0o644); err != nil {
			t.Fatal(err)
		}
	}

	opened, err := store.OpenStore(store.OpenStoreOptions{File: file})
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() {
		if err := opened.Close(); err != nil {
			t.Errorf("close store: %v", err)
		}
	})

	return opened
}

func requireSetupStatus(t *testing.T, services smokeServices, existing bool) {
	t.Helper()

	status, err := services.setup.Status()
	if err != nil {
		t.Fatalf("setup status: %v", err)
	}
	if existing != status.Completed {
		t.Fatalf("setup completed = %v, want %v", status.Completed, existing)
	}
}

func requireProfile(t *testing.T, services smokeServices) contract.EngineerProfileResponse {
	t.Helper()

	profile, err := services.profiles.Get()
	if err != nil {
		t.Fatalf("profile get: %v", err)
	}
	if profile.ID <= 0 {
		t.Fatalf("profile id = %d", profile.ID)
	}

	return profile
}

func saveProfile(t *testing.T, services smokeServices, existing bool, profile contract.EngineerProfileResponse) {
	t.Helper()

	var input contract.EngineerProfileInput
	label := "wizard profile save"
	if existing {
		label = "normalise profile"
		input = existingProfileInput()
	} else {
		rate := "100.00"
		input = contract.EngineerProfileInput{
			WorkingDays:   profile.WorkingDays,
			WorkStartTime: &profile.WorkStartTime,
			WorkEndTime:   &profile.WorkEndTime,
			HourlyRate:    &rate,
		}
	}

	if _, err := services.profiles.Update(input); err != nil {
		t.Fatalf("%s: %v", label, err)
	}
}

func existingProfileInput() contract.EngineerProfileInput {
	rate, start, end := "100.00", "09:00:00", "17:00:00"
	saturday, sunday := "0.06700", "0.08400"

	return contract.EngineerProfileInput{
		WorkingDays:                           []contract.DayOfWeek{"MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"},
		WorkStartTime:                         &start,
		WorkEndTime:                           &end,
		HourlyRate:                            &rate,
		StandbyWeekdaySaturdayPercentage:      &saturday,
		StandbyWeekdaySundayHolidayPercentage: &sunday,
	}
}

func completeSetup(t *testing.T, services smokeServices) {
	t.Helper()

	completed, err := services.setup.Complete()
	if err != nil {
		t.Fatalf("setup complete: %v", err)
	}
	if !completed.Completed {
		t.Fatalf("setup not completed after complete")
	}
}

func createPeriod(t *testing.T, services smokeServices) contract.OnCallPeriodResponse {
	t.Helper()

	start, end := "2024-01-01T08:00", "2024-01-01T20:00"
	period, err := services.periods.Create(contract.NewOnCallPeriod{
		StartDateTime: &start,
		EndDateTime:   &end,
	})
	if err != nil {
		t.Fatalf("period create: %v", err)
	}

	return period
}

func logIncident(t *testing.T, services smokeServices, period contract.OnCallPeriodResponse) contract.IncidentResponse {
	t.Helper()

	name, start, end := "Database failover", "2024-01-01T19:00", "2024-01-01T20:00"
	incident, err := services.incidents.Log(contract.IncidentLogRequest{
		OnCallPeriodID: period.ID,
		Name:           &name,
		StartDateTime:  &start,
		EndDateTime:    &end,
	})
	if err != nil {
		t.Fatalf("incident log: %v", err)
	}

	return incident
}

func assertEarningsFigures(t *testing.T, services smokeServices, period contract.OnCallPeriodResponse) {
	t.Helper()

	earnings, err := services.calculations.GetEarnings(contract.OnCallPeriodRequest{ID: period.ID})
	if err != nil {
		t.Fatalf("get earnings: %v", err)
	}
	if earnings.GrandTotal != "263.64" {
		t.Errorf("grand total = %q, want 263.64", earnings.GrandTotal)
	}
	if len(earnings.StandbyLines) != 1 || earnings.StandbyLines[0].Amount != "128.64" {
		t.Errorf("standby lines = %+v, want one 128.64 line", earnings.StandbyLines)
	}
	if len(earnings.IncidentLines) != 1 || earnings.IncidentLines[0].Subtotal != "135.00" {
		t.Errorf("incident lines = %+v, want one 135.00 line", earnings.IncidentLines)
	}
}

func assertReportFigures(
	t *testing.T,
	services smokeServices,
	period contract.OnCallPeriodResponse,
	incident contract.IncidentResponse,
) {
	t.Helper()

	report, err := services.calculations.GetReport(contract.OnCallPeriodRequest{ID: period.ID})
	if err != nil {
		t.Fatalf("get report: %v", err)
	}
	assertReportIncidents(t, report, incident)
	assertReportStandby(t, report)
	assertReportOvertime(t, report)
}

func assertReportIncidents(t *testing.T, report contract.OnCallPeriodReport, incident contract.IncidentResponse) {
	t.Helper()

	if report.IncidentCount != 1 || len(report.IncidentIDs) != 1 || report.IncidentIDs[0] != incident.ID {
		t.Errorf("report incidents = %d %v, want [%d]", report.IncidentCount, report.IncidentIDs, incident.ID)
	}
}

func assertReportStandby(t *testing.T, report contract.OnCallPeriodReport) {
	t.Helper()

	if len(report.StandbyLines) != 1 {
		t.Fatalf("report standby lines = %d, want 1", len(report.StandbyLines))
	}
	standby := report.StandbyLines[0]
	if standby.RateType != contract.StandbyRateWeekdaySaturday || standby.Hours != "12.0000" ||
		standby.Date != "2024-01-01" {
		t.Errorf("report standby line = %+v", standby)
	}
}

func assertReportOvertime(t *testing.T, report contract.OnCallPeriodReport) {
	t.Helper()

	if len(report.OvertimeLines) != 2 {
		t.Fatalf("report overtime lines = %d, want 2", len(report.OvertimeLines))
	}
	base := report.OvertimeLines[0]
	if base.IsAllowanceEntry || base.AllowancePercentage != nil || base.Hours != "1.0000" ||
		base.Date != "2024-01-01" {
		t.Errorf("report overtime base line = %+v", base)
	}
	allowance := report.OvertimeLines[1]
	if !allowance.IsAllowanceEntry || allowance.AllowancePercentage == nil ||
		*allowance.AllowancePercentage != "35.0000" || allowance.Hours != "1.0000" ||
		allowance.Date != "2024-01-01" {
		t.Errorf("report overtime allowance line = %+v", allowance)
	}
}
