package contract

// DayOfWeek is the wire spelling of a day of the week, matching the stored column. It is an alias
// for string so the generated bindings keep plain strings rather than a nominal enum.
type DayOfWeek = string

// The day names as stored in the working-days column.
const (
	DayMonday    = "MONDAY"
	DayTuesday   = "TUESDAY"
	DayWednesday = "WEDNESDAY"
	DayThursday  = "THURSDAY"
	DayFriday    = "FRIDAY"
	DaySaturday  = "SATURDAY"
	DaySunday    = "SUNDAY"
)

// DaysOfWeek is the contract's calendar order, Monday first.
var DaysOfWeek = [...]DayOfWeek{
	DayMonday,
	DayTuesday,
	DayWednesday,
	DayThursday,
	DayFriday,
	DaySaturday,
	DaySunday,
}

// ClockNowResponse is the answer to clock:now: the business wall clock to the minute.
type ClockNowResponse struct {
	Now string `json:"now"`
}
