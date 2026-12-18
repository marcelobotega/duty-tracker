package contract

// StandbyRateType is the wire spelling of which standby percentage a day earns, matching the
// stored value. It is an alias for string so the generated bindings keep plain strings.
type StandbyRateType = string

// The two standby rate types a day entry can carry.
const (
	StandbyRateWeekdaySaturday StandbyRateType = "WEEKDAY_SATURDAY"
	StandbyRateSundayHoliday   StandbyRateType = "SUNDAY_HOLIDAY"
)

// OnCallDayEntry is one date of a period with its claimable standby hours. The hours leave at
// scale 4, which is the scale the fixtures compare.
type OnCallDayEntry struct {
	Date     string          `json:"date"`
	DayLabel string          `json:"dayLabel"`
	Hours    string          `json:"hours"`
	RateType StandbyRateType `json:"rateType"`
	Capped   bool            `json:"capped"`
}

// OnCallDayEntries is onCallPeriods:calculate's answer: every date of the period in date order.
type OnCallDayEntries struct {
	PeriodID int              `json:"periodId"`
	Entries  []OnCallDayEntry `json:"entries"`
}

// StandbyEarningLine is one day's standby hours priced at its percentage. Money leaves at scale
// 2 and the hours stay at the day entry's scale 4.
type StandbyEarningLine struct {
	Date              string `json:"date"`
	DayLabel          string `json:"dayLabel"`
	CompensationLabel string `json:"compensationLabel"`
	Hours             string `json:"hours"`
	Amount            string `json:"amount"`
	Capped            bool   `json:"capped"`
}

// IncidentEarningLine is one incident's overtime priced, with the shared hours summary sentence.
type IncidentEarningLine struct {
	IncidentID   int    `json:"incidentId"`
	IncidentName string `json:"incidentName"`
	HoursSummary string `json:"hoursSummary"`
	Subtotal     string `json:"subtotal"`
}

// Earnings is onCallPeriods:getEarnings's answer: the standby lines, the incident lines and the
// grand total at scale 2.
type Earnings struct {
	PeriodID      int                   `json:"periodId"`
	PeriodStart   string                `json:"periodStart"`
	PeriodEnd     string                `json:"periodEnd"`
	StandbyLines  []StandbyEarningLine  `json:"standbyLines"`
	IncidentLines []IncidentEarningLine `json:"incidentLines"`
	GrandTotal    string                `json:"grandTotal"`
}
