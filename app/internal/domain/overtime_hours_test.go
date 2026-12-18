package domain

import (
	"fmt"
	"testing"

	"github.com/shopspring/decimal"
)

func TestClaimableOvertimeHours(t *testing.T) {
	// `overtime-rounds-up-to-whole-hours`: a 1h15m segment claims 2 hours, and the stored four
	// decimals stay intact.
	cases := []struct {
		minutes  int
		expected string
	}{
		{0, "1.0000"},
		{1, "1.0000"},
		{59, "1.0000"},
		{60, "1.0000"},
		{61, "2.0000"},
		{75, "2.0000"},
		{120, "2.0000"},
		{121, "3.0000"},
	}
	for _, tc := range cases {
		t.Run(fmt.Sprintf("claims %d minutes as %s, at least one hour and rounded up", tc.minutes, tc.expected), func(t *testing.T) {
			hours, err := ClaimableOvertimeHours(tc.minutes)
			if err != nil {
				t.Fatalf("ClaimableOvertimeHours(%d): %v", tc.minutes, err)
			}
			if got := Format(hours, HoursScale); got != tc.expected {
				t.Errorf("ClaimableOvertimeHours(%d) = %s, want %s", tc.minutes, got, tc.expected)
			}
		})
	}

	t.Run("returns the value the exactness assertion approved, never a rounded one", func(t *testing.T) {
		hours, err := ClaimableOvertimeHours(75)
		if err != nil {
			t.Fatalf("ClaimableOvertimeHours(75): %v", err)
		}
		if !hours.Equal(decimal.NewFromInt(2)) {
			t.Errorf("hours = %s, want 2", hours)
		}
	})
}
