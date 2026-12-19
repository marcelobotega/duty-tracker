package contract

// OnCallPeriodResponse is the on-call period as the operations answer it: holidays in date order,
// API timestamps with seconds, and never the period's incidents.
type OnCallPeriodResponse struct {
	ID            int       `json:"id"`
	StartDateTime string    `json:"startDateTime"`
	EndDateTime   string    `json:"endDateTime"`
	Holidays      []Holiday `json:"holidays"`
	CreatedAt     string    `json:"createdAt"`
	Imported      bool      `json:"imported"`
}

// OnCallPeriodList is one page of periods plus the pagination metadata.
type OnCallPeriodList struct {
	Content       []OnCallPeriodResponse `json:"content"`
	Page          int                    `json:"page"`
	Size          int                    `json:"size"`
	TotalElements int                    `json:"totalElements"`
	TotalPages    int                    `json:"totalPages"`
}

// OnCallPeriodRequest names one period for the get and delete operations.
type OnCallPeriodRequest struct {
	ID int `json:"id"`
}

// NewOnCallPeriod is what onCallPeriods:create accepts. The timestamps are pointers so the
// boundary can report a missing field before the domain parses the value.
type NewOnCallPeriod struct {
	StartDateTime *string `json:"startDateTime,omitempty"`
	EndDateTime   *string `json:"endDateTime,omitempty"`
}

// OnCallPeriodUpdate is what onCallPeriods:update accepts: the id and the editable range.
type OnCallPeriodUpdate struct {
	ID            int     `json:"id"`
	StartDateTime *string `json:"startDateTime,omitempty"`
	EndDateTime   *string `json:"endDateTime,omitempty"`
}
