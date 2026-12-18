package ipc

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"runtime/debug"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// UnexpectedMessage is the one message an INTERNAL failure carries. An unexpected error's own
// message is logged in the main process and never crosses the boundary.
const UnexpectedMessage = "The operation failed unexpectedly."

// InternalError is the boundary's refusal for a bug or an unrecognised failure.
func InternalError() *domain.AppError {
	return &domain.AppError{
		Code:    string(contract.CodeInternal),
		Message: UnexpectedMessage,
	}
}

// Execute runs one service operation: it validates the request, guards against panics, and maps
// every failure to a domain.AppError the renderer can decode. A validation failure is
// VALIDATION_FAILED with its field issues; a domain refusal keeps its own code; anything else is
// logged and becomes INTERNAL without leaking its message.
func Execute[Input, Output any](
	operation string,
	input Input,
	validate func(Input) error,
	handler func(Input) (Output, error),
) (out Output, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			log.Printf("[ipc] %s panicked: %v\n%s", operation, recovered, debug.Stack())
			var zero Output
			out = zero
			err = InternalError()
		}
	}()

	if validate != nil {
		if validationErr := validate(input); validationErr != nil {
			return out, normalizeError(operation, validationErr)
		}
	}

	out, err = handler(input)
	if err != nil {
		var zero Output
		out = zero

		return out, normalizeError(operation, err)
	}

	return out, nil
}

// NormalizeError maps an operation failure to the contract's error vocabulary.
func NormalizeError(operation string, err error) error {
	return normalizeError(operation, err)
}

func normalizeError(operation string, err error) error {
	if err == nil {
		return nil
	}

	var appErr *domain.AppError
	if errors.As(err, &appErr) && isUsableCode(appErr.Code) {
		if contract.ErrorCode(appErr.Code) == contract.CodeInternal {
			return InternalError()
		}

		return appErr
	}

	log.Printf("[ipc] %s failed unexpectedly: %v", operation, err)

	return InternalError()
}

func isUsableCode(code string) bool {
	if code == "" {
		return false
	}

	for _, known := range contract.ErrorCodes {
		if string(known) == code {
			return true
		}
	}

	return false
}

// MarshalError is wired into application.ServiceOptions so a rejected Wails call carries the
// contract's {code,message,details} JSON as its cause. It never emits an unexpected error's raw
// message or details.
func MarshalError(err error) []byte {
	if err == nil {
		return marshalFailure(InternalError())
	}

	var appErr *domain.AppError
	if !errors.As(err, &appErr) || !isUsableCode(appErr.Code) ||
		contract.ErrorCode(appErr.Code) == contract.CodeInternal {
		log.Printf("[ipc] failed unexpectedly: %v", err)

		return marshalFailure(InternalError())
	}

	return marshalFailure(appErr)
}

func marshalFailure(appErr *domain.AppError) []byte {
	details := make([]contract.FieldIssue, 0, len(appErr.Details))
	for _, issue := range appErr.Details {
		details = append(details, contract.FieldIssue{Field: issue.Field, Message: issue.Message})
	}

	failure := contract.FailureError{
		Code:    contract.ErrorCode(appErr.Code),
		Message: appErr.Message,
		Details: details,
	}

	encoded, err := json.Marshal(failure)
	if err != nil {
		// FailureError is plain data; this cannot happen, but MarshalError is not allowed to fail.
		return []byte(fmt.Sprintf(`{"code":%q,"message":%q}`, contract.CodeInternal, UnexpectedMessage))
	}

	return encoded
}

// ValidationIssues collects field-level validation complaints. Any issue yields VALIDATION_FAILED
// with those details; no issue yields nil.
type ValidationIssues struct {
	issues []domain.FieldIssue
}

// Add records one field-level issue. An empty field names the payload as a whole.
func (v *ValidationIssues) Add(field, message string) {
	v.issues = append(v.issues, domain.FieldIssue{Field: field, Message: message})
}

// Err returns the VALIDATION_FAILED error when issues were collected.
func (v *ValidationIssues) Err() error {
	if len(v.issues) == 0 {
		return nil
	}

	return domain.NewValidationError(v.issues...)
}

// ValidatePageQuery checks the pagination bounds the wire contract promises. The sort text is
// parsed by the use-case helper, so its whitelist refusal stays INVALID_PAGINATION.
func ValidatePageQuery(query contract.PageQuery) error {
	var issues ValidationIssues

	if query.Page != nil && *query.Page < 0 {
		issues.Add("page", "Page index must be zero or positive.")
	}
	if query.Size != nil {
		if *query.Size < 1 {
			issues.Add("size", "Page size must be at least 1.")
		} else if *query.Size > 100 {
			issues.Add("size", "Page size must not exceed 100.")
		}
	}

	return issues.Err()
}

// WindowIdentity is the subset of the calling window the trusted-sender check compares without
// importing Wails into this package.
type WindowIdentity struct {
	ID   uint
	Name string
}

// SenderResolver reads the calling window from a request context. The shell supplies the Wails
// implementation (it alone imports pkg/application).
type SenderResolver func(context.Context) (WindowIdentity, bool)

// WindowTrust is the main-window sender check: a sidebar:set report from any other sender or a
// context the shell could not resolve is silently ignored, and the main window must carry a
// non-empty Name so the Wails transport always overwrites the window-name header.
type WindowTrust struct {
	mainWindow WindowIdentity
	resolve    SenderResolver
}

// NewWindowTrust builds the trusted-sender guard for the main window.
func NewWindowTrust(mainWindow WindowIdentity, resolve SenderResolver) WindowTrust {
	return WindowTrust{mainWindow: mainWindow, resolve: resolve}
}

// Allows reports whether the request context names the main window. An unnamed main window is never
// trusted.
func (t WindowTrust) Allows(ctx context.Context) bool {
	if t.mainWindow.ID == 0 || t.mainWindow.Name == "" || t.resolve == nil {
		return false
	}

	sender, ok := t.resolve(ctx)
	if !ok {
		return false
	}

	return sender.ID == t.mainWindow.ID && sender.Name == t.mainWindow.Name
}
