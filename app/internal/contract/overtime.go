package contract

// OvertimeEntry is one base or allowance line of an incident's overtime. Every decimal is a string
// at its stored scale; the fields the other kind of line owns serialize as null.
type OvertimeEntry struct {
	IncidentID          int     `json:"incidentId"`
	OvertimeHours       *string `json:"overtimeHours"`
	AllowanceHours      *string `json:"allowanceHours"`
	AllowancePercentage *string `json:"allowancePercentage"`
	Date                string  `json:"date"`
	TimeFrom            string  `json:"timeFrom"`
	TimeTo              string  `json:"timeTo"`
	IsAllowanceEntry    bool    `json:"isAllowanceEntry"`
}

// OvertimeEntries is incidents:calculate's answer: one incident's overtime lines in calculation
// order, with the summary sentence they add up to.
type OvertimeEntries struct {
	IncidentID   int             `json:"incidentId"`
	HoursSummary string          `json:"hoursSummary"`
	Entries      []OvertimeEntry `json:"entries"`
}
