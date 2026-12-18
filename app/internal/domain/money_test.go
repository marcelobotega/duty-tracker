package domain

import (
	"errors"
	"testing"

	"github.com/shopspring/decimal"
)

func mustStored(t *testing.T, text string) decimal.Decimal {
	t.Helper()
	value, err := FromStored(text)
	if err != nil {
		t.Fatalf("FromStored(%q): %v", text, err)
	}
	return value
}

func mustDecimal(t *testing.T, text string) decimal.Decimal {
	t.Helper()
	value, err := decimal.NewFromString(text)
	if err != nil {
		t.Fatalf("decimal.NewFromString(%q): %v", text, err)
	}
	return value
}

func TestMoneyArithmetic(t *testing.T) {
	t.Run("reads a stored decimal at the scale the column holds, not as a float", func(t *testing.T) {
		percentage := mustStored(t, "0.06700")
		if !percentage.Equal(mustDecimal(t, "0.067")) {
			t.Errorf("0.06700 equals 0.067 = false")
		}
		if got := Format(percentage, 5); got != "0.06700" {
			t.Errorf("Format = %q, want 0.06700", got)
		}
	})

	t.Run("rounds money HALF_UP at scale 2, half away from zero", func(t *testing.T) {
		if MoneyScale != 2 {
			t.Errorf("MoneyScale = %d, want 2", MoneyScale)
		}
		cases := map[string]string{
			"2.345":  "2.35",
			"2.344":  "2.34",
			"2.335":  "2.34",
			"-2.345": "-2.35",
			"15":     "15.00",
		}
		for input, want := range cases {
			if got := Format(RoundMoney(mustStored(t, input)), 2); got != want {
				t.Errorf("roundMoney(%s) = %s, want %s", input, got, want)
			}
		}
	})

	t.Run("rounds hours HALF_UP at scale 4", func(t *testing.T) {
		if HoursScale != 4 {
			t.Errorf("HoursScale = %d, want 4", HoursScale)
		}
		if got := Format(RoundHours(mustStored(t, "1.23445")), 4); got != "1.2345" {
			t.Errorf("roundHours(1.23445) = %s", got)
		}
		if got := Format(RoundHours(mustStored(t, "1.23444")), 4); got != "1.2344" {
			t.Errorf("roundHours(1.23444) = %s", got)
		}
		if got := Format(RoundHours(FromDouble(24-9-10.0/60.0)), 4); got != "14.8333" {
			t.Errorf("roundHours(14.833333...) = %s", got)
		}
	})

	t.Run("rounds a rate percentage HALF_UP at scale 4, its own column's scale", func(t *testing.T) {
		if RatePercentageScale != 4 {
			t.Errorf("RatePercentageScale = %d, want 4", RatePercentageScale)
		}
		cases := map[string]string{
			"62.5":     "62.5000",
			"62.12345": "62.1235",
			"62.12344": "62.1234",
			"100":      "100.0000",
		}
		for input, want := range cases {
			if got := Format(RoundRatePercentage(mustStored(t, input)), 4); got != want {
				t.Errorf("roundRatePercentage(%s) = %s, want %s", input, got, want)
			}
		}
	})

	t.Run("fromDouble converts by the shortest round-tripping string", func(t *testing.T) {
		if got := FromDouble(7).String(); got != "7" {
			t.Errorf("FromDouble(7) = %s", got)
		}
		if got := FromDouble(9.5).String(); got != "9.5" {
			t.Errorf("FromDouble(9.5) = %s", got)
		}
		if got := FromDouble(14.833333333333334).String(); got != "14.833333333333334" {
			t.Errorf("FromDouble(14.833333333333334) = %s", got)
		}

		raw := 24 - 9 - 10.0/60.0
		if got := FromDouble(raw); !got.Equal(mustDecimal(t, "14.833333333333334")) {
			t.Errorf("FromDouble(raw) = %s, want 14.833333333333334", got)
		}
		if got := Format(RoundHours(FromDouble(raw)), 4); got != "14.8333" {
			t.Errorf("roundHours(fromDouble(raw)) = %s", got)
		}

		noisy := 0.1 + 0.2
		if got := Format(RoundHours(FromDouble(noisy)), 4); got != "0.3000" {
			t.Errorf("roundHours(fromDouble(0.1+0.2)) = %s", got)
		}
	})

	t.Run("exactlyAtScale mirrors RoundingMode.UNNECESSARY", func(t *testing.T) {
		for _, input := range []string{"2", "1.5", "1.5000"} {
			value, err := ExactlyAtScale(mustDecimal(t, input), 4)
			if err != nil {
				t.Errorf("ExactlyAtScale(%s, 4) error: %v", input, err)
			}
			if got := Format(value, 4); got != map[string]string{"2": "2.0000", "1.5": "1.5000", "1.5000": "1.5000"}[input] {
				t.Errorf("ExactlyAtScale(%s, 4) = %s", input, got)
			}
		}

		for _, tc := range []struct {
			input string
			scale int32
		}{{"1.5", 0}, {"0.30000000000000004", 4}} {
			if _, err := ExactlyAtScale(mustDecimal(t, tc.input), tc.scale); err == nil {
				t.Errorf("ExactlyAtScale(%s, %d) succeeded, want error", tc.input, tc.scale)
			}
		}

		_, err := ExactlyAtScale(mustDecimal(t, "0.30000000000000004"), 4)
		var inexact *InexactDecimalError
		if !errors.As(err, &inexact) {
			t.Fatalf("error = %v, want *InexactDecimalError", err)
		}
		if inexact.Value != "0.30000000000000004" {
			t.Errorf("Value = %q", inexact.Value)
		}
		if inexact.Scale != 4 {
			t.Errorf("Scale = %d, want 4", inexact.Scale)
		}
		if got := inexact.Error(); got != "rounding necessary: 0.30000000000000004 does not fit 4 decimal places" {
			t.Errorf("Error() = %q", got)
		}
	})
}
