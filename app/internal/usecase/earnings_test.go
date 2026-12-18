package usecase

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

var earningsPeriod = PeriodRow{
	ID:            1,
	StartDateTime: "2025-12-07T14:00",
	EndDateTime:   "2025-12-07T23:00",
	CreatedAt:     "2026-01-05T14:00",
}

var earningsProfile = ProfileRow{
	ID:                        1,
	WorkingDays:               "FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY",
	WorkStartTime:             "09:00:00",
	WorkEndTime:               "17:00:00",
	HourlyRate:                "10.00",
	StandbyWeekdaySaturdayPct: "0.06700",
	StandbySundayHolidayPct:   "0.08400",
}

func earningsSlotRate(dayType, timeFrom, timeTo, percentage string, id int) RateRow {
	label := dayType + " " + timeFrom + "-" + timeTo
	return RateRow{
		ID:              id,
		RateCategory:    contract.RateCategoryOvertimeAllowance,
		OvertimeDayType: &dayType,
		Label:           label,
		TimeFrom:        &timeFrom,
		TimeTo:          &timeTo,
		Percentage:      percentage,
	}
}

var earningsBaseRate = RateRow{
	ID:           3,
	RateCategory: contract.RateCategoryOvertimeBase,
	Label:        "Overtime base rate",
	Percentage:   "100.0000",
}

var earningsSaturdayRates = []RateRow{
	earningsSlotRate("SATURDAY", "21:00:00", "22:00:00", "50.0000", 10),
	earningsSlotRate("SATURDAY", "22:00:00", "23:00:00", "75.0000", 11),
}

type earningsProfileStub struct {
	profile *ProfileRow
	reads   int
}

func (r *earningsProfileStub) Find() (*ProfileRow, error) {
	r.reads++
	if r.profile == nil {
		return nil, nil
	}
	row := *r.profile
	return &row, nil
}

type earningsIncidentReader struct {
	rows  []IncidentRow
	reads int
}

func (r *earningsIncidentReader) FindByPeriodId(periodID int) ([]IncidentRow, error) {
	r.reads++
	return append([]IncidentRow(nil), r.rows...), nil
}

type earningsRateReader struct {
	rows       []RateRow
	categories []string
}

func (r *earningsRateReader) FindByCategory(category string) ([]RateRow, error) {
	r.categories = append(r.categories, category)
	rows := make([]RateRow, 0)
	for _, row := range r.rows {
		if row.RateCategory == category {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

type earningsRequestOptions struct {
	period    *PeriodRow
	profile   *ProfileRow
	holidays  []HolidayRow
	incidents []IncidentRow
	rates     []RateRow
}

type earningsRequestFixture struct {
	earnings  func(int) (contract.Earnings, error)
	periods   *fakePeriodFinder
	profiles  *earningsProfileStub
	holidays  *fakeHolidayReader
	incidents *earningsIncidentReader
	rates     *earningsRateReader
}

func newEarningsRequest(options earningsRequestOptions) earningsRequestFixture {
	periods := &fakePeriodFinder{period: options.period}
	profiles := &earningsProfileStub{profile: options.profile}
	holidays := &fakeHolidayReader{rows: options.holidays}
	incidents := &earningsIncidentReader{rows: options.incidents}
	rates := &earningsRateReader{rows: options.rates}

	return earningsRequestFixture{
		earnings:  CalculateEarnings(periods, holidays, profiles, incidents, rates),
		periods:   periods,
		profiles:  profiles,
		holidays:  holidays,
		incidents: incidents,
		rates:     rates,
	}
}

func weekendEarningsIncident() IncidentRow {
	return IncidentRow{
		ID:             1,
		OnCallPeriodID: 1,
		Name:           "INC-2042 Pager storm",
		StartDateTime:  "2025-12-06T21:00",
		EndDateTime:    "2025-12-06T23:00",
		CreatedAt:      "2026-01-05T14:00",
	}
}

func TestCalculateEarnings(t *testing.T) {
	t.Run("prices a Sunday-only period and reports the whole total as that one line", func(t *testing.T) {
		period := earningsPeriod
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			rates:   []RateRow{earningsBaseRate},
		})

		got, err := fixture.earnings(1)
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
					Amount:            "12.10",
					Capped:            false,
				},
			},
			IncidentLines: []contract.IncidentEarningLine{},
			GrandTotal:    "12.10",
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got = %+v, want %+v", got, want)
		}
	})

	t.Run("adds an incident’s base and allowance lines to the standby total", func(t *testing.T) {
		period := PeriodRow{
			ID:            1,
			StartDateTime: "2025-12-06T00:00",
			EndDateTime:   "2025-12-07T12:00",
			CreatedAt:     "2026-01-05T14:00",
		}
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:    &period,
			profile:   &profile,
			incidents: []IncidentRow{weekendEarningsIncident()},
			rates:     append([]RateRow{earningsBaseRate}, earningsSaturdayRates...),
		})

		got, err := fixture.earnings(1)
		if err != nil {
			t.Fatal(err)
		}
		wantIncidentLines := []contract.IncidentEarningLine{
			{
				IncidentID:   1,
				IncidentName: "INC-2042 Pager storm",
				HoursSummary: "2h overtime + 1h 75% allowance + 1h 50% allowance",
				Subtotal:     "32.50",
			},
		}
		if !reflect.DeepEqual(got.IncidentLines, wantIncidentLines) {
			t.Errorf("incident lines = %+v, want %+v", got.IncidentLines, wantIncidentLines)
		}
		if got.GrandTotal != "74.36" {
			t.Errorf("grandTotal = %q, want 74.36", got.GrandTotal)
		}
	})

	t.Run("rounds every overtime entry before summing, not only the incident subtotal", func(t *testing.T) {
		period := PeriodRow{
			ID:            1,
			StartDateTime: "2025-12-06T00:00",
			EndDateTime:   "2025-12-07T12:00",
			CreatedAt:     "2026-01-05T14:00",
		}
		profile := earningsProfile
		profile.HourlyRate = "10.01"
		fixture := newEarningsRequest(earningsRequestOptions{
			period:    &period,
			profile:   &profile,
			incidents: []IncidentRow{weekendEarningsIncident()},
			rates:     append([]RateRow{earningsBaseRate}, earningsSaturdayRates...),
		})

		got, err := fixture.earnings(1)
		if err != nil {
			t.Fatal(err)
		}
		wantIncidentLines := []contract.IncidentEarningLine{
			{
				IncidentID:   1,
				IncidentName: "INC-2042 Pager storm",
				HoursSummary: "2h overtime + 1h 75% allowance + 1h 50% allowance",
				Subtotal:     "32.54",
			},
		}
		if !reflect.DeepEqual(got.IncidentLines, wantIncidentLines) {
			t.Errorf("incident lines = %+v, want %+v", got.IncidentLines, wantIncidentLines)
		}
		if got.GrandTotal != "74.43" {
			t.Errorf("grandTotal = %q, want 74.43", got.GrandTotal)
		}
	})

	t.Run("omits an incident that falls entirely inside working hours", func(t *testing.T) {
		period := PeriodRow{
			ID:            1,
			StartDateTime: "2025-12-01T00:00",
			EndDateTime:   "2025-12-02T00:00",
			CreatedAt:     "2026-01-05T14:00",
		}
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			incidents: []IncidentRow{
				{
					ID:             1,
					OnCallPeriodID: 1,
					Name:           "INC-1981 Users cannot order picanha",
					StartDateTime:  "2025-12-01T10:00",
					EndDateTime:    "2025-12-01T12:00",
					CreatedAt:      "2026-01-05T14:00",
				},
			},
			rates: append([]RateRow{earningsBaseRate}, earningsSaturdayRates...),
		})

		got, err := fixture.earnings(1)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got.IncidentLines, []contract.IncidentEarningLine{}) {
			t.Errorf("incident lines = %+v, want empty", got.IncidentLines)
		}
	})

	t.Run("does not read the allowance table when the period has no incidents", func(t *testing.T) {
		period := earningsPeriod
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			rates:   []RateRow{earningsBaseRate},
		})

		if _, err := fixture.earnings(1); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(fixture.rates.categories, []string{"OVERTIME_BASE"}) {
			t.Errorf("rate categories = %v, want [OVERTIME_BASE]", fixture.rates.categories)
		}
	})

	t.Run("reads the rows and allowance table once for a period of several incidents", func(t *testing.T) {
		period := PeriodRow{
			ID:            1,
			StartDateTime: "2025-12-06T00:00",
			EndDateTime:   "2025-12-07T12:00",
			CreatedAt:     "2026-01-05T14:00",
		}
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			incidents: []IncidentRow{
				{
					ID:             1,
					OnCallPeriodID: 1,
					Name:           "INC-2042 Pager storm",
					StartDateTime:  "2025-12-06T21:00",
					EndDateTime:    "2025-12-06T22:00",
					CreatedAt:      "2026-01-05T14:00",
				},
				{
					ID:             2,
					OnCallPeriodID: 1,
					Name:           "INC-2043 Pager storm again",
					StartDateTime:  "2025-12-06T22:00",
					EndDateTime:    "2025-12-06T23:00",
					CreatedAt:      "2026-01-05T14:00",
				},
				{
					ID:             3,
					OnCallPeriodID: 1,
					Name:           "INC-2044 Certificates expired",
					StartDateTime:  "2025-12-06T23:00",
					EndDateTime:    "2025-12-06T23:30",
					CreatedAt:      "2026-01-05T14:00",
				},
			},
			rates: append([]RateRow{earningsBaseRate}, earningsSaturdayRates...),
		})

		if _, err := fixture.earnings(1); err != nil {
			t.Fatal(err)
		}
		if fixture.profiles.reads != 1 || fixture.holidays.reads != 1 || fixture.incidents.reads != 1 {
			t.Errorf("reads = profile %d, holidays %d, incidents %d; want 1 each",
				fixture.profiles.reads, fixture.holidays.reads, fixture.incidents.reads)
		}
		baseReads, allowanceReads := 0, 0
		for _, category := range fixture.rates.categories {
			switch category {
			case "OVERTIME_BASE":
				baseReads++
			case "OVERTIME_ALLOWANCE":
				allowanceReads++
			}
		}
		if baseReads != 1 || allowanceReads != 1 {
			t.Errorf("rate categories = %v, want one base and one allowance read",
				fixture.rates.categories)
		}
	})

	t.Run("reports a missing period before it looks at anything else", func(t *testing.T) {
		fixture := newEarningsRequest(earningsRequestOptions{})

		_, err := fixture.earnings(42)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "ON_CALL_PERIOD_MISSING" || refusal.Message != "On-call period not found: 42" {
			t.Errorf("refusal = %+v", refusal)
		}
		if fixture.profiles.reads != 0 || fixture.rates.categories != nil ||
			fixture.holidays.reads != 0 || fixture.incidents.reads != 0 {
			t.Errorf("reads happened for a missing period: profile=%d categories=%v holidays=%d incidents=%d",
				fixture.profiles.reads, fixture.rates.categories, fixture.holidays.reads,
				fixture.incidents.reads)
		}
	})

	t.Run("reports a missing profile with the shared calculation message", func(t *testing.T) {
		period := earningsPeriod
		fixture := newEarningsRequest(earningsRequestOptions{period: &period})

		_, err := fixture.earnings(1)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "PROFILE_MISSING" || refusal.Message != "EngineerProfile not found" {
			t.Errorf("refusal = %+v", refusal)
		}
		if len(fixture.rates.categories) != 0 {
			t.Errorf("rate reads = %v, want none", fixture.rates.categories)
		}
	})

	t.Run("refuses a rate table without an overtime base rate", func(t *testing.T) {
		period := earningsPeriod
		profile := earningsProfile
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			rates:   earningsSaturdayRates,
		})

		_, err := fixture.earnings(1)
		refusal := appErrorFrom(t, err)
		if refusal.Code != "COMPENSATION_RATE_MISSING" ||
			refusal.Message != "No compensation rate found for: OVERTIME_BASE" {
			t.Errorf("refusal = %+v", refusal)
		}
	})

	t.Run("treats two overtime base rates as a bug, not a rule", func(t *testing.T) {
		period := earningsPeriod
		profile := earningsProfile
		duplicate := earningsBaseRate
		duplicate.ID = 4
		fixture := newEarningsRequest(earningsRequestOptions{
			period:  &period,
			profile: &profile,
			rates:   []RateRow{earningsBaseRate, duplicate},
		})

		_, err := fixture.earnings(1)
		if err == nil {
			t.Fatal("err = nil, want a plain ambiguity error")
		}
		want := "Ambiguous compensation rate: expected exactly one rate for OVERTIME_BASE but found 2"
		if err.Error() != want {
			t.Errorf("err = %q, want %q", err.Error(), want)
		}
		var appErr *domain.AppError
		if errors.As(err, &appErr) {
			t.Errorf("err = %+v, want a plain error rather than an AppError", appErr)
		}
	})
}
