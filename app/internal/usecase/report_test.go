package usecase

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

var reportPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-07T14:00",
	EndDateTime:   "2025-12-07T23:00",
	CreatedAt:     "2026-01-05T14:00",
}

var reportWeekendPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-06T00:00",
	EndDateTime:   "2025-12-07T12:00",
	CreatedAt:     "2026-01-05T14:00",
}

var reportProfile = ProfileRow{
	ID:                        1,
	WorkingDays:               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
	WorkStartTime:             "09:00:00",
	WorkEndTime:               "17:00:00",
	HourlyRate:                "10.00",
	StandbyWeekdaySaturdayPct: "0.06700",
	StandbySundayHolidayPct:   "0.08400",
}

var reportSaturdayRates = []RateRow{
	earningsSlotRate("SATURDAY", "21:00:00", "22:00:00", "50.0000", 10),
	earningsSlotRate("SATURDAY", "22:00:00", "23:00:00", "75.0000", 11),
}

type reportProfileStub struct {
	profile *ProfileRow
	reads   int
}

func (r *reportProfileStub) Find() (*ProfileRow, error) {
	r.reads++
	if r.profile == nil {
		return nil, nil
	}
	row := *r.profile
	return &row, nil
}

type reportIncidentReader struct {
	rows  []IncidentRow
	reads int
}

func (r *reportIncidentReader) FindByPeriodId(periodID int) ([]IncidentRow, error) {
	r.reads++
	return append([]IncidentRow(nil), r.rows...), nil
}

type reportRateReader struct {
	rows       []RateRow
	categories []string
}

func (r *reportRateReader) FindByCategory(category string) ([]RateRow, error) {
	r.categories = append(r.categories, category)
	rows := make([]RateRow, 0)
	for _, row := range r.rows {
		if row.RateCategory == category {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

type reportRequestOptions struct {
	period    *PeriodRow
	profile   *ProfileRow
	holidays  []HolidayRow
	incidents []IncidentRow
}

type reportRequestFixture struct {
	report    func(int) (contract.OnCallPeriodReport, error)
	periods   *fakePeriodFinder
	profiles  *reportProfileStub
	holidays  *fakeHolidayReader
	incidents *reportIncidentReader
	rates     *reportRateReader
}

func newReportRequest(options reportRequestOptions) reportRequestFixture {
	periods := &fakePeriodFinder{period: options.period}
	profiles := &reportProfileStub{profile: options.profile}
	holidays := &fakeHolidayReader{rows: options.holidays}
	incidents := &reportIncidentReader{rows: options.incidents}
	rates := &reportRateReader{rows: reportSaturdayRates}

	return reportRequestFixture{
		report:    GeneratePeriodReport(periods, holidays, profiles, incidents, rates),
		periods:   periods,
		profiles:  profiles,
		holidays:  holidays,
		incidents: incidents,
		rates:     rates,
	}
}

func reportIncident(id int, startDateTime, endDateTime string) IncidentRow {
	return IncidentRow{
		ID:             id,
		OnCallPeriodID: 1,
		Name:           "INC-2000 Incident",
		StartDateTime:  startDateTime,
		EndDateTime:    endDateTime,
		CreatedAt:      "2026-01-05T14:00",
	}
}

func TestGeneratePeriodReport(t *testing.T) {
	t.Run("answers an empty period with its standby lines and no overtime lines", func(t *testing.T) {
		period := reportPeriod
		profile := reportProfile
		fixture := newReportRequest(reportRequestOptions{period: &period, profile: &profile})

		got, err := fixture.report(1)
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallPeriodReport{
			PeriodID:      1,
			PeriodStart:   "2025-12-07T14:00:00",
			PeriodEnd:     "2025-12-07T23:00:00",
			IncidentCount: 0,
			IncidentIDs:   []int{},
			Holidays:      []contract.Holiday{},
			StandbyLines: []contract.OnCallDayEntry{
				{
					Date:     "2025-12-07",
					DayLabel: "Sunday",
					Hours:    "9.0000",
					RateType: "SUNDAY_HOLIDAY",
					Capped:   false,
				},
			},
			OvertimeLines: []contract.GroupedOvertimeEntry{},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("groups an incident’s segments into a base line and its allowance lines", func(t *testing.T) {
		period := reportWeekendPeriod
		profile := reportProfile
		fixture := newReportRequest(reportRequestOptions{
			period:    &period,
			profile:   &profile,
			incidents: []IncidentRow{reportIncident(1, "2025-12-06T21:00", "2025-12-06T23:00")},
		})

		got, err := fixture.report(1)
		if err != nil {
			t.Fatal(err)
		}
		want := []contract.GroupedOvertimeEntry{
			{
				Date:                "2025-12-06",
				IsAllowanceEntry:    false,
				AllowancePercentage: nil,
				Hours:               "2.0000",
				IncidentIDs:         []int{1},
			},
			{
				Date:                "2025-12-06",
				IsAllowanceEntry:    true,
				AllowancePercentage: stringPointer("50.0000"),
				Hours:               "1.0000",
				IncidentIDs:         []int{1},
			},
			{
				Date:                "2025-12-06",
				IsAllowanceEntry:    true,
				AllowancePercentage: stringPointer("75.0000"),
				Hours:               "1.0000",
				IncidentIDs:         []int{1},
			},
		}
		if !reflect.DeepEqual(got.OvertimeLines, want) {
			t.Errorf("overtime lines = %+v, want %+v", got.OvertimeLines, want)
		}
	})

	t.Run("lists the holidays it priced the standby days with", func(t *testing.T) {
		period := reportWeekendPeriod
		profile := reportProfile
		fixture := newReportRequest(reportRequestOptions{
			period:   &period,
			profile:  &profile,
			holidays: []HolidayRow{{ID: 1, OnCallPeriodID: 1, Date: "2025-12-06", Name: "Company day"}},
		})

		got, err := fixture.report(1)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got.Holidays, []contract.Holiday{
			{Date: "2025-12-06", Name: "Company day"},
		}) {
			t.Errorf("holidays = %+v", got.Holidays)
		}
		if got.StandbyLines[0].DayLabel != "Holiday" || got.StandbyLines[0].Hours != "24.0000" {
			t.Errorf("first standby line = %+v", got.StandbyLines[0])
		}
	})

	t.Run("reports a missing period with its id", func(t *testing.T) {
		fixture := newReportRequest(reportRequestOptions{})

		_, err := fixture.report(42)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("refuses a store without a profile, as the day-entry calculation did", func(t *testing.T) {
		period := reportPeriod
		fixture := newReportRequest(reportRequestOptions{period: &period})

		_, err := fixture.report(1)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "EngineerProfile not found" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(fixture.rates.categories) != 0 {
			t.Errorf("rate reads = %v, want none", fixture.rates.categories)
		}
	})

	t.Run("reads the period’s rows once, however many incidents it has", func(t *testing.T) {
		period := reportWeekendPeriod
		profile := reportProfile
		fixture := newReportRequest(reportRequestOptions{
			period:  &period,
			profile: &profile,
			incidents: []IncidentRow{
				reportIncident(1, "2025-12-06T21:00", "2025-12-06T22:00"),
				reportIncident(2, "2025-12-06T22:00", "2025-12-06T23:00"),
				reportIncident(3, "2025-12-06T23:00", "2025-12-06T23:30"),
			},
		})

		if _, err := fixture.report(1); err != nil {
			t.Fatal(err)
		}
		if fixture.periods.reads != 1 || fixture.profiles.reads != 1 ||
			fixture.holidays.reads != 1 || fixture.incidents.reads != 1 {
			t.Errorf("reads = period %d, profile %d, holidays %d, incidents %d; want 1 each",
				fixture.periods.reads, fixture.profiles.reads,
				fixture.holidays.reads, fixture.incidents.reads)
		}
	})
}

func stringPointer(value string) *string {
	return &value
}
