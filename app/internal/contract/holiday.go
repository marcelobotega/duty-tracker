package contract

// Holiday is one calendar day and its label as the holiday operations answer it.
type Holiday struct {
	Date string `json:"date"`
	Name string `json:"name"`
}

// HolidayPeriodRequest names the period whose holidays are read.
type HolidayPeriodRequest struct {
	ID int `json:"id"`
}

// HolidaySetRequest is the whole holiday set a screen submits for one period.
type HolidaySetRequest struct {
	ID       int       `json:"id"`
	Holidays []Holiday `json:"holidays"`
}
