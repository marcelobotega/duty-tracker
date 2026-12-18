package contract

// EngineerProfileResponse is the profile as profile:get/create/update answer it. The days leave in
// calendar order and decimals at the scale the columns keep; created_at is the store's history.
type EngineerProfileResponse struct {
	ID                                    int         `json:"id"`
	WorkingDays                           []DayOfWeek `json:"workingDays"`
	WorkStartTime                         string      `json:"workStartTime"`
	WorkEndTime                           string      `json:"workEndTime"`
	HourlyRate                            string      `json:"hourlyRate"`
	StandbyWeekdaySaturdayPercentage      string      `json:"standbyWeekdaySaturdayPercentage"`
	StandbyWeekdaySundayHolidayPercentage string      `json:"standbyWeekdaySundayHolidayPercentage"`
	CalendarFeedURL                       *string     `json:"calendarFeedUrl"`
}

// EngineerProfileInput is what profile:create and profile:update accept. Every field is optional
// and nullable because the app request records were: a missing value and an explicit null reach the
// same domain rule.
type EngineerProfileInput struct {
	WorkingDays                           []DayOfWeek `json:"workingDays,omitempty"`
	WorkStartTime                         *string     `json:"workStartTime,omitempty"`
	WorkEndTime                           *string     `json:"workEndTime,omitempty"`
	HourlyRate                            *string     `json:"hourlyRate,omitempty"`
	StandbyWeekdaySaturdayPercentage      *string     `json:"standbyWeekdaySaturdayPercentage,omitempty"`
	StandbyWeekdaySundayHolidayPercentage *string     `json:"standbyWeekdaySundayHolidayPercentage,omitempty"`
	CalendarFeedURL                       *string     `json:"calendarFeedUrl,omitempty"`
}
