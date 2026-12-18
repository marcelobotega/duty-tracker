package domain

import "fmt"

// FieldIssue is one field-level complaint carried by a domain refusal or a validation failure.
type FieldIssue struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// AppError is a failure the app means to report. Anything else that reaches the boundary is a bug
// and becomes INTERNAL, so a use case says what it means rather than leaking whatever it caught.
type AppError struct {
	Code    string       `json:"code"`
	Message string       `json:"message"`
	Details []FieldIssue `json:"details,omitempty"`
	Cause   error        `json:"-"`
}

func (e *AppError) Error() string {
	return e.Message
}

// Unwrap exposes the wrapped cause to errors.Is/errors.As.
func (e *AppError) Unwrap() error {
	return e.Cause
}

// ValidationFailedMessage is the message every VALIDATION_FAILED carries.
const ValidationFailedMessage = "The request did not pass validation."

// NewValidationError wraps field-level validation issues as VALIDATION_FAILED.
func NewValidationError(details ...FieldIssue) *AppError {
	return &AppError{Code: "VALIDATION_FAILED", Message: ValidationFailedMessage, Details: details}
}

func fieldDetails(field []string, message string) []FieldIssue {
	if len(field) == 0 {
		return nil
	}

	return []FieldIssue{{Field: field[0], Message: message}}
}

// NewProfileAlreadyExistsError reports PROFILE_ALREADY_EXISTS.
func NewProfileAlreadyExistsError(message ...string) *AppError {
	msg := "An engineer profile already exists"
	if len(message) > 0 {
		msg = message[0]
	}

	return &AppError{Code: "PROFILE_ALREADY_EXISTS", Message: msg}
}

// NewProfileNotFoundError reports PROFILE_MISSING.
func NewProfileNotFoundError(message ...string) *AppError {
	msg := "No engineer profile found to delete"
	if len(message) > 0 {
		msg = message[0]
	}

	return &AppError{Code: "PROFILE_MISSING", Message: msg}
}

// NewInvalidProfileError reports INVALID_PROFILE with an optional field.
func NewInvalidProfileError(message string, field ...string) *AppError {
	return &AppError{Code: "INVALID_PROFILE", Message: message, Details: fieldDetails(field, message)}
}

// NewInvalidHourlyRateError reports INVALID_HOURLY_RATE. With no arguments it uses the default
// message; one argument is the message; two are message and field (an empty message keeps the
// default, matching the TypeScript constructor's undefined message).
func NewInvalidHourlyRateError(args ...string) *AppError {
	message := "Hourly rate must be greater than 1"
	var field []string
	switch len(args) {
	case 0:
	case 1:
		message = args[0]
	default:
		if args[0] != "" {
			message = args[0]
		}
		field = []string{args[1]}
	}

	return &AppError{Code: "INVALID_HOURLY_RATE", Message: message, Details: fieldDetails(field, message)}
}

// NewInvalidStandbyPercentageError reports INVALID_STANDBY_PERCENTAGE with an optional field.
func NewInvalidStandbyPercentageError(message string, field ...string) *AppError {
	return &AppError{Code: "INVALID_STANDBY_PERCENTAGE", Message: message, Details: fieldDetails(field, message)}
}

// NewInvalidOnCallPeriodError reports INVALID_ON_CALL_PERIOD.
func NewInvalidOnCallPeriodError(message string) *AppError {
	return &AppError{Code: "INVALID_ON_CALL_PERIOD", Message: message}
}

// NewOnCallPeriodNotFoundError reports ON_CALL_PERIOD_MISSING for an id.
func NewOnCallPeriodNotFoundError(id int) *AppError {
	return &AppError{Code: "ON_CALL_PERIOD_MISSING", Message: fmt.Sprintf("On-call period not found: %d", id)}
}

// NewOnCallPeriodOverlapError reports ON_CALL_PERIOD_OVERLAP.
func NewOnCallPeriodOverlapError() *AppError {
	return &AppError{
		Code:    "ON_CALL_PERIOD_OVERLAP",
		Message: "The requested period overlaps with an existing on-call period.",
	}
}

// NewInvalidPaginationError reports INVALID_PAGINATION.
func NewInvalidPaginationError(message string) *AppError {
	return &AppError{Code: "INVALID_PAGINATION", Message: message}
}

// NewInvalidIncidentError reports INVALID_INCIDENT.
func NewInvalidIncidentError(message string) *AppError {
	return &AppError{Code: "INVALID_INCIDENT", Message: message}
}

// NewIncidentNotFoundError reports INCIDENT_MISSING for an id.
func NewIncidentNotFoundError(id int) *AppError {
	return &AppError{Code: "INCIDENT_MISSING", Message: fmt.Sprintf("Incident not found: %d", id)}
}

// NewIncidentOverlapError reports INCIDENT_OVERLAP.
func NewIncidentOverlapError() *AppError {
	return &AppError{
		Code:    "INCIDENT_OVERLAP",
		Message: "Incident overlaps with an existing incident in the same on-call period",
	}
}

// NewIncidentDuringWorkingHoursError reports INCIDENT_DURING_WORKING_HOURS.
func NewIncidentDuringWorkingHoursError() *AppError {
	return &AppError{Code: "INCIDENT_DURING_WORKING_HOURS", Message: "All hours fall within working hours"}
}

// NewHolidayAlreadyRegisteredError reports HOLIDAY_ALREADY_REGISTERED.
func NewHolidayAlreadyRegisteredError(details ...FieldIssue) *AppError {
	return &AppError{
		Code:    "HOLIDAY_ALREADY_REGISTERED",
		Message: "Holiday already registered for this date",
		Details: details,
	}
}

// NewHolidayDateOutOfPeriodError reports HOLIDAY_DATE_OUT_OF_PERIOD (#492), carrying the offending
// row's path when given.
func NewHolidayDateOutOfPeriodError(message string, details ...FieldIssue) *AppError {
	return &AppError{Code: "HOLIDAY_DATE_OUT_OF_PERIOD", Message: message, Details: details}
}

// NewHolidayNotFoundError reports HOLIDAY_MISSING.
func NewHolidayNotFoundError(message string) *AppError {
	return &AppError{Code: "HOLIDAY_MISSING", Message: message}
}

// NewInvalidCompensationRateError reports INVALID_COMPENSATION_RATE with an optional field.
func NewInvalidCompensationRateError(message string, field ...string) *AppError {
	return &AppError{Code: "INVALID_COMPENSATION_RATE", Message: message, Details: fieldDetails(field, message)}
}

// NewDuplicateCompensationRateError reports DUPLICATE_COMPENSATION_RATE.
func NewDuplicateCompensationRateError(message string) *AppError {
	return &AppError{Code: "DUPLICATE_COMPENSATION_RATE", Message: message}
}

// NewCompensationRateNotFoundError reports COMPENSATION_RATE_MISSING.
func NewCompensationRateNotFoundError(message string) *AppError {
	return &AppError{Code: "COMPENSATION_RATE_MISSING", Message: message}
}

// ProtectedCompensationRateError is the one refusal that exposes its rate id as well as its
// AppError code and message.
type ProtectedCompensationRateError struct {
	*AppError
	CompensationRateID int
}

// NewProtectedCompensationRateError reports PROTECTED_COMPENSATION_RATE for a rate id.
func NewProtectedCompensationRateError(compensationRateID int) *ProtectedCompensationRateError {
	return &ProtectedCompensationRateError{
		AppError: &AppError{
			Code: "PROTECTED_COMPENSATION_RATE",
			Message: fmt.Sprintf(
				"Compensation rate %d is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted",
				compensationRateID,
			),
		},
		CompensationRateID: compensationRateID,
	}
}

// Unwrap exposes the embedded AppError to errors.As.
func (e *ProtectedCompensationRateError) Unwrap() error {
	return e.AppError
}

// NewCalendarFeedNotConfiguredError reports CALENDAR_FEED_NOT_CONFIGURED.
func NewCalendarFeedNotConfiguredError() *AppError {
	return &AppError{
		Code:    "CALENDAR_FEED_NOT_CONFIGURED",
		Message: "No calendar feed URL is configured in the engineer profile",
	}
}

// NewInvalidCalendarFeedURL reports INVALID_CALENDAR_FEED_URL with an optional field.
func NewInvalidCalendarFeedURL(message string, field ...string) *AppError {
	return &AppError{Code: "INVALID_CALENDAR_FEED_URL", Message: message, Details: fieldDetails(field, message)}
}

// NewCalendarFeedAuthenticationError reports CALENDAR_FEED_AUTHENTICATION.
func NewCalendarFeedAuthenticationError(message ...string) *AppError {
	msg := "The calendar feed URL was rejected by the upstream server. Please check the URL in your profile."
	if len(message) > 0 {
		msg = message[0]
	}

	return &AppError{Code: "CALENDAR_FEED_AUTHENTICATION", Message: msg}
}

// NewCalendarFeedFetchError reports CALENDAR_FEED_FETCH, carrying an optional cause.
func NewCalendarFeedFetchError(message string, cause ...error) *AppError {
	var wrapped error
	if len(cause) > 0 {
		wrapped = cause[0]
	}

	return &AppError{Code: "CALENDAR_FEED_FETCH", Message: message, Cause: wrapped}
}

// NewCalendarFeedParseError reports CALENDAR_FEED_PARSE, carrying an optional cause.
func NewCalendarFeedParseError(message string, cause ...error) *AppError {
	var wrapped error
	if len(cause) > 0 {
		wrapped = cause[0]
	}

	return &AppError{Code: "CALENDAR_FEED_PARSE", Message: message, Cause: wrapped}
}
