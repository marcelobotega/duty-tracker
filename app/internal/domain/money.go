package domain

import (
	"fmt"
	"strconv"

	"github.com/shopspring/decimal"
)

// Exact decimal arithmetic for money and hours. Two rounding rules are deliberate (#473):
//
//   - Half-up rounding on an exact decimal, never a binary float: `0.1 + 0.2` is not money.
//   - ExactlyAtScale asserts that a value already fits the requested scale instead of rounding it;
//     otherwise the reported hours could differ from the segments worked.
//
// Division never reads the package-global decimal.DivisionPrecision: DivRound computes the places
// needed for decimal.js's default context of 20 significant digits and rounds HALF_UP.

// MoneyScale is the scale money is reported at: `15.00`.
const MoneyScale int32 = 2

// HoursScale is the scale standby and allowance hours are reported at: `15.0000`.
const HoursScale int32 = 4

// PercentageScale is the scale the standby percentage columns keep: `0.06700`.
const PercentageScale int32 = 5

// RatePercentageScale is the scale compensation_rate.percentage keeps: `50.0000`.
const RatePercentageScale int32 = 4

// DecimalPrecision is decimal.js's default significant-digit precision, used by DivRound.
const DecimalPrecision = 20

// InexactDecimalError is returned when a value cannot be represented exactly at the requested scale.
type InexactDecimalError struct {
	Value string
	Scale int32
}

func (e *InexactDecimalError) Error() string {
	return fmt.Sprintf("rounding necessary: %s does not fit %d decimal places", e.Value, e.Scale)
}

// FromStored reads a value from the store, exactly as its TEXT column holds it. The stored scale is
// part of the value the app emits.
func FromStored(text string) (decimal.Decimal, error) {
	return decimal.NewFromString(text)
}

// FromDouble converts through the shortest string representation of the number, matching
// JavaScript's String(number), before constructing a decimal.
func FromDouble(raw float64) decimal.Decimal {
	text := strconv.FormatFloat(raw, 'g', -1, 64)
	value, err := decimal.NewFromString(text)
	if err != nil {
		panic(fmt.Sprintf("from double %v: %v", raw, err))
	}

	return value
}

// RoundMoney rounds money to two decimal places, HALF_UP.
func RoundMoney(value decimal.Decimal) decimal.Decimal {
	return value.Round(MoneyScale)
}

// RoundHours rounds to four decimal places, HALF_UP: standby and overtime hours.
func RoundHours(value decimal.Decimal) decimal.Decimal {
	return value.Round(HoursScale)
}

// RoundPercentage rounds to five decimal places, HALF_UP: the profile's standby percentages.
func RoundPercentage(value decimal.Decimal) decimal.Decimal {
	return value.Round(PercentageScale)
}

// RoundRatePercentage rounds an allowance rate percentage to its four-place stored scale.
func RoundRatePercentage(value decimal.Decimal) decimal.Decimal {
	return value.Round(RatePercentageScale)
}

// ExactlyAtScale returns the value unchanged when it already fits the scale, and refuses rather than
// rounding away a significant difference. Trailing zeros are not a difference.
func ExactlyAtScale(value decimal.Decimal, scale int32) (decimal.Decimal, error) {
	truncated := value.Truncate(scale)

	if !truncated.Equal(value) {
		return decimal.Zero, &InexactDecimalError{Value: value.String(), Scale: scale}
	}

	return value, nil
}

// Format is the text a value is stored and emitted as: toFixed(scale), so `15` becomes `'15.0000'`.
func Format(value decimal.Decimal, scale int32) string {
	return value.StringFixed(scale)
}

// DivRound divides dividend by divisor with the same result as decimal.js's default context:
// 20 significant digits, HALF_UP. It never relies on decimal.DivisionPrecision.
func DivRound(dividend, divisor decimal.Decimal) decimal.Decimal {
	if divisor.IsZero() {
		panic("decimal division by 0")
	}

	if dividend.IsZero() {
		return decimal.Zero
	}

	a := dividend.Abs()
	b := divisor.Abs()
	expA := int64(a.Exponent()) + int64(a.NumDigits()) - 1
	expB := int64(b.Exponent()) + int64(b.NumDigits()) - 1
	exponent := expA - expB

	// A coefficient ratio can move the quotient's scientific exponent one below the difference of
	// the operands' exponents.
	if a.LessThan(b.Mul(decimal.New(1, int32(exponent)))) {
		exponent--
	}

	places := DecimalPrecision - 1 - exponent
	if places > int64(^uint32(0)>>1) {
		place := int32(^uint32(0) >> 1)
		return dividend.DivRound(divisor, place)
	}
	if places < -int64(^uint32(0)>>1) {
		return decimal.Zero
	}

	return dividend.DivRound(divisor, int32(places))
}
