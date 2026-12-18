package domain

import (
	"math"

	"github.com/shopspring/decimal"
)

// ClaimableOvertimeHours is the claimable hours for one overtime segment: round the duration up to
// a whole hour, with a minimum of one hour, then represent it at the four-place hours scale without
// further rounding. The value is an integer, so failure of the scale check indicates an unexpected
// change in this calculation (#495).
func ClaimableOvertimeHours(durationMinutes int) (decimal.Decimal, error) {
	wholeHours := int(math.Max(1, math.Ceil(float64(durationMinutes)/60.0)))

	return ExactlyAtScale(decimal.NewFromInt(int64(wholeHours)), HoursScale)
}
