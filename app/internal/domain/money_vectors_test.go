package domain

import (
	"encoding/json"
	"errors"
	"os"
	"strconv"
	"testing"

	"github.com/shopspring/decimal"
)

type moneyVectors struct {
	Rounding []struct {
		Operation string `json:"operation"`
		Input     string `json:"input"`
		Expected  string `json:"expected"`
	} `json:"rounding"`
	Exactness []struct {
		Input   string `json:"input"`
		Scale   int32  `json:"scale"`
		OK      bool   `json:"ok"`
		Expect  string `json:"expected"`
		Value   string `json:"value"`
		Message string `json:"message"`
	} `json:"exactness"`
	Division []struct {
		Dividend string `json:"dividend"`
		Divisor  string `json:"divisor"`
		Expected string `json:"expected"`
	} `json:"division"`
	FromDouble []struct {
		Raw        string `json:"raw"`
		Expected   string `json:"expected"`
		RoundHours string `json:"roundHours"`
	} `json:"fromDouble"`
	Formatting []struct {
		Input    string `json:"input"`
		Scale    int32  `json:"scale"`
		Expected string `json:"expected"`
	} `json:"formatting"`
}

func loadMoneyVectors(t *testing.T) moneyVectors {
	t.Helper()
	data, err := os.ReadFile("testdata/money-vectors.json")
	if err != nil {
		t.Fatalf("read vectors: %v", err)
	}
	var vectors moneyVectors
	if err := json.Unmarshal(data, &vectors); err != nil {
		t.Fatalf("decode vectors: %v", err)
	}
	return vectors
}

// TestMoneyCharacterisationVectors locks the Go helpers to vectors generated from decimal.js:
// node scripts/generate-money-vectors.mjs.
func TestMoneyCharacterisationVectors(t *testing.T) {
	vectors := loadMoneyVectors(t)
	if len(vectors.Rounding) == 0 || len(vectors.Exactness) == 0 || len(vectors.Division) == 0 ||
		len(vectors.FromDouble) == 0 || len(vectors.Formatting) == 0 {
		t.Fatal("money vectors fixture is incomplete")
	}

	for _, vector := range vectors.Rounding {
		value := mustStored(t, vector.Input)
		var got string
		switch vector.Operation {
		case "roundMoney":
			got = Format(RoundMoney(value), MoneyScale)
		case "roundHours":
			got = Format(RoundHours(value), HoursScale)
		case "roundPercentage":
			got = Format(RoundPercentage(value), PercentageScale)
		case "roundRatePercentage":
			got = Format(RoundRatePercentage(value), RatePercentageScale)
		default:
			t.Fatalf("unknown rounding operation %q", vector.Operation)
		}
		if got != vector.Expected {
			t.Errorf("%s(%s) = %s, want %s", vector.Operation, vector.Input, got, vector.Expected)
		}
	}

	for _, vector := range vectors.Exactness {
		value := mustStored(t, vector.Input)
		got, err := ExactlyAtScale(value, vector.Scale)
		if vector.OK {
			if err != nil {
				t.Errorf("ExactlyAtScale(%s, %d) error: %v", vector.Input, vector.Scale, err)
				continue
			}
			if formatted := Format(got, vector.Scale); formatted != vector.Expect {
				t.Errorf("ExactlyAtScale(%s, %d) = %s, want %s", vector.Input, vector.Scale, formatted, vector.Expect)
			}
			continue
		}

		var inexact *InexactDecimalError
		if !errors.As(err, &inexact) {
			t.Errorf("ExactlyAtScale(%s, %d) error = %v, want *InexactDecimalError", vector.Input, vector.Scale, err)
			continue
		}
		if inexact.Value != vector.Value || inexact.Scale != vector.Scale || inexact.Error() != vector.Message {
			t.Errorf("ExactlyAtScale(%s, %d) error = %+v (%q), want value=%q scale=%d message=%q",
				vector.Input, vector.Scale, inexact, inexact.Error(), vector.Value, vector.Scale, vector.Message)
		}
	}

	// The helper must ignore the package-global DivisionPrecision another module might have changed.
	previous := decimal.DivisionPrecision
	decimal.DivisionPrecision = 2
	defer func() { decimal.DivisionPrecision = previous }()

	for _, vector := range vectors.Division {
		dividend := mustStored(t, vector.Dividend)
		divisor := mustStored(t, vector.Divisor)
		got := DivRound(dividend, divisor)
		want := mustStored(t, vector.Expected)
		if !got.Equal(want) {
			t.Errorf("DivRound(%s, %s) = %s, want %s", vector.Dividend, vector.Divisor, got, vector.Expected)
		}
	}

	for _, vector := range vectors.FromDouble {
		raw, err := strconv.ParseFloat(vector.Raw, 64)
		if err != nil {
			t.Fatalf("ParseFloat(%q): %v", vector.Raw, err)
		}
		got := FromDouble(raw)
		want := mustStored(t, vector.Expected)
		if !got.Equal(want) {
			t.Errorf("FromDouble(%s) = %s, want %s", vector.Raw, got, vector.Expected)
		}
		if formatted := Format(RoundHours(got), HoursScale); formatted != vector.RoundHours {
			t.Errorf("RoundHours(FromDouble(%s)) = %s, want %s", vector.Raw, formatted, vector.RoundHours)
		}
	}

	for _, vector := range vectors.Formatting {
		got := Format(mustStored(t, vector.Input), vector.Scale)
		if got != vector.Expected {
			t.Errorf("Format(%s, %d) = %s, want %s", vector.Input, vector.Scale, got, vector.Expected)
		}
	}
}
