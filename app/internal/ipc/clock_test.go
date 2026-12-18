package ipc

import (
	"errors"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func fixedClockAt(t *testing.T, instant string) domain.Clock {
	t.Helper()
	clock, err := domain.FixedClockFromString(instant)
	if err != nil {
		t.Fatalf("FixedClockFromString(%q): %v", instant, err)
	}
	return clock
}

func TestClockNow(t *testing.T) {
	service := NewClockService(fixedClockAt(t, "2026-01-04T23:30:00Z"))

	result, err := service.Now()
	if err != nil {
		t.Fatalf("Now(): %v", err)
	}
	if result.Now != "2026-01-05T00:30" {
		t.Errorf("Now = %q, want 2026-01-05T00:30", result.Now)
	}
}

func TestClockNowRefusalDoesNotLeak(t *testing.T) {
	service := NewClockService(fixedClockAt(t, "2026-01-04T23:30:00Z"))
	_ = service

	// A nil clock is a bug: the panic guard turns it into a logged INTERNAL instead of letting
	// Wails surface a raw panic message.
	broken := NewClockService(nil)
	_, err := broken.Now()
	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "INTERNAL" || appErr.Message != UnexpectedMessage {
		t.Errorf("error = %+v, want INTERNAL with fixed message", appErr)
	}
}
