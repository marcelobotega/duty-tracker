package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

var calculateProfile = ProfileRow{
	ID:                        1,
	WorkingDays:               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
	WorkStartTime:             "09:00:00",
	WorkEndTime:               "17:00:00",
	HourlyRate:                "10.00",
	StandbyWeekdaySaturdayPct: "0.06700",
	StandbySundayHolidayPct:   "0.08400",
}

// allowanceRate builds one OVERTIME_ALLOWANCE row the way the store hands it over.
func allowanceRate(dayType, timeFrom, timeTo, percentage string, id int) RateRow {
	label := dayType + " " + timeFrom + "-" + timeTo
	dayTypeValue := dayType
	from := timeFrom
	to := timeTo

	return RateRow{
		ID:              id,
		RateCategory:    contract.RateCategoryOvertimeAllowance,
		OvertimeDayType: &dayTypeValue,
		Label:           label,
		TimeFrom:        &from,
		TimeTo:          &to,
		Percentage:      percentage,
	}
}

var calculationRates = []RateRow{
	allowanceRate("WEEKDAY", "04:00:00", "05:00:00", "50.0000", 10),
	allowanceRate("WEEKDAY", "05:00:00", "06:00:00", "50.0000", 11),
	allowanceRate("WEEKDAY", "06:00:00", "18:00:00", "0.0000", 12),
	allowanceRate("SATURDAY", "10:00:00", "11:00:00", "50.0000", 13),
	allowanceRate("SUNDAY_HOLIDAY", "10:00:00", "11:00:00", "100.0000", 14),
}

func calculationIncident(overrides IncidentRow) IncidentRow {
	incident := IncidentRow{
		ID:             1,
		OnCallPeriodID: 1,
		Name:           "INC-1981 Users cannot order picanha",
		StartDateTime:  "2025-12-01T04:00",
		EndDateTime:    "2025-12-01T06:00",
		CreatedAt:      "2026-01-05T14:00",
	}
	if overrides.ID != 0 {
		incident.ID = overrides.ID
	}
	if overrides.OnCallPeriodID != 0 {
		incident.OnCallPeriodID = overrides.OnCallPeriodID
	}
	if overrides.Name != "" {
		incident.Name = overrides.Name
	}
	if overrides.StartDateTime != "" {
		incident.StartDateTime = overrides.StartDateTime
	}
	if overrides.EndDateTime != "" {
		incident.EndDateTime = overrides.EndDateTime
	}
	return incident
}

type calculationIncidentFinder struct {
	incident *IncidentRow
	calls    int
}

func (f *calculationIncidentFinder) FindById(id int) (*IncidentRow, error) {
	f.calls++
	if f.incident == nil || f.incident.ID != id {
		return nil, nil
	}
	row := *f.incident
	return &row, nil
}

type calculationProfileReader struct {
	profile *ProfileRow
	reads   int
}

func (r *calculationProfileReader) Find() (*ProfileRow, error) {
	r.reads++
	if r.profile == nil {
		return nil, nil
	}
	row := *r.profile
	return &row, nil
}

type calculationHolidayReader struct {
	rows  []HolidayRow
	reads int
}

func (r *calculationHolidayReader) FindByPeriodId(periodID int) ([]HolidayRow, error) {
	r.reads++
	return append([]HolidayRow(nil), r.rows...), nil
}

type calculationRateReader struct {
	rates []RateRow
	reads int
}

func (r *calculationRateReader) FindByCategory(category string) ([]RateRow, error) {
	r.reads++
	rows := make([]RateRow, 0)
	for _, row := range r.rates {
		if row.RateCategory == category {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

type calculationOptions struct {
	incident *IncidentRow
	profile  *ProfileRow
	holidays []HolidayRow
	rates    []RateRow
}

func calculationRequest(options calculationOptions) func(contract.IncidentRequest) (contract.OvertimeEntries, error) {
	incidents := &calculationIncidentFinder{incident: options.incident}
	profiles := &calculationProfileReader{profile: options.profile}
	holidayReader := &calculationHolidayReader{rows: options.holidays}
	rateReader := &calculationRateReader{rates: options.rates}

	return CalculateIncidentOvertime(incidents, profiles, holidayReader, rateReader)
}

func overtimeEntryPointers(overtimeHours, allowanceHours, allowancePercentage string) (*string, *string, *string) {
	var overtime *string
	var allowance *string
	var percentage *string
	if overtimeHours != "" {
		value := overtimeHours
		overtime = &value
	}
	if allowanceHours != "" {
		value := allowanceHours
		allowance = &value
	}
	if allowancePercentage != "" {
		value := allowancePercentage
		percentage = &value
	}
	return overtime, allowance, percentage
}

func overtimeContractEntry(
	incidentID int,
	overtimeHours, allowanceHours, allowancePercentage string,
	date, timeFrom, timeTo string,
	isAllowance bool,
) contract.OvertimeEntry {
	overtime, allowance, percentage := overtimeEntryPointers(
		overtimeHours,
		allowanceHours,
		allowancePercentage,
	)
	return contract.OvertimeEntry{
		IncidentID:          incidentID,
		OvertimeHours:       overtime,
		AllowanceHours:      allowance,
		AllowancePercentage: percentage,
		Date:                date,
		TimeFrom:            timeFrom,
		TimeTo:              timeTo,
		IsAllowanceEntry:    isAllowance,
	}
}

func TestCalculateIncidentOvertime(t *testing.T) {
	t.Run("answers the app OvertimeEntriesResponse for the incident’s segments", func(t *testing.T) {
		incident := calculationIncident(IncidentRow{})
		calculate := calculationRequest(calculationOptions{incident: &incident, profile: &calculateProfile, rates: calculationRates})

		got, err := calculate(contract.IncidentRequest{ID: 1})
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OvertimeEntries{
			IncidentID:   1,
			HoursSummary: "2h overtime + 2h 50% allowance",
			Entries: []contract.OvertimeEntry{
				overtimeContractEntry(1, "1.0000", "", "", "2025-12-01", "04:00:00", "05:00:00", false),
				overtimeContractEntry(1, "", "1.0000", "50.0000", "2025-12-01", "04:00:00", "05:00:00", true),
				overtimeContractEntry(1, "1.0000", "", "", "2025-12-01", "05:00:00", "06:00:00", false),
				overtimeContractEntry(1, "", "1.0000", "50.0000", "2025-12-01", "05:00:00", "06:00:00", true),
			},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("refuses an incident entirely inside the profile’s working hours", func(t *testing.T) {
		incident := calculationIncident(IncidentRow{
			StartDateTime: "2025-12-01T10:00",
			EndDateTime:   "2025-12-01T11:30",
		})
		calculate := calculationRequest(calculationOptions{incident: &incident, profile: &calculateProfile, rates: calculationRates})

		_, err := calculate(contract.IncidentRequest{ID: 1})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_DURING_WORKING_HOURS" ||
			refusal.Message != "All hours fall within working hours" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a non-positive id before reading the incident", func(t *testing.T) {
		incident := calculationIncident(IncidentRow{})
		incidents := &calculationIncidentFinder{incident: &incident}
		calculate := CalculateIncidentOvertime(
			incidents,
			&calculationProfileReader{profile: &calculateProfile},
			&calculationHolidayReader{},
			&calculationRateReader{rates: calculationRates},
		)

		_, err := calculate(contract.IncidentRequest{ID: 0})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INVALID_INCIDENT" ||
			refusal.Message != "Incident id must be a positive number" {
			t.Errorf("refusal = %+v", refusal)
		}
		if incidents.calls != 0 {
			t.Errorf("incident lookups = %d, want 0", incidents.calls)
		}
	})

	t.Run("answers INCIDENT_MISSING for an id that is not there", func(t *testing.T) {
		calculate := calculationRequest(calculationOptions{profile: &calculateProfile, rates: calculationRates})

		_, err := calculate(contract.IncidentRequest{ID: 9})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "INCIDENT_MISSING" || refusal.Message != "Incident not found: 9" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a missing profile instead of pricing against a default week", func(t *testing.T) {
		incident := calculationIncident(IncidentRow{
			StartDateTime: "2025-12-07T10:00",
			EndDateTime:   "2025-12-07T11:00",
		})
		calculate := calculationRequest(calculationOptions{incident: &incident, rates: calculationRates})

		_, err := calculate(contract.IncidentRequest{ID: 1})
		refusal := appErrorFrom(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "EngineerProfile not found" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("calculates a batch from one context load, with no per-incident reads", func(t *testing.T) {
		profiles := &calculationProfileReader{profile: &calculateProfile}
		holidays := &calculationHolidayReader{}
		rates := &calculationRateReader{rates: calculationRates}

		profile, err := RequireProfile(profiles)
		if err != nil {
			t.Fatal(err)
		}
		context, err := LoadOvertimeContext(*profile, 1, holidays, rates)
		if err != nil {
			t.Fatal(err)
		}

		weekdayIncident := calculationIncident(IncidentRow{})
		weekday, err := OvertimeEntriesFor(weekdayIncident, context)
		if err != nil {
			t.Fatal(err)
		}
		saturdayIncident := calculationIncident(IncidentRow{
			StartDateTime: "2025-12-06T10:00",
			EndDateTime:   "2025-12-06T11:00",
		})
		saturday, err := OvertimeEntriesFor(saturdayIncident, context)
		if err != nil {
			t.Fatal(err)
		}
		sundayIncident := calculationIncident(IncidentRow{
			StartDateTime: "2025-12-07T10:00",
			EndDateTime:   "2025-12-07T11:00",
		})
		sunday, err := OvertimeEntriesFor(sundayIncident, context)
		if err != nil {
			t.Fatal(err)
		}

		if len(weekday) != 4 {
			t.Errorf("weekday entries = %d, want 4", len(weekday))
		}
		if got := allowancePercentages(saturday); !reflect.DeepEqual(got, []string{"null", "50.0000"}) {
			t.Errorf("saturday percentages = %v", got)
		}
		if got := allowancePercentages(sunday); !reflect.DeepEqual(got, []string{"null", "100.0000"}) {
			t.Errorf("sunday percentages = %v", got)
		}
		if profiles.reads != 1 || holidays.reads != 1 || rates.reads != 1 {
			t.Errorf("reads = profile %d, holidays %d, rates %d; want 1 each",
				profiles.reads, holidays.reads, rates.reads)
		}
	})
}

func allowancePercentages(entries []domain.OvertimeEntry) []string {
	result := make([]string, len(entries))
	for index, entry := range entries {
		if entry.AllowancePercentage == nil {
			result[index] = "null"
		} else {
			result[index] = entry.AllowancePercentage.StringFixed(4)
		}
	}
	return result
}

func summaryEntry(t *testing.T, isAllowance bool, hoursText, percentageText string) domain.OvertimeEntry {
	t.Helper()
	date, err := domain.ParseLocalDate("2025-12-06")
	if err != nil {
		t.Fatal(err)
	}
	timeFrom, err := domain.ParseLocalTime("21:00:00")
	if err != nil {
		t.Fatal(err)
	}
	timeTo, err := domain.ParseLocalTime("22:00:00")
	if err != nil {
		t.Fatal(err)
	}
	entry := domain.OvertimeEntry{
		Date:             date,
		TimeFrom:         timeFrom,
		TimeTo:           timeTo,
		IsAllowanceEntry: isAllowance,
	}
	hours, err := domain.FromStored(hoursText)
	if err != nil {
		t.Fatalf("parse hours %q: %v", hoursText, err)
	}
	if isAllowance {
		entry.AllowanceHours = &hours
		percentage, err := domain.FromStored(percentageText)
		if err != nil {
			t.Fatalf("parse percentage %q: %v", percentageText, err)
		}
		entry.AllowancePercentage = &percentage
	} else {
		entry.OvertimeHours = &hours
	}
	return entry
}

func TestHoursSummary(t *testing.T) {
	cases := []struct {
		name    string
		entries []domain.OvertimeEntry
		summary string
	}{
		{
			name: "groups the allowance hours by percentage, highest first",
			entries: []domain.OvertimeEntry{
				summaryEntry(t, false, "1.0000", ""),
				summaryEntry(t, true, "1.0000", "50.0000"),
				summaryEntry(t, false, "1.0000", ""),
				summaryEntry(t, true, "1.0000", "75.0000"),
				summaryEntry(t, false, "1.0000", ""),
				summaryEntry(t, true, "1.0000", "75.0000"),
			},
			summary: "3h overtime + 2h 75% allowance + 1h 50% allowance",
		},
		{
			name:    "names the base hours alone when no slot priced them",
			entries: []domain.OvertimeEntry{summaryEntry(t, false, "2.0000", "")},
			summary: "2h overtime",
		},
		{
			name: "adds at scale 4",
			entries: []domain.OvertimeEntry{
				summaryEntry(t, false, "0.1000", ""),
				summaryEntry(t, false, "0.2000", ""),
				summaryEntry(t, true, "0.1000", "35.0000"),
			},
			summary: "0.3h overtime + 0.1h 35% allowance",
		},
		{
			name: "keeps the halves the trailing zeros hid",
			entries: []domain.OvertimeEntry{
				summaryEntry(t, false, "2.5000", ""),
				summaryEntry(t, true, "0.5000", "35.0000"),
			},
			summary: "2.5h overtime + 0.5h 35% allowance",
		},
		{
			name:    "answers nothing for no entries",
			entries: []domain.OvertimeEntry{},
			summary: "",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := HoursSummary(tc.entries)
			if err != nil {
				t.Fatal(err)
			}
			if got != tc.summary {
				t.Errorf("summary = %q, want %q", got, tc.summary)
			}
		})
	}
}

func TestHoursSummaryRefusesBrokenEntries(t *testing.T) {
	broken := domain.OvertimeEntry{IsAllowanceEntry: false}
	_, err := HoursSummary([]domain.OvertimeEntry{broken})
	if err == nil {
		t.Fatal("HoursSummary succeeded, want an error")
	}
	var appErr *domain.AppError
	if errors.As(err, &appErr) {
		t.Fatalf("err = %v, want a plain error", err)
	}
}
