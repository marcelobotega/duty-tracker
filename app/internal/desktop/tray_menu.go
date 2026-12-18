package desktop

// OnCallStatus is what the tray's status row says the on-call arrangement is right now.
type OnCallStatus string

const (
	OnCallActive    OnCallStatus = "active"
	OnCallScheduled OnCallStatus = "scheduled"
	OnCallNone      OnCallStatus = "none"
)

// TrayPeriod is the period shape the tray menu needs: the two stored wall-clock timestamps and the
// id its actions carry.
type TrayPeriod struct {
	ID            int
	StartDateTime string
	EndDateTime   string
	CreatedAt     string
}

// CurrentOnCall is the current or next period, or none.
type CurrentOnCall struct {
	Status OnCallStatus
	Period *TrayPeriod
}

// TrayMenuActions are the calls the tray rows reach.
type TrayMenuActions struct {
	OpenApp         func()
	LogIncident     func(periodID int)
	Report          func(periodID int)
	CheckForUpdates func()
	ApplyUpdate     func()
	Quit            func()
}

// TrayMenuRow is one row of the status menu as data, so a suite can read the wording and the
// enablement rules without a status bar.
type TrayMenuRow struct {
	Label     string
	Enabled   bool
	Separator bool
	Run       func()
}

var monthNames = [...]string{
	"Jan", "Feb", "Mar", "Apr", "May", "Jun",
	"Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
}

// FormatMoment renders `'02 Jun 14:00'` from the store's `'YYYY-MM-DDTHH:MM'` without a Date, so
// no time zone can shift the stored wall clock.
func FormatMoment(timestamp string) string {
	if len(timestamp) < 16 {
		return timestamp
	}
	month := int(timestamp[5]-'0')*10 + int(timestamp[6]-'0')
	day := timestamp[8:10]
	timeOfDay := timestamp[11:16]
	if month < 1 || month > len(monthNames) {
		return timestamp
	}

	return day + " " + monthNames[month-1] + " " + timeOfDay
}

// TrayStatusLabel is the one line the tray shows: the end of an active duty or the start of a
// scheduled one.
func TrayStatusLabel(current CurrentOnCall) string {
	if current.Period == nil {
		return "No on-call period"
	}
	if current.Status == OnCallActive {
		return "On call until " + FormatMoment(current.Period.EndDateTime)
	}

	return "On call from " + FormatMoment(current.Period.StartDateTime)
}

// TrayMenuTemplate is the context menu's rows. Both period actions only need a period; a scheduled
// period can hold an incident too (#501). There is deliberately no tooltip row: Wails' macOS
// SetTooltip is a no-op and the first menu row carries the same status. When an update is staged
// and ready, the check row becomes the apply row (native menu items cannot render a dot).
func TrayMenuTemplate(current CurrentOnCall, actions TrayMenuActions, updateReady bool) []TrayMenuRow {
	periodID := 0
	hasPeriod := current.Period != nil
	if hasPeriod {
		periodID = current.Period.ID
	}
	call := func(action func()) func() {
		if action == nil {
			return nil
		}

		return action
	}

	var logIncident func()
	var report func()
	if hasPeriod {
		logIncident = call(func() {
			if actions.LogIncident != nil {
				actions.LogIncident(periodID)
			}
		})
		report = call(func() {
			if actions.Report != nil {
				actions.Report(periodID)
			}
		})
	}

	updatesLabel, updatesRun := updateRow(updateReady, actions.CheckForUpdates, actions.ApplyUpdate)
	updatesRun = call(updatesRun)

	return []TrayMenuRow{
		{Label: TrayStatusLabel(current), Enabled: false},
		{Separator: true},
		{Label: "Open Duty Tracker", Enabled: true, Run: call(actions.OpenApp)},
		{Label: "Log incident", Enabled: hasPeriod, Run: logIncident},
		{Label: "Open report", Enabled: hasPeriod, Run: report},
		{Label: updatesLabel, Enabled: updatesRun != nil, Run: updatesRun},
		{Separator: true},
		{Label: "Quit Duty Tracker", Enabled: true, Run: call(actions.Quit)},
	}
}
