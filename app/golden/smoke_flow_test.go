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
// through the real store and IPC service methods, for a fresh migration seed and for a copy of the
// pre-existing Electron 0.1.11 database (#769).
func TestSmokeFlowThroughRealServices(t *testing.T) {
	legacy, err := os.ReadFile("../internal/store/testdata/electron-0.1.11.db")
	if err != nil {
		t.Fatalf("read legacy fixture: %v", err)
	}

	for _, existing := range []bool{false, true} {
		name := "fresh store"
		if existing {
			name = "pre-existing database"
		}
		t.Run(name, func(t *testing.T) {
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

			clock, err := domain.FixedClockFromString(fixtureClock)
			if err != nil {
				t.Fatal(err)
			}
			profiles := ipc.NewProfileService(opened.Profile, clock)
			setup := ipc.NewSetupService(opened.Setup, opened.State, clock, opened.Settings, nil, ipc.SetupLifecycle{})
			periods := ipc.NewOnCallPeriodService(opened.Periods, opened.Holidays, clock, opened.Database)
			incidents := ipc.NewIncidentService(
				opened.Incidents, opened.Periods, opened.Profile, opened.Holidays, opened.Rates, clock,
			)
			calculations := ipc.NewOnCallPeriodCalculationService(
				opened.Periods, opened.Holidays, opened.Profile, opened.Incidents, opened.Rates,
			)

			status, err := setup.Status()
			if err != nil {
				t.Fatalf("setup status: %v", err)
			}
			if existing != status.Completed {
				t.Fatalf("setup completed = %v, want %v", status.Completed, existing)
			}

			profile, err := profiles.Get()
			if err != nil {
				t.Fatalf("profile get: %v", err)
			}
			if profile.ID <= 0 {
				t.Fatalf("profile id = %d", profile.ID)
			}

			if existing {
				outRate := "100.00"
				outStart := "09:00:00"
				outEnd := "17:00:00"
				saturday := "0.06700"
				sunday := "0.08400"
				if _, err := profiles.Update(contract.EngineerProfileInput{
					WorkingDays: []contract.DayOfWeek{
						"MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY",
					},
					WorkStartTime:                         &outStart,
					WorkEndTime:                           &outEnd,
					HourlyRate:                            &outRate,
					StandbyWeekdaySaturdayPercentage:      &saturday,
					StandbyWeekdaySundayHolidayPercentage: &sunday,
				}); err != nil {
					t.Fatalf("normalise profile: %v", err)
				}
			} else {
				rate := "100.00"
				if _, err := profiles.Update(contract.EngineerProfileInput{
					WorkingDays:   profile.WorkingDays,
					WorkStartTime: &profile.WorkStartTime,
					WorkEndTime:   &profile.WorkEndTime,
					HourlyRate:    &rate,
				}); err != nil {
					t.Fatalf("wizard profile save: %v", err)
				}
			}

			completed, err := setup.Complete()
			if err != nil {
				t.Fatalf("setup complete: %v", err)
			}
			if !completed.Completed {
				t.Fatalf("setup not completed after complete")
			}

			periodStart := "2024-01-01T08:00"
			periodEnd := "2024-01-01T20:00"
			period, err := periods.Create(contract.NewOnCallPeriod{
				StartDateTime: &periodStart,
				EndDateTime:   &periodEnd,
			})
			if err != nil {
				t.Fatalf("period create: %v", err)
			}

			incidentName := "Database failover"
			incidentStart := "2024-01-01T19:00"
			incidentEnd := "2024-01-01T20:00"
			incident, err := incidents.Log(contract.IncidentLogRequest{
				OnCallPeriodID: period.ID,
				Name:           &incidentName,
				StartDateTime:  &incidentStart,
				EndDateTime:    &incidentEnd,
			})
			if err != nil {
				t.Fatalf("incident log: %v", err)
			}

			earnings, err := calculations.GetEarnings(contract.OnCallPeriodRequest{ID: period.ID})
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

			report, err := calculations.GetReport(contract.OnCallPeriodRequest{ID: period.ID})
			if err != nil {
				t.Fatalf("get report: %v", err)
			}
			if report.IncidentCount != 1 || len(report.IncidentIDs) != 1 || report.IncidentIDs[0] != incident.ID {
				t.Errorf("report incidents = %d %v, want [%d]", report.IncidentCount, report.IncidentIDs, incident.ID)
			}
			if len(report.StandbyLines) != 1 {
				t.Fatalf("report standby lines = %d, want 1", len(report.StandbyLines))
			}
			standby := report.StandbyLines[0]
			if standby.RateType != contract.StandbyRateWeekdaySaturday || standby.Hours != "12.0000" ||
				standby.Date != "2024-01-01" {
				t.Errorf("report standby line = %+v", standby)
			}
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
		})
	}
}
