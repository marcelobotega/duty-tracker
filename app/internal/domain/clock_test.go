package domain

import (
	"regexp"
	"testing"
	"time"
)

func fixedClockAt(t *testing.T, at string) Clock {
	t.Helper()
	clock, err := FixedClockFromString(at)
	if err != nil {
		t.Fatalf("FixedClockFromString(%q): %v", at, err)
	}
	return clock
}

func mustInstant(t *testing.T, text string) time.Time {
	t.Helper()
	instant, err := time.Parse(time.RFC3339Nano, text)
	if err != nil {
		t.Fatalf("time.Parse(%q): %v", text, err)
	}
	return instant
}

func TestBusinessClock(t *testing.T) {
	t.Run("is fixed to Europe/Amsterdam", businessZonePinned)
	t.Run("adds the seconds an ICS occurrence carries, which the store does not keep", keepsOccurrenceSeconds)
	t.Run("skips the hour Amsterdam does not have in March", skipsAmsterdamGapHour)
	t.Run("answers with the same wall clock twice for the hour Amsterdam repeats in October", repeatsAmsterdamFallHour)
	t.Run("rolls the date over at Amsterdam midnight, not at UTC midnight", rollsDateAtAmsterdamMidnight)
	t.Run("answers the store format: whole minutes, no seconds", storeFormatWholeMinutes)
	t.Run("freezes one instant for every call", freezesInstant)
	t.Run("rejects an instant it cannot read", rejectsUnreadableInstant)
	t.Run("reads the machine clock when nothing is injected", readsSystemClock)
}

func businessZonePinned(t *testing.T) {
	if BusinessZone != "Europe/Amsterdam" {
		t.Errorf("BusinessZone = %s", BusinessZone)
	}
	if got := FormatLocalDateTime(BusinessWallClock(mustInstant(t, "2026-07-01T12:00:00Z"))); got != "2026-07-01T14:00" {
		t.Errorf("wall clock = %s, want 2026-07-01T14:00", got)
	}
}

func keepsOccurrenceSeconds(t *testing.T) {
	value := BusinessWallClockWithSeconds(mustInstant(t, "2026-07-01T12:34:56Z"))
	if got := FormatLocalDate(value.Date); got != "2026-07-01" {
		t.Errorf("date = %s", got)
	}
	if got := FormatLocalTimeWithSeconds(value.Time); got != "14:34:56" {
		t.Errorf("time = %s", got)
	}
}

func skipsAmsterdamGapHour(t *testing.T) {
	clock := fixedClockAt(t, "2026-03-29T01:30:00Z")
	if got := FormatLocalDateTime(clock.Now()); got != "2026-03-29T03:30" {
		t.Errorf("now = %s", got)
	}
	if got := FormatLocalDate(clock.Today()); got != "2026-03-29" {
		t.Errorf("today = %s", got)
	}
}

func repeatsAmsterdamFallHour(t *testing.T) {
	firstPass := fixedClockAt(t, "2026-10-25T00:30:00Z")
	secondPass := fixedClockAt(t, "2026-10-25T01:30:00Z")
	if got := FormatLocalDateTime(firstPass.Now()); got != "2026-10-25T02:30" {
		t.Errorf("first pass = %s", got)
	}
	if got := FormatLocalDateTime(secondPass.Now()); got != "2026-10-25T02:30" {
		t.Errorf("second pass = %s", got)
	}
	if firstPass.NowInstant().Equal(secondPass.NowInstant()) {
		t.Error("the two instants should differ")
	}
}

func rollsDateAtAmsterdamMidnight(t *testing.T) {
	clock := fixedClockAt(t, "2026-12-31T23:30:00Z")
	if got := FormatLocalDate(clock.Today()); got != "2027-01-01" {
		t.Errorf("today = %s", got)
	}
	if got := FormatLocalDateTime(clock.Now()); got != "2027-01-01T00:30" {
		t.Errorf("now = %s", got)
	}
}

func storeFormatWholeMinutes(t *testing.T) {
	timeOfDay := fixedClockAt(t, "2026-12-01T15:36:37.527Z").Now().Time
	if timeOfDay.Second != 0 || timeOfDay.Fraction != "" {
		t.Errorf("time = %+v, want whole minutes", timeOfDay)
	}
}

func freezesInstant(t *testing.T) {
	clock := fixedClockAt(t, "2026-12-01T15:36:00Z")
	first := clock.NowInstant()
	_ = first.AddDate(1999-first.Year(), 0, 0)
	if got := clock.NowInstant(); !got.Equal(mustInstant(t, "2026-12-01T15:36:00Z")) {
		t.Errorf("frozen instant changed: %v", got)
	}
}

func rejectsUnreadableInstant(t *testing.T) {
	if _, err := FixedClockFromString("not a date"); err == nil {
		t.Error("FixedClockFromString(not a date) succeeded, want error")
	}
}

func readsSystemClock(t *testing.T) {
	clock := SystemClock()
	before := time.Now()
	instant := clock.NowInstant()
	if instant.Before(before) {
		t.Error("NowInstant is before the test started")
	}
	if FormatLocalDate(clock.Today()) != FormatLocalDate(clock.Now().Date) {
		t.Error("Today and Now().Date disagree")
	}
	shape := regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$`)
	if got := FormatLocalDateTime(clock.Now()); !shape.MatchString(got) {
		t.Errorf("now = %s, want store format", got)
	}
}
