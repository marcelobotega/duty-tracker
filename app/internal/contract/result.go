// Package contract holds the wire types shared by the Go services and the renderer bindings.
// It is a leaf: it imports nothing from the module.
package contract

// ErrorCode is the complete set of failures an operation may report.
type ErrorCode string

// The enumerated error codes, one per domain refusal plus the two boundary codes.
const (
	CodeValidationFailed           ErrorCode = "VALIDATION_FAILED"
	CodeInternal                   ErrorCode = "INTERNAL"
	CodeProfileMissing             ErrorCode = "PROFILE_MISSING"
	CodeProfileAlreadyExists       ErrorCode = "PROFILE_ALREADY_EXISTS"
	CodeInvalidProfile             ErrorCode = "INVALID_PROFILE"
	CodeInvalidHourlyRate          ErrorCode = "INVALID_HOURLY_RATE"
	CodeInvalidStandbyPercentage   ErrorCode = "INVALID_STANDBY_PERCENTAGE"
	CodeInvalidOnCallPeriod        ErrorCode = "INVALID_ON_CALL_PERIOD"
	CodeOnCallPeriodMissing        ErrorCode = "ON_CALL_PERIOD_MISSING"
	CodeOnCallPeriodOverlap        ErrorCode = "ON_CALL_PERIOD_OVERLAP"
	CodeInvalidPagination          ErrorCode = "INVALID_PAGINATION"
	CodeInvalidIncident            ErrorCode = "INVALID_INCIDENT"
	CodeIncidentMissing            ErrorCode = "INCIDENT_MISSING"
	CodeIncidentOverlap            ErrorCode = "INCIDENT_OVERLAP"
	CodeIncidentDuringWorkingHours ErrorCode = "INCIDENT_DURING_WORKING_HOURS"
	CodeHolidayAlreadyRegistered   ErrorCode = "HOLIDAY_ALREADY_REGISTERED"
	CodeHolidayMissing             ErrorCode = "HOLIDAY_MISSING"
	CodeHolidayDateOutOfPeriod     ErrorCode = "HOLIDAY_DATE_OUT_OF_PERIOD"
	CodeInvalidCompensationRate    ErrorCode = "INVALID_COMPENSATION_RATE"
	CodeDuplicateCompensationRate  ErrorCode = "DUPLICATE_COMPENSATION_RATE"
	CodeCompensationRateMissing    ErrorCode = "COMPENSATION_RATE_MISSING"
	CodeProtectedCompensationRate  ErrorCode = "PROTECTED_COMPENSATION_RATE"
	CodeCalendarFeedNotConfigured  ErrorCode = "CALENDAR_FEED_NOT_CONFIGURED"
	CodeInvalidCalendarFeedURL     ErrorCode = "INVALID_CALENDAR_FEED_URL"
	CodeCalendarFeedAuthentication ErrorCode = "CALENDAR_FEED_AUTHENTICATION"
	CodeCalendarFeedFetch          ErrorCode = "CALENDAR_FEED_FETCH"
	CodeCalendarFeedParse          ErrorCode = "CALENDAR_FEED_PARSE"
)

// ErrorCodes is the runtime list of every code the contract permits.
var ErrorCodes = [...]ErrorCode{
	CodeValidationFailed,
	CodeInternal,
	CodeProfileMissing,
	CodeProfileAlreadyExists,
	CodeInvalidProfile,
	CodeInvalidHourlyRate,
	CodeInvalidStandbyPercentage,
	CodeInvalidOnCallPeriod,
	CodeOnCallPeriodMissing,
	CodeOnCallPeriodOverlap,
	CodeInvalidPagination,
	CodeInvalidIncident,
	CodeIncidentMissing,
	CodeIncidentOverlap,
	CodeIncidentDuringWorkingHours,
	CodeHolidayAlreadyRegistered,
	CodeHolidayMissing,
	CodeHolidayDateOutOfPeriod,
	CodeInvalidCompensationRate,
	CodeDuplicateCompensationRate,
	CodeCompensationRateMissing,
	CodeProtectedCompensationRate,
	CodeCalendarFeedNotConfigured,
	CodeInvalidCalendarFeedURL,
	CodeCalendarFeedAuthentication,
	CodeCalendarFeedFetch,
	CodeCalendarFeedParse,
}

// FieldIssue is one field-level complaint, so a form can point at the input that failed.
type FieldIssue struct {
	// Field is the dotted path of the offending value; "" when the payload as a whole was rejected.
	Field   string `json:"field"`
	Message string `json:"message"`
}

// FailureError is the wire shape of a failed operation, serialised by MarshalError.
type FailureError struct {
	Code    ErrorCode    `json:"code"`
	Message string       `json:"message"`
	Details []FieldIssue `json:"details,omitempty"`
}
