package ipc

import (
	"fmt"
	"strings"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

var dayOfWeekOptions = `Invalid option: expected one of "MONDAY"|"TUESDAY"|"WEDNESDAY"|"THURSDAY"|"FRIDAY"|"SATURDAY"|"SUNDAY"`

const themePreferenceOptions = `Invalid option: expected one of "system"|"light"|"dark"`

const overtimeDayTypeOptions = `Invalid option: expected one of "WEEKDAY"|"SATURDAY"|"SUNDAY_HOLIDAY"`

const requiredStringMessage = "Invalid input: expected string, received undefined"

// validateProfileInput checks the wire shapes the contract promises; the domain rules run after in
// the use case. It mirrors the Zod schema the Electron contract validated at this boundary.
func validateProfileInput(input contract.EngineerProfileInput) error {
	var issues ValidationIssues

	for i, day := range input.WorkingDays {
		if !isContractDay(day) {
			issues.Add(fmt.Sprintf("workingDays.%d", i), dayOfWeekOptions)
		}
	}
	if input.WorkStartTime != nil {
		if err := contract.ValidateTimeOfDay(*input.WorkStartTime); err != nil {
			issues.Add("workStartTime", err.Error())
		}
	}
	if input.WorkEndTime != nil {
		if err := contract.ValidateTimeOfDay(*input.WorkEndTime); err != nil {
			issues.Add("workEndTime", err.Error())
		}
	}
	if input.HourlyRate != nil {
		if err := contract.ValidateDecimalString(*input.HourlyRate); err != nil {
			issues.Add("hourlyRate", err.Error())
		}
	}
	if input.StandbyWeekdaySaturdayPercentage != nil {
		if err := contract.ValidateDecimalString(*input.StandbyWeekdaySaturdayPercentage); err != nil {
			issues.Add("standbyWeekdaySaturdayPercentage", err.Error())
		}
	}
	if input.StandbyWeekdaySundayHolidayPercentage != nil {
		if err := contract.ValidateDecimalString(*input.StandbyWeekdaySundayHolidayPercentage); err != nil {
			issues.Add("standbyWeekdaySundayHolidayPercentage", err.Error())
		}
	}

	return issues.Err()
}

// validateCompensationRateInput checks the wire shapes the contract promises; the domain rules
// run after in the use case. It mirrors the Zod schema the Electron contract validated here.
func validateCompensationRateInput(input contract.CompensationRateInput) error {
	var issues ValidationIssues

	if input.OvertimeDayType != nil && !isOvertimeDayType(*input.OvertimeDayType) {
		issues.Add("overtimeDayType", overtimeDayTypeOptions)
	}
	if input.Label == nil {
		issues.Add("label", requiredStringMessage)
	}
	if input.TimeFrom != nil {
		if err := contract.ValidateSlotTime(*input.TimeFrom); err != nil {
			issues.Add("timeFrom", err.Error())
		}
	}
	if input.TimeTo != nil {
		if err := contract.ValidateSlotTime(*input.TimeTo); err != nil {
			issues.Add("timeTo", err.Error())
		}
	}
	if input.Percentage == nil {
		issues.Add("percentage", requiredStringMessage)
	} else if err := contract.ValidateDecimalString(*input.Percentage); err != nil {
		issues.Add("percentage", err.Error())
	}

	return issues.Err()
}

func validateCompensationRateEdit(input contract.CompensationRateEdit) error {
	var issues ValidationIssues

	if input.Label == nil {
		issues.Add("label", requiredStringMessage)
	}
	if input.Percentage == nil {
		issues.Add("percentage", requiredStringMessage)
	} else if err := contract.ValidateDecimalString(*input.Percentage); err != nil {
		issues.Add("percentage", err.Error())
	}

	return issues.Err()
}

func validateNewOnCallPeriod(input contract.NewOnCallPeriod) error {
	var issues ValidationIssues
	validateRequiredWallClock(&issues, "startDateTime", input.StartDateTime)
	validateRequiredWallClock(&issues, "endDateTime", input.EndDateTime)

	return issues.Err()
}

func validateOnCallPeriodUpdate(input contract.OnCallPeriodUpdate) error {
	var issues ValidationIssues
	validateRequiredWallClock(&issues, "startDateTime", input.StartDateTime)
	validateRequiredWallClock(&issues, "endDateTime", input.EndDateTime)

	return issues.Err()
}

func validateIncidentLog(input contract.IncidentLogRequest) error {
	var issues ValidationIssues
	if input.Name == nil {
		issues.Add("name", requiredStringMessage)
	}
	validateRequiredWallClock(&issues, "startDateTime", input.StartDateTime)
	validateRequiredWallClock(&issues, "endDateTime", input.EndDateTime)

	return issues.Err()
}

func validateIncidentUpdate(input contract.IncidentUpdate) error {
	var issues ValidationIssues
	if input.Name == nil {
		issues.Add("name", requiredStringMessage)
	}
	validateRequiredWallClock(&issues, "startDateTime", input.StartDateTime)
	validateRequiredWallClock(&issues, "endDateTime", input.EndDateTime)

	return issues.Err()
}

func validateIncidentListQuery(input contract.IncidentListQuery) error {
	return ValidatePageQuery(contract.PageQuery{
		Page: input.Page,
		Size: input.Size,
		Sort: input.Sort,
	})
}

func validateRequiredWallClock(issues *ValidationIssues, field string, value *string) {
	if value == nil {
		issues.Add(field, requiredStringMessage)

		return
	}
	if err := contract.ValidateWallClockTimestamp(*value); err != nil {
		issues.Add(field, err.Error())
	}
}

func validateHolidaySetRequest(input contract.HolidaySetRequest) error {
	var issues ValidationIssues

	if input.Holidays == nil {
		issues.Add("holidays", "Invalid input: expected array, received undefined")
	} else {
		for index, holiday := range input.Holidays {
			if err := contract.ValidateLocalDateString(holiday.Date); err != nil {
				issues.Add(fmt.Sprintf("holidays.%d.date", index), err.Error())
			}
		}
	}

	return issues.Err()
}

func validateThemeSettings(input contract.ThemeSettings) error {
	if !domain.IsThemePreference(input.Preference) {
		var issues ValidationIssues
		issues.Add("preference", themePreferenceOptions)

		return issues.Err()
	}

	return nil
}

// ValidateClipboardWriteText refuses an empty write: the clipboard call exists to carry the report's
// JSON, and an empty paste is not a value. The renderer showed this as `z.string().min(1)`.
func ValidateClipboardWriteText(input contract.ClipboardWriteTextRequest) error {
	var issues ValidationIssues

	if input.Text == "" {
		issues.Add("text", "String must contain at least 1 character(s)")
	}

	return issues.Err()
}

func isContractDay(day contract.DayOfWeek) bool {
	for _, candidate := range contract.DaysOfWeek {
		if day == candidate {
			return true
		}
	}

	return false
}

func isOvertimeDayType(dayType contract.OvertimeDayType) bool {
	for _, candidate := range contract.OvertimeDayTypes {
		if dayType == candidate {
			return true
		}
	}

	return false
}

func profileInputFromContract(input contract.EngineerProfileInput) domain.ProfileInput {
	days := make([]domain.DayOfWeek, len(input.WorkingDays))
	for i, day := range input.WorkingDays {
		days[i] = domain.DayOfWeek(strings.ToUpper(day))
	}

	return domain.ProfileInput{
		WorkingDays:                           days,
		WorkStartTime:                         input.WorkStartTime,
		WorkEndTime:                           input.WorkEndTime,
		HourlyRate:                            input.HourlyRate,
		StandbyWeekdaySaturdayPercentage:      input.StandbyWeekdaySaturdayPercentage,
		StandbyWeekdaySundayHolidayPercentage: input.StandbyWeekdaySundayHolidayPercentage,
		CalendarFeedURL:                       input.CalendarFeedURL,
	}
}
