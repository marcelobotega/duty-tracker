package desktop

import "github.com/marcelorodrigo/duty-tracker/app/internal/domain"

// CurrentOnCallFor answers the tray's current period from the stored rows and the business wall
// clock: the period the handover is in, or the next one, or none. The range is half-open, so at the
// handover the next period is active and the one that just ended is not.
func CurrentOnCallFor(periods []TrayPeriod, now domain.LocalDateTime) CurrentOnCall {
	var active *TrayPeriod
	var activeStart domain.LocalDateTime
	var next *TrayPeriod
	var nextStart domain.LocalDateTime

	for i := range periods {
		period := periods[i]
		start, err := domain.ParseLocalDateTime(period.StartDateTime)
		if err != nil {
			continue
		}
		end, err := domain.ParseLocalDateTime(period.EndDateTime)
		if err != nil {
			continue
		}
		startVsNow := domain.CompareLocalDateTimes(start, now)
		nowVsEnd := domain.CompareLocalDateTimes(now, end)

		switch {
		case startVsNow <= 0 && nowVsEnd < 0:
			if active == nil || domain.CompareLocalDateTimes(start, activeStart) < 0 {
				copy := period
				active = &copy
				activeStart = start
			}
		case startVsNow > 0:
			if next == nil || domain.CompareLocalDateTimes(start, nextStart) < 0 {
				copy := period
				next = &copy
				nextStart = start
			}
		}
	}

	if active != nil {
		return CurrentOnCall{Status: OnCallActive, Period: active}
	}
	if next != nil {
		return CurrentOnCall{Status: OnCallScheduled, Period: next}
	}

	return CurrentOnCall{Status: OnCallNone}
}
