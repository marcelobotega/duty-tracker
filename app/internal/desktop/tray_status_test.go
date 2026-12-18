package desktop

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func localDateTime(t *testing.T, text string) domain.LocalDateTime {
	t.Helper()
	value, err := domain.ParseLocalDateTime(text)
	if err != nil {
		t.Fatalf("ParseLocalDateTime(%q): %v", text, err)
	}

	return value
}

func TestCurrentOnCallForPicksTheActiveOrNextPeriod(t *testing.T) {
	ended := TrayPeriod{ID: 1, StartDateTime: "2025-12-29T14:00", EndDateTime: "2026-01-05T14:00"}
	active := TrayPeriod{ID: 2, StartDateTime: "2026-01-05T14:00", EndDateTime: "2026-01-12T14:00"}
	later := TrayPeriod{ID: 3, StartDateTime: "2026-01-12T14:00", EndDateTime: "2026-01-19T14:00"}
	all := []TrayPeriod{later, active, ended}

	cases := []struct {
		name       string
		now        string
		periods    []TrayPeriod
		wantStatus OnCallStatus
		wantID     int
	}{
		{name: "inside a period", now: "2026-01-08T09:00", periods: all, wantStatus: OnCallActive, wantID: 2},
		{name: "at the handover the next period is active", now: "2026-01-05T14:00", periods: all, wantStatus: OnCallActive, wantID: 2},
		{name: "one minute before the handover", now: "2026-01-05T13:59", periods: all, wantStatus: OnCallActive, wantID: 1},
		{name: "between periods picks the earliest next", now: "2026-01-05T14:00", periods: []TrayPeriod{later, active}, wantStatus: OnCallActive, wantID: 2},
		{name: "before all picks the earliest", now: "2025-12-01T09:00", periods: all, wantStatus: OnCallScheduled, wantID: 1},
		{name: "after all has none", now: "2026-02-01T09:00", periods: all, wantStatus: OnCallNone},
		{name: "no periods has none", now: "2026-01-08T09:00", periods: nil, wantStatus: OnCallNone},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := CurrentOnCallFor(tc.periods, localDateTime(t, tc.now))
			if got.Status != tc.wantStatus {
				t.Fatalf("status = %q, want %q", got.Status, tc.wantStatus)
			}
			if tc.wantStatus == OnCallNone {
				if got.Period != nil {
					t.Fatalf("period = %+v, want nil", got.Period)
				}
				return
			}
			if got.Period == nil || got.Period.ID != tc.wantID {
				t.Fatalf("period = %+v, want id %d", got.Period, tc.wantID)
			}
		})
	}
}

func TestCurrentOnCallForSchedulesNextAfterTheActiveOne(t *testing.T) {
	periods := []TrayPeriod{
		{ID: 1, StartDateTime: "2026-01-05T14:00", EndDateTime: "2026-01-12T14:00"},
		{ID: 2, StartDateTime: "2026-01-12T14:00", EndDateTime: "2026-01-19T14:00"},
	}

	got := CurrentOnCallFor(periods, localDateTime(t, "2026-01-06T08:00"))
	if got.Status != OnCallActive || got.Period == nil || got.Period.ID != 1 {
		t.Fatalf("got %+v, want active period 1", got)
	}
}
