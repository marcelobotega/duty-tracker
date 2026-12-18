package domain

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

// BusinessZone is the business time zone, fixed: this is what the compensation rules mean.
const BusinessZone = "Europe/Amsterdam"

// Clock is the one place the app reads the current time. Every local date and time value means a
// Europe/Amsterdam wall-clock value, so the clock answers in that zone and in nothing else.
type Clock interface {
	// NowInstant is the absolute instant, for the one caller that needs absolute time (#497).
	NowInstant() time.Time
	// Now is the current wall-clock time at the store's minute precision.
	Now() LocalDateTime
	// Today is the current calendar date in the business time zone.
	Today() LocalDate
}

var businessLocation = loadBusinessLocation()

func loadBusinessLocation() *time.Location {
	location, err := time.LoadLocation(BusinessZone)
	if err != nil {
		panic(fmt.Sprintf("load %s: %v", BusinessZone, err))
	}

	return location
}

// SystemClock is the clock production uses.
func SystemClock() Clock {
	return systemClock{}
}

type systemClock struct{}

func (systemClock) NowInstant() time.Time {
	return time.Now()
}

func (systemClock) Now() LocalDateTime {
	return BusinessWallClock(time.Now())
}

func (c systemClock) Today() LocalDate {
	return c.Now().Date
}

// FixedClock freezes the clock at an instant, for tests and golden fixtures.
func FixedClock(at time.Time) Clock {
	return fixedClock{instant: at}
}

// FixedClockFromString freezes the clock at an ISO instant such as '2026-03-29T01:30:00Z'.
func FixedClockFromString(at string) (Clock, error) {
	instant, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return nil, fmt.Errorf("not a valid instant: %s", at)
	}

	return FixedClock(instant), nil
}

type fixedClock struct {
	instant time.Time
}

func (c fixedClock) NowInstant() time.Time {
	return c.instant
}

func (c fixedClock) Now() LocalDateTime {
	return BusinessWallClock(c.instant)
}

func (c fixedClock) Today() LocalDate {
	return c.Now().Date
}

// BusinessWallClock is the wall-clock value of an instant in BusinessZone, to the minute.
func BusinessWallClock(instant time.Time) LocalDateTime {
	local := instant.In(businessLocation)

	return LocalDateTime{
		Date: LocalDate{Year: local.Year(), Month: int(local.Month()), Day: local.Day()},
		Time: LocalTime{Hour: local.Hour(), Minute: local.Minute()},
	}
}

// BusinessWallClockWithSeconds is the same wall clock at the precision a calendar occurrence
// carries (#497): the seconds survive, with no sub-second part.
func BusinessWallClockWithSeconds(instant time.Time) LocalDateTime {
	local := instant.In(businessLocation)

	return LocalDateTime{
		Date: LocalDate{Year: local.Year(), Month: int(local.Month()), Day: local.Day()},
		Time: LocalTime{Hour: local.Hour(), Minute: local.Minute(), Second: local.Second()},
	}
}
