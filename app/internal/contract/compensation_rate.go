package contract

// RateCategory is the wire spelling of a compensation-rate category, matching the stored column.
type RateCategory = string

// OvertimeDayType is the wire spelling of the day types an allowance slot covers.
type OvertimeDayType = string

// The rate categories stored in the compensation_rate table.
const (
	RateCategoryOnCallWeekdaySaturday RateCategory = "ONCALL_WEEKDAY_SATURDAY"
	RateCategoryOnCallSundayHoliday   RateCategory = "ONCALL_SUNDAY_HOLIDAY"
	RateCategoryOvertimeBase          RateCategory = "OVERTIME_BASE"
	RateCategoryOvertimeAllowance     RateCategory = "OVERTIME_ALLOWANCE"
)

// RateCategories is every category the contract permits.
var RateCategories = [...]RateCategory{
	RateCategoryOnCallWeekdaySaturday,
	RateCategoryOnCallSundayHoliday,
	RateCategoryOvertimeBase,
	RateCategoryOvertimeAllowance,
}

// The day types an allowance slot covers. The three base rates have no day type.
const (
	OvertimeDayTypeWeekday       OvertimeDayType = "WEEKDAY"
	OvertimeDayTypeSaturday      OvertimeDayType = "SATURDAY"
	OvertimeDayTypeSundayHoliday OvertimeDayType = "SUNDAY_HOLIDAY"
)

// OvertimeDayTypes is every day type the contract permits.
var OvertimeDayTypes = [...]OvertimeDayType{
	OvertimeDayTypeWeekday,
	OvertimeDayTypeSaturday,
	OvertimeDayTypeSundayHoliday,
}

// CompensationRateResponse is the compensation-rate table row as the operations answer it: slots
// are the boundary's 'HH:mm' and the percentage stays the exact decimal the column keeps.
type CompensationRateResponse struct {
	ID              int              `json:"id"`
	RateCategory    RateCategory     `json:"rateCategory"`
	OvertimeDayType *OvertimeDayType `json:"overtimeDayType"`
	Label           string           `json:"label"`
	TimeFrom        *string          `json:"timeFrom"`
	TimeTo          *string          `json:"timeTo"`
	Percentage      string           `json:"percentage"`
}

// CompensationRateList is one page of rates plus the pagination metadata.
type CompensationRateList struct {
	Content       []CompensationRateResponse `json:"content"`
	Page          int                        `json:"page"`
	Size          int                        `json:"size"`
	TotalElements int                        `json:"totalElements"`
	TotalPages    int                        `json:"totalPages"`
}

// CompensationRateInput is what compensationRates:create accepts. Nullable fields are pointers so
// the domain validator can report field-specific refusals.
type CompensationRateInput struct {
	OvertimeDayType *OvertimeDayType `json:"overtimeDayType,omitempty"`
	Label           *string          `json:"label,omitempty"`
	TimeFrom        *string          `json:"timeFrom,omitempty"`
	TimeTo          *string          `json:"timeTo,omitempty"`
	Percentage      *string          `json:"percentage,omitempty"`
}

// CompensationRateEdit is what compensationRates:update accepts: the id from the path and the two
// editable values.
type CompensationRateEdit struct {
	ID         int     `json:"id"`
	Label      *string `json:"label,omitempty"`
	Percentage *string `json:"percentage,omitempty"`
}

// CompensationRateDeleteRequest names the rate compensationRates:delete removes.
type CompensationRateDeleteRequest struct {
	ID int `json:"id"`
}
