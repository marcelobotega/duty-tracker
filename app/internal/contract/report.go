package contract

// GroupedOvertimeEntry is one grouped MyHR report line: segments sharing a date, an option and an
// allowance percentage, with the summed hours and every contributing incident once.
type GroupedOvertimeEntry struct {
	Date                string  `json:"date"`
	IsAllowanceEntry    bool    `json:"isAllowanceEntry"`
	AllowancePercentage *string `json:"allowancePercentage"`
	Hours               string  `json:"hours"`
	IncidentIDs         []int   `json:"incidentIds"`
}

// OnCallPeriodReport is onCallPeriods:getReport's answer: the standby day entries, the period's
// holidays, its incident ids and the grouped overtime lines.
type OnCallPeriodReport struct {
	PeriodID      int                    `json:"periodId"`
	PeriodStart   string                 `json:"periodStart"`
	PeriodEnd     string                 `json:"periodEnd"`
	IncidentCount int                    `json:"incidentCount"`
	IncidentIDs   []int                  `json:"incidentIds"`
	Holidays      []Holiday              `json:"holidays"`
	StandbyLines  []OnCallDayEntry       `json:"standbyLines"`
	OvertimeLines []GroupedOvertimeEntry `json:"overtimeLines"`
}
