package domain

import (
	"strings"

	"github.com/shopspring/decimal"
)

// ProfileInput is the profile request as the domain receives it: absent or null values are nil.
type ProfileInput struct {
	WorkingDays                           []DayOfWeek
	WorkStartTime                         *string
	WorkEndTime                           *string
	HourlyRate                            *string
	StandbyWeekdaySaturdayPercentage      *string
	StandbyWeekdaySundayHolidayPercentage *string
	CalendarFeedURL                       *string
}

// ValidatedProfileInput is the request after the field rules have run. Times are 'HH:MM:SS'.
type ValidatedProfileInput struct {
	WorkingDays                           []DayOfWeek
	WorkStartTime                         string
	WorkEndTime                           string
	HourlyRate                            *string
	StandbyWeekdaySaturdayPercentage      *string
	StandbyWeekdaySundayHolidayPercentage *string
	CalendarFeedURL                       *string
}

// ProfileValues is what a create or update writes, at the scale the columns keep.
type ProfileValues struct {
	WorkingDays                           []DayOfWeek
	WorkStartTime                         string
	WorkEndTime                           string
	HourlyRate                            string
	StandbyWeekdaySaturdayPercentage      string
	StandbyWeekdaySundayHolidayPercentage string
	CalendarFeedURL                       *string
}

// DefaultProfileValues are the defaults a create applies to values the request omits.
var DefaultProfileValues = struct {
	HourlyRate                            string
	StandbyWeekdaySaturdayPercentage      string
	StandbyWeekdaySundayHolidayPercentage string
}{
	HourlyRate:                            "1.00",
	StandbyWeekdaySaturdayPercentage:      "0.06700",
	StandbyWeekdaySundayHolidayPercentage: "0.08400",
}

var (
	minimumHourlyRate        = decimal.NewFromInt(1)
	minimumStandbyPercentage = decimal.RequireFromString("0.001")
)

// ValidateProfileInput validates fields in a fixed order. A payload with several faults reports the
// first one reached, which makes the field a caller sees predictable. The failure carries the
// input's name in its details, so a form can point at it.
func ValidateProfileInput(input ProfileInput) (ValidatedProfileInput, error) {
	if len(input.WorkingDays) == 0 {
		return ValidatedProfileInput{}, NewInvalidProfileError(
			"At least one working day must be specified",
			"workingDays",
		)
	}

	if input.WorkStartTime == nil || input.WorkEndTime == nil {
		return ValidatedProfileInput{}, NewInvalidProfileError(
			"workEndTime must be after workStartTime",
			"workEndTime",
		)
	}

	start, err := ParseLocalTime(*input.WorkStartTime)
	if err != nil {
		return ValidatedProfileInput{}, err
	}
	end, err := ParseLocalTime(*input.WorkEndTime)
	if err != nil {
		return ValidatedProfileInput{}, err
	}

	// At time-of-day precision, a window that advances by seconds is legal; comparing only to the
	// minute would reject it.
	if CompareLocalTimes(end, start) <= 0 {
		return ValidatedProfileInput{}, NewInvalidProfileError(
			"workEndTime must be after workStartTime",
			"workEndTime",
		)
	}

	if input.HourlyRate != nil {
		hourlyRate, err := FromStored(*input.HourlyRate)
		if err != nil {
			return ValidatedProfileInput{}, err
		}
		if hourlyRate.LessThanOrEqual(minimumHourlyRate) {
			return ValidatedProfileInput{}, NewInvalidHourlyRateError("", "hourlyRate")
		}
	}

	if err := requireStandbyFloor(input.StandbyWeekdaySaturdayPercentage, "standbyWeekdaySaturdayPercentage"); err != nil {
		return ValidatedProfileInput{}, err
	}
	if err := requireStandbyFloor(input.StandbyWeekdaySundayHolidayPercentage, "standbyWeekdaySundayHolidayPercentage"); err != nil {
		return ValidatedProfileInput{}, err
	}

	// Validate non-blank URLs after trimming; ResolveProfileValues trims and clears the stored
	// value.
	if input.CalendarFeedURL != nil && strings.TrimSpace(*input.CalendarFeedURL) != "" {
		if err := ValidateCalendarFeedURL(strings.TrimSpace(*input.CalendarFeedURL)); err != nil {
			return ValidatedProfileInput{}, err
		}
	}

	return ValidatedProfileInput{
		WorkingDays:                           uniqueDays(input.WorkingDays),
		WorkStartTime:                         FormatLocalTimeWithSeconds(start),
		WorkEndTime:                           FormatLocalTimeWithSeconds(end),
		HourlyRate:                            input.HourlyRate,
		StandbyWeekdaySaturdayPercentage:      input.StandbyWeekdaySaturdayPercentage,
		StandbyWeekdaySundayHolidayPercentage: input.StandbyWeekdaySundayHolidayPercentage,
		CalendarFeedURL:                       input.CalendarFeedURL,
	}, nil
}

// ResolveProfileValues resolves the values to store: a validated payload over the defaults, or over
// the row an update is replacing for the three fields a request may omit.
func ResolveProfileValues(input ValidatedProfileInput, existing *ProfileValues) (ProfileValues, error) {
	hourlyRateText := input.HourlyRate
	if hourlyRateText == nil && existing != nil {
		hourlyRateText = &existing.HourlyRate
	}
	if hourlyRateText == nil {
		hourlyRateText = &DefaultProfileValues.HourlyRate
	}
	hourlyRate, err := storedMoney(*hourlyRateText)
	if err != nil {
		return ProfileValues{}, err
	}

	saturdayText := input.StandbyWeekdaySaturdayPercentage
	if saturdayText == nil && existing != nil {
		saturdayText = &existing.StandbyWeekdaySaturdayPercentage
	}
	if saturdayText == nil {
		saturdayText = &DefaultProfileValues.StandbyWeekdaySaturdayPercentage
	}
	saturday, err := storedPercentage(*saturdayText)
	if err != nil {
		return ProfileValues{}, err
	}

	sundayText := input.StandbyWeekdaySundayHolidayPercentage
	if sundayText == nil && existing != nil {
		sundayText = &existing.StandbyWeekdaySundayHolidayPercentage
	}
	if sundayText == nil {
		sundayText = &DefaultProfileValues.StandbyWeekdaySundayHolidayPercentage
	}
	sunday, err := storedPercentage(*sundayText)
	if err != nil {
		return ProfileValues{}, err
	}

	return ProfileValues{
		WorkingDays:                           input.WorkingDays,
		WorkStartTime:                         input.WorkStartTime,
		WorkEndTime:                           input.WorkEndTime,
		HourlyRate:                            hourlyRate,
		StandbyWeekdaySaturdayPercentage:      saturday,
		StandbyWeekdaySundayHolidayPercentage: sunday,
		CalendarFeedURL:                       resolveCalendarFeedURL(input.CalendarFeedURL, existing),
	}, nil
}

func requireStandbyFloor(value *string, field string) error {
	if value == nil {
		return nil
	}

	parsed, err := FromStored(*value)
	if err != nil {
		return err
	}
	if parsed.LessThan(minimumStandbyPercentage) {
		return NewInvalidStandbyPercentageError(
			field+" must be at least 0.001 when provided",
			field,
		)
	}

	return nil
}

// resolveCalendarFeedURL applies the two use cases' rule: a value the request omits keeps what the
// row has, and a blank one clears it.
func resolveCalendarFeedURL(value *string, existing *ProfileValues) *string {
	if value == nil {
		if existing == nil {
			return nil
		}

		return existing.CalendarFeedURL
	}

	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil
	}

	return &trimmed
}

func storedMoney(text string) (string, error) {
	value, err := FromStored(text)
	if err != nil {
		return "", err
	}

	return Format(RoundMoney(value), MoneyScale), nil
}

func storedPercentage(text string) (string, error) {
	value, err := FromStored(text)
	if err != nil {
		return "", err
	}

	return Format(RoundPercentage(value), PercentageScale), nil
}
