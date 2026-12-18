package golden

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/shopspring/decimal"
)

var earningsCases = []string{
	"earnings-rounds-each-entry-before-summing",
	"earnings-standby-plus-overtime",
	"earnings-sunday-only-period",
}

// expectedScaledNumber restores a fixture's JSON number to the contract's text at the requested
// scale: the fixtures store decimals as numbers while the operation returns exact text.
func expectedScaledNumber(t *testing.T, value json.Number, scale int32) string {
	t.Helper()

	parsed, err := decimal.NewFromString(value.String())
	if err != nil {
		t.Fatalf("decode decimal %q: %v", value.String(), err)
	}

	return parsed.StringFixed(scale)
}

func expectedScaledNullableNumber(t *testing.T, value *json.Number, scale int32) *string {
	t.Helper()
	if value == nil {
		return nil
	}
	text := expectedScaledNumber(t, *value, scale)

	return &text
}

func expectedEarnings(t *testing.T, raw json.RawMessage) contract.Earnings {
	t.Helper()

	var body struct {
		PeriodID     int    `json:"periodId"`
		PeriodStart  string `json:"periodStart"`
		PeriodEnd    string `json:"periodEnd"`
		StandbyLines []struct {
			Date              string      `json:"date"`
			DayLabel          string      `json:"dayLabel"`
			CompensationLabel string      `json:"compensationLabel"`
			Hours             json.Number `json:"hours"`
			Amount            json.Number `json:"amount"`
			Capped            bool        `json:"capped"`
		} `json:"standbyLines"`
		IncidentLines []struct {
			IncidentID   int         `json:"incidentId"`
			IncidentName string      `json:"incidentName"`
			HoursSummary string      `json:"hoursSummary"`
			Subtotal     json.Number `json:"subtotal"`
		} `json:"incidentLines"`
		GrandTotal json.Number `json:"grandTotal"`
	}
	if err := unmarshalUseNumber(raw, &body); err != nil {
		t.Fatalf("decode expected earnings: %v", err)
	}

	standbyLines := make([]contract.StandbyEarningLine, len(body.StandbyLines))
	for index, line := range body.StandbyLines {
		standbyLines[index] = contract.StandbyEarningLine{
			Date:              line.Date,
			DayLabel:          line.DayLabel,
			CompensationLabel: line.CompensationLabel,
			Hours:             expectedScaledNumber(t, line.Hours, 4),
			Amount:            expectedScaledNumber(t, line.Amount, 2),
			Capped:            line.Capped,
		}
	}
	incidentLines := make([]contract.IncidentEarningLine, len(body.IncidentLines))
	for index, line := range body.IncidentLines {
		incidentLines[index] = contract.IncidentEarningLine{
			IncidentID:   line.IncidentID,
			IncidentName: line.IncidentName,
			HoursSummary: line.HoursSummary,
			Subtotal:     expectedScaledNumber(t, line.Subtotal, 2),
		}
	}

	return contract.Earnings{
		PeriodID:      body.PeriodID,
		PeriodStart:   body.PeriodStart,
		PeriodEnd:     body.PeriodEnd,
		StandbyLines:  standbyLines,
		IncidentLines: incidentLines,
		GrandTotal:    expectedScaledNumber(t, body.GrandTotal, 2),
	}
}

func TestEarningsGoldenFixturesReplay(t *testing.T) {
	t.Run("replays every earnings fixture in the directory", func(t *testing.T) {
		got := append([]string(nil), earningsCases...)
		sortStrings(got)
		want := fixtureNames(t, "earnings-")

		if !reflect.DeepEqual(got, want) {
			t.Fatalf("case table fixtures = %v, directory fixtures = %v", got, want)
		}
	})

	for _, name := range earningsCases {
		t.Run("reproduces "+name, func(t *testing.T) {
			fixture := readFixture(t, name)
			data, err := replayFixture(t, fixture)
			if err != nil {
				t.Fatalf("replay failed: %v", err)
			}
			actual, ok := data.(contract.Earnings)
			if !ok {
				t.Fatalf("data = %T, want contract.Earnings", data)
			}
			expected := expectedEarnings(t, fixture.Expected.Body)
			if !reflect.DeepEqual(actual, expected) {
				t.Fatalf("actual = %+v\nexpected = %+v", actual, expected)
			}
		})
	}
}
