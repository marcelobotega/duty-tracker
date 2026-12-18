package contract

// IncidentResponse is one incident as the operations answer it: the period it belongs to and the
// API's seconds on every timestamp.
type IncidentResponse struct {
	ID             int    `json:"id"`
	OnCallPeriodID int    `json:"onCallPeriodId"`
	Name           string `json:"name"`
	StartDateTime  string `json:"startDateTime"`
	EndDateTime    string `json:"endDateTime"`
	CreatedAt      string `json:"createdAt"`
}

// IncidentList is one page of incidents plus the pagination metadata.
type IncidentList struct {
	Content       []IncidentResponse `json:"content"`
	Page          int                `json:"page"`
	Size          int                `json:"size"`
	TotalElements int                `json:"totalElements"`
	TotalPages    int                `json:"totalPages"`
}

// IncidentRequest names one incident for the get and delete operations.
type IncidentRequest struct {
	ID int `json:"id"`
}

// IncidentLogRequest is what incidents:log accepts. The name and timestamps are pointers so the
// boundary can report a missing field before the domain parses the value.
type IncidentLogRequest struct {
	OnCallPeriodID int     `json:"onCallPeriodId"`
	Name           *string `json:"name,omitempty"`
	StartDateTime  *string `json:"startDateTime,omitempty"`
	EndDateTime    *string `json:"endDateTime,omitempty"`
}

// IncidentUpdate is what incidents:update accepts: the id and the editable values. The period is
// not editable, so an incident cannot move between periods.
type IncidentUpdate struct {
	ID            int     `json:"id"`
	Name          *string `json:"name,omitempty"`
	StartDateTime *string `json:"startDateTime,omitempty"`
	EndDateTime   *string `json:"endDateTime,omitempty"`
}

// IncidentListQuery is the incident list's page plus the optional period filter. An absent (or
// null) onCallPeriodId lists every incident in the store.
type IncidentListQuery struct {
	OnCallPeriodID *int    `json:"onCallPeriodId,omitempty"`
	Page           *int    `json:"page,omitempty"`
	Size           *int    `json:"size,omitempty"`
	Sort           *string `json:"sort,omitempty"`
}
