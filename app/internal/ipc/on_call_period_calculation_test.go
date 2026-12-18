package ipc

import (
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

type calculationIPC struct {
	periods         *fakeOnCallPeriods
	holidays        *fakeHolidays
	profiles        *fakeProfileRepository
	incidents       *fakeIncidents
	rates           *fakeRates
	periodService   *OnCallPeriodService
	holidayService  *HolidayService
	incidentService *IncidentService
	calculations    *OnCallPeriodCalculationService
}

func newCalculationIPC(t *testing.T) *calculationIPC {
	t.Helper()
	clock := fixedClockAt(t, "2026-01-05T13:00:00Z")
	holidays := newFakeHolidays()
	periods := newFakeOnCallPeriods(holidays)
	profiles := newFakeProfileRepository()
	incidents := newFakeIncidents()
	rates := newFakeRates()

	return &calculationIPC{
		periods:         periods,
		holidays:        holidays,
		profiles:        profiles,
		incidents:       incidents,
		rates:           rates,
		periodService:   NewOnCallPeriodService(periods, holidays, clock, immediateTransactions{}),
		holidayService:  NewHolidayService(periods, holidays),
		incidentService: NewIncidentService(incidents, periods, profiles, holidays, rates, clock),
		calculations:    NewOnCallPeriodCalculationService(periods, holidays, profiles, incidents, rates),
	}
}

func calculationString(value string) *string {
	return &value
}

func (f *calculationIPC) createPeriod(t *testing.T, start, end string) contract.OnCallPeriodResponse {
	t.Helper()
	created, err := f.periodService.Create(contract.NewOnCallPeriod{
		StartDateTime: calculationString(start),
		EndDateTime:   calculationString(end),
	})
	if err != nil {
		t.Fatalf("create period %s..%s: %v", start, end, err)
	}
	return created
}

func (f *calculationIPC) replaceHolidays(t *testing.T, periodID int, holidays []contract.Holiday) []contract.Holiday {
	t.Helper()
	got, err := f.holidayService.ReplaceHolidays(contract.HolidaySetRequest{
		ID:       periodID,
		Holidays: holidays,
	})
	if err != nil {
		t.Fatalf("replace holidays: %v", err)
	}
	return got
}

func (f *calculationIPC) logIncident(t *testing.T, periodID int, name, start, end string) contract.IncidentResponse {
	t.Helper()
	got, err := f.incidentService.Log(contract.IncidentLogRequest{
		OnCallPeriodID: periodID,
		Name:           calculationString(name),
		StartDateTime:  calculationString(start),
		EndDateTime:    calculationString(end),
	})
	if err != nil {
		t.Fatalf("log incident %s: %v", name, err)
	}
	return got
}

func calculationPeriodID(id int) contract.OnCallPeriodRequest {
	return contract.OnCallPeriodRequest{ID: id}
}

func TestOnCallPeriodCalculationIPCCalculate(t *testing.T) {
	t.Run("answers one day entry per date of the period", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-03T08:00", "2025-12-03T18:00")

		got, err := fixture.calculations.Calculate(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		want := contract.OnCallDayEntries{
			PeriodID: 1,
			Entries: []contract.OnCallDayEntry{
				{
					Date:     "2025-12-03",
					DayLabel: "Wednesday",
					Hours:    "10.0000",
					RateType: "WEEKDAY_SATURDAY",
					Capped:   false,
				},
			},
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("prices a registered holiday as an uncapped Sunday/Holiday day", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-01T14:00", "2025-12-08T14:00")
		fixture.replaceHolidays(t, 1, []contract.Holiday{
			{Date: "2025-12-02", Name: "Company day"},
		})

		got, err := fixture.calculations.Calculate(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Entries) != 8 {
			t.Fatalf("entries = %d, want 8", len(got.Entries))
		}
		want := contract.OnCallDayEntry{
			Date:     "2025-12-02",
			DayLabel: "Holiday",
			Hours:    "24.0000",
			RateType: "SUNDAY_HOLIDAY",
			Capped:   false,
		}
		if !reflect.DeepEqual(got.Entries[1], want) {
			t.Errorf("holiday entry = %+v, want %+v", got.Entries[1], want)
		}
	})

	t.Run("reports a missing period with its id", func(t *testing.T) {
		fixture := newCalculationIPC(t)

		_, err := fixture.calculations.Calculate(calculationPeriodID(42))
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestOnCallPeriodCalculationIPCGetEarnings(t *testing.T) {
	t.Run("prices a Sunday-only period at the Sunday/Holiday percentage", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-07T14:00", "2025-12-07T23:00")

		got, err := fixture.calculations.GetEarnings(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		want := contract.Earnings{
			PeriodID:    1,
			PeriodStart: "2025-12-07T14:00:00",
			PeriodEnd:   "2025-12-07T23:00:00",
			StandbyLines: []contract.StandbyEarningLine{
				{
					Date:              "2025-12-07",
					DayLabel:          "Sunday",
					CompensationLabel: "On-call Sunday / Holiday",
					Hours:             "9.0000",
					Amount:            "1.21",
					Capped:            false,
				},
			},
			IncidentLines: []contract.IncidentEarningLine{},
			GrandTotal:    "1.21",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("adds an incident line and reports the grand total of both halves", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-06T00:00", "2025-12-07T12:00")
		fixture.logIncident(t, 1, "INC-2042 Pager storm", "2025-12-06T21:00", "2025-12-06T23:00")

		got, err := fixture.calculations.GetEarnings(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		want := contract.Earnings{
			PeriodID:    1,
			PeriodStart: "2025-12-06T00:00:00",
			PeriodEnd:   "2025-12-07T12:00:00",
			StandbyLines: []contract.StandbyEarningLine{
				{
					Date:              "2025-12-06",
					DayLabel:          "Saturday",
					CompensationLabel: "On-call Monday–Saturday",
					Hours:             "24.0000",
					Amount:            "2.57",
					Capped:            false,
				},
				{
					Date:              "2025-12-07",
					DayLabel:          "Sunday",
					CompensationLabel: "On-call Sunday / Holiday",
					Hours:             "12.0000",
					Amount:            "1.61",
					Capped:            false,
				},
			},
			IncidentLines: []contract.IncidentEarningLine{
				{
					IncidentID:   1,
					IncidentName: "INC-2042 Pager storm",
					HoursSummary: "2h overtime + 1h 75% allowance + 1h 50% allowance",
					Subtotal:     "3.25",
				},
			},
			GrandTotal: "7.43",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("reports a missing period with its id", func(t *testing.T) {
		fixture := newCalculationIPC(t)

		_, err := fixture.calculations.GetEarnings(calculationPeriodID(42))
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func TestOnCallPeriodCalculationIPCGetReport(t *testing.T) {
	t.Run("answers an empty period as a valid report with zeroed incident totals", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-07T14:00", "2025-12-07T23:00")

		got, err := fixture.calculations.GetReport(calculationPeriodID(1))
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

	t.Run("leaves an incident wholly inside working hours out of the overtime lines", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-03T08:00", "2025-12-03T18:00")
		fixture.logIncident(t, 1, "INC-2099 Printer jam", "2025-12-03T10:00", "2025-12-03T12:00")

		got, err := fixture.calculations.GetReport(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		if got.IncidentCount != 1 || !reflect.DeepEqual(got.IncidentIDs, []int{1}) ||
			len(got.OvertimeLines) != 0 {
			t.Errorf("report header = %+v, want 1 incident [1] with no overtime lines", got)
		}
	})

	t.Run("groups two incidents of one Saturday slot into one base and one allowance line", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-06T00:00", "2025-12-07T12:00")
		fixture.logIncident(t, 1, "INC-2077 Disk full", "2025-12-06T09:00", "2025-12-06T09:30")
		fixture.logIncident(t, 1, "INC-2042 Pager storm", "2025-12-06T10:00", "2025-12-06T10:30")

		got, err := fixture.calculations.GetReport(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		allowance := "50.0000"
		want := []contract.GroupedOvertimeEntry{
			{
				Date:             "2025-12-06",
				IsAllowanceEntry: false,
				Hours:            "2.0000",
				IncidentIDs:      []int{1, 2},
			},
			{
				Date:                "2025-12-06",
				IsAllowanceEntry:    true,
				AllowancePercentage: &allowance,
				Hours:               "2.0000",
				IncidentIDs:         []int{1, 2},
			},
		}
		if !reflect.DeepEqual(got.OvertimeLines, want) {
			t.Errorf("overtime lines = %+v, want %+v", got.OvertimeLines, want)
		}
	})

	t.Run("reconciles its lines with the two calculations it composes", func(t *testing.T) {
		fixture := newCalculationIPC(t)
		fixture.createPeriod(t, "2025-12-06T00:00", "2025-12-07T12:00")
		fixture.logIncident(t, 1, "INC-2077 Disk full", "2025-12-06T09:00", "2025-12-06T09:30")
		fixture.logIncident(t, 1, "INC-2042 Pager storm", "2025-12-06T21:00", "2025-12-06T23:00")

		report, err := fixture.calculations.GetReport(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		dayEntries, err := fixture.calculations.Calculate(calculationPeriodID(1))
		if err != nil {
			t.Fatal(err)
		}
		firstOvertime, err := fixture.incidentService.Calculate(contract.IncidentRequest{ID: 1})
		if err != nil {
			t.Fatal(err)
		}
		secondOvertime, err := fixture.incidentService.Calculate(contract.IncidentRequest{ID: 2})
		if err != nil {
			t.Fatal(err)
		}

		if !reflect.DeepEqual(report.StandbyLines, dayEntries.Entries) {
			t.Errorf("report standby lines = %+v, want %+v", report.StandbyLines, dayEntries.Entries)
		}

		claimsBase := make([]string, 0)
		claimsAllowance := make([]string, 0)
		for _, overtime := range []contract.OvertimeEntries{firstOvertime, secondOvertime} {
			for _, entry := range overtime.Entries {
				if entry.OvertimeHours != nil {
					claimsBase = append(claimsBase, *entry.OvertimeHours)
				}
				if entry.AllowanceHours != nil {
					claimsAllowance = append(claimsAllowance, *entry.AllowanceHours)
				}
			}
		}
		groupedBase := make([]string, 0)
		groupedAllowance := make([]string, 0)
		for _, line := range report.OvertimeLines {
			if line.IsAllowanceEntry {
				groupedAllowance = append(groupedAllowance, line.Hours)
			} else {
				groupedBase = append(groupedBase, line.Hours)
			}
		}
		if sumHours(t, groupedBase) != sumHours(t, claimsBase) {
			t.Errorf("grouped base hours = %s, claims = %s",
				sumHours(t, groupedBase), sumHours(t, claimsBase))
		}
		if sumHours(t, groupedAllowance) != sumHours(t, claimsAllowance) {
			t.Errorf("grouped allowance hours = %s, claims = %s",
				sumHours(t, groupedAllowance), sumHours(t, claimsAllowance))
		}
	})

	t.Run("reports a missing period with its id", func(t *testing.T) {
		fixture := newCalculationIPC(t)

		_, err := fixture.calculations.GetReport(calculationPeriodID(42))
		refusal := appError(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
	})
}

func sumHours(t *testing.T, values []string) string {
	t.Helper()
	total, err := domain.FromStored("0.0000")
	if err != nil {
		t.Fatal(err)
	}
	for _, value := range values {
		parsed, err := domain.FromStored(value)
		if err != nil {
			t.Fatalf("parse hours %q: %v", value, err)
		}
		total = total.Add(parsed)
	}
	return total.StringFixed(4)
}
