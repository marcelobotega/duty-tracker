package desktop

import (
	"errors"
	"reflect"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
)

func TestClipboardWriteTextForwardsTheReportJSON(t *testing.T) {
	var written []string
	service := NewClipboardService(func(text string) bool {
		written = append(written, text)

		return true
	})

	if err := service.WriteText(contract.ClipboardWriteTextRequest{Text: `{"standbyLines":[]}`}); err != nil {
		t.Fatalf("WriteText: %v", err)
	}
	if !reflect.DeepEqual(written, []string{`{"standbyLines":[]}`}) {
		t.Fatalf("written = %v, want the request text once", written)
	}
}

func TestClipboardWriteTextRefusesEmptyText(t *testing.T) {
	called := false
	service := NewClipboardService(func(string) bool {
		called = true

		return true
	})

	err := service.WriteText(contract.ClipboardWriteTextRequest{Text: ""})
	if called {
		t.Fatal("clipboard seam was called for empty text")
	}

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v (%T), want *domain.AppError", err, err)
	}
	if appErr.Code != "VALIDATION_FAILED" || appErr.Message != domain.ValidationFailedMessage {
		t.Fatalf("error = %+v, want VALIDATION_FAILED", appErr)
	}
	wantDetails := []domain.FieldIssue{{
		Field:   "text",
		Message: "String must contain at least 1 character(s)",
	}}
	if !reflect.DeepEqual(appErr.Details, wantDetails) {
		t.Fatalf("details = %+v, want %+v", appErr.Details, wantDetails)
	}
}

func TestClipboardWriteTextFailsWhenTheSeamRefuses(t *testing.T) {
	service := NewClipboardService(func(string) bool { return false })

	assertInternalFailure(t, service.WriteText(contract.ClipboardWriteTextRequest{Text: "{}"}))
}

func TestClipboardWriteTextFailsWithoutASeam(t *testing.T) {
	service := NewClipboardService(nil)

	assertInternalFailure(t, service.WriteText(contract.ClipboardWriteTextRequest{Text: "{}"}))
}

func assertInternalFailure(t *testing.T, err error) {
	t.Helper()

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v (%T), want *domain.AppError", err, err)
	}
	if appErr.Code != "INTERNAL" || appErr.Message != ipc.UnexpectedMessage {
		t.Fatalf("error = %+v, want INTERNAL", appErr)
	}
}
