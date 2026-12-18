package ipc

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func captureLog(t *testing.T) *strings.Builder {
	t.Helper()
	var builder strings.Builder
	previous := log.Writer()
	log.SetOutput(&builder)
	t.Cleanup(func() { log.SetOutput(previous) })

	return &builder
}

type sampleRequest struct {
	name  string
	start string
}

func validateSample(request sampleRequest) error {
	var issues ValidationIssues
	if request.name == "" {
		issues.Add("name", "name is required")
	}
	if err := contract.ValidateWallClockTimestamp(request.start); err != nil {
		issues.Add("startDateTime", err.Error())
	}

	return issues.Err()
}

func TestExecutePreservesDomainAppErrorCodes(t *testing.T) {
	_, err := Execute("sample:op", sampleRequest{}, nil, func(sampleRequest) (string, error) {
		return "", domain.NewProfileNotFoundError("No profile to read.")
	})

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "PROFILE_MISSING" || appErr.Message != "No profile to read." {
		t.Errorf("error = %+v", appErr)
	}
}

func TestExecuteValidationReturnsVALIDATIONFAILEDWithFieldIssues(t *testing.T) {
	called := false
	_, err := Execute("sample:op", sampleRequest{start: "2026-02-30T10:00"}, validateSample, func(sampleRequest) (string, error) {
		called = true
		return "ok", nil
	})

	if called {
		t.Fatal("handler ran despite invalid input")
	}

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "VALIDATION_FAILED" || appErr.Message != domain.ValidationFailedMessage {
		t.Errorf("error = %+v", appErr)
	}
	if len(appErr.Details) != 2 {
		t.Fatalf("details = %+v, want 2 field issues", appErr.Details)
	}
	if appErr.Details[0].Field != "name" || appErr.Details[0].Message != "name is required" {
		t.Errorf("details[0] = %+v", appErr.Details[0])
	}
	if appErr.Details[1].Field != "startDateTime" {
		t.Errorf("details[1] = %+v", appErr.Details[1])
	}
}

func TestExecuteUnexpectedErrorsBecomeINTERNALWithoutLeaking(t *testing.T) {
	logs := captureLog(t)
	_, err := Execute("sample:op", sampleRequest{}, nil, func(sampleRequest) (string, error) {
		return "", errors.New("SQLITE_ERROR: no such table (at /Users/me/app.db)")
	})

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "INTERNAL" || appErr.Message != UnexpectedMessage {
		t.Errorf("error = %+v, want INTERNAL with fixed message", appErr)
	}
	encoded, marshalErr := json.Marshal(appErr)
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	if strings.Contains(string(encoded), "SQLITE_ERROR") || strings.Contains(string(encoded), "/Users/me") {
		t.Errorf("INTERNAL leaked its raw message: %s", encoded)
	}
	if !strings.Contains(logs.String(), "SQLITE_ERROR") {
		t.Errorf("raw error was not logged; logs = %q", logs.String())
	}
}

func TestExecuteRecoveredPanicBecomesINTERNAL(t *testing.T) {
	captureLog(t)
	_, err := Execute("sample:op", sampleRequest{}, nil, func(sampleRequest) (string, error) {
		panic("boom with /secret/path")
	})

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "INTERNAL" || appErr.Message != UnexpectedMessage {
		t.Errorf("error = %+v", appErr)
	}
}

func TestExecuteUnknownAppErrorCodeBecomesINTERNAL(t *testing.T) {
	captureLog(t)
	_, err := Execute("sample:op", sampleRequest{}, nil, func(sampleRequest) (string, error) {
		return "", &domain.AppError{Code: "NOT_A_CODE", Message: "raw internal details"}
	})

	var appErr *domain.AppError
	if !errors.As(err, &appErr) {
		t.Fatalf("err = %v, want *domain.AppError", err)
	}
	if appErr.Code != "INTERNAL" || appErr.Message != UnexpectedMessage {
		t.Errorf("error = %+v", appErr)
	}
}

func TestMarshalErrorEmitsContractJSON(t *testing.T) {
	logs := captureLog(t)

	withDetails := domain.NewInvalidProfileError("At least one working day must be specified", "workingDays")
	payload := MarshalError(withDetails)
	if string(payload) != `{"code":"INVALID_PROFILE","message":"At least one working day must be specified","details":[{"field":"workingDays","message":"At least one working day must be specified"}]}` {
		t.Errorf("payload = %s", payload)
	}

	plain := domain.NewOnCallPeriodOverlapError()
	payload = MarshalError(plain)
	if string(payload) != `{"code":"ON_CALL_PERIOD_OVERLAP","message":"The requested period overlaps with an existing on-call period."}` {
		t.Errorf("payload = %s", payload)
	}

	payload = MarshalError(domain.NewValidationError(domain.FieldIssue{Field: "size", Message: "too big"}))
	if string(payload) != `{"code":"VALIDATION_FAILED","message":"The request did not pass validation.","details":[{"field":"size","message":"too big"}]}` {
		t.Errorf("payload = %s", payload)
	}

	payload = MarshalError(errors.New("raw secret /Users/me/app.db"))
	if string(payload) != `{"code":"INTERNAL","message":"The operation failed unexpectedly."}` {
		t.Errorf("INTERNAL payload = %s", payload)
	}
	if strings.Contains(string(payload), "secret") {
		t.Errorf("INTERNAL leaked raw message: %s", payload)
	}
	if !strings.Contains(logs.String(), "raw secret") {
		t.Errorf("unexpected error not logged; logs = %q", logs.String())
	}

	payload = MarshalError(&domain.AppError{Code: "INTERNAL", Message: "leak"})
	if string(payload) != `{"code":"INTERNAL","message":"The operation failed unexpectedly."}` {
		t.Errorf("internal AppError payload = %s", payload)
	}
}

func TestValidatePageQuery(t *testing.T) {
	negative := -1
	zero := 0
	large := 101

	if err := ValidatePageQuery(contract.PageQuery{Page: &negative}); err != nil {
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "VALIDATION_FAILED" {
			t.Fatalf("negative page error = %v", err)
		}
		if len(appErr.Details) != 1 || appErr.Details[0].Field != "page" {
			t.Errorf("negative page details = %+v", appErr.Details)
		}
	} else {
		t.Fatal("negative page accepted")
	}

	if err := ValidatePageQuery(contract.PageQuery{Size: &zero}); err == nil {
		t.Fatal("size 0 accepted")
	} else {
		var appErr *domain.AppError
		if !errors.As(err, &appErr) || appErr.Code != "VALIDATION_FAILED" ||
			len(appErr.Details) != 1 || appErr.Details[0].Field != "size" {
			t.Errorf("size 0 error = %v", err)
		}
	}

	if err := ValidatePageQuery(contract.PageQuery{Size: &large}); err == nil {
		t.Fatal("size 101 accepted")
	}

	validPage := 0
	validSize := 20
	if err := ValidatePageQuery(contract.PageQuery{Page: &validPage, Size: &validSize}); err != nil {
		t.Errorf("valid query refused: %v", err)
	}
}

type testContextKey string

const senderKey testContextKey = "sender"

func resolverFor(sender WindowIdentity, found bool) SenderResolver {
	return func(ctx context.Context) (WindowIdentity, bool) {
		value, ok := ctx.Value(senderKey).(WindowIdentity)
		if !ok {
			return WindowIdentity{}, false
		}
		return value, found
	}
}

func TestWindowTrustAllowsOnlyTheNamedMainWindow(t *testing.T) {
	mainWindow := WindowIdentity{ID: 1, Name: "main"}
	trust := NewWindowTrust(mainWindow, resolverFor(mainWindow, true))
	ctx := context.WithValue(context.Background(), senderKey, mainWindow)
	if !trust.Allows(ctx) {
		t.Fatal("main window was not trusted")
	}

	stranger := context.WithValue(
		context.Background(),
		senderKey,
		WindowIdentity{ID: 2, Name: "second"},
	)
	if trust.Allows(stranger) {
		t.Fatal("second window was trusted")
	}

	if trust.Allows(context.Background()) {
		t.Fatal("context with no sender was trusted")
	}

	unnamed := NewWindowTrust(WindowIdentity{ID: 1, Name: ""}, resolverFor(mainWindow, true))
	if unnamed.Allows(ctx) {
		t.Fatal("unnamed main window was trusted")
	}

	sameIDWrongName := context.WithValue(
		context.Background(),
		senderKey,
		WindowIdentity{ID: 1, Name: "other"},
	)
	if trust.Allows(sameIDWrongName) {
		t.Fatal("sender with a different window name was trusted")
	}
}
