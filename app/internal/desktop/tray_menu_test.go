package desktop

import (
	"testing"
)

const testPeriodID = 7

var testPeriod = TrayPeriod{
	ID:            testPeriodID,
	StartDateTime: "2026-01-05T14:00",
	EndDateTime:   "2026-01-12T14:00",
	CreatedAt:     "2026-01-01T10:00",
}

func activeOnCall() CurrentOnCall {
	period := testPeriod
	return CurrentOnCall{Status: OnCallActive, Period: &period}
}

func scheduledOnCall() CurrentOnCall {
	period := testPeriod
	return CurrentOnCall{Status: OnCallScheduled, Period: &period}
}

func noneOnCall() CurrentOnCall {
	return CurrentOnCall{Status: OnCallNone}
}

func trayActions() (TrayMenuActions, map[string]int) {
	calls := map[string]int{}
	return TrayMenuActions{
		OpenApp:         func() { calls["openApp"]++ },
		LogIncident:     func(periodID int) { calls["logIncident"] = periodID },
		Report:          func(periodID int) { calls["report"] = periodID },
		CheckForUpdates: func() { calls["checkForUpdates"]++ },
		ApplyUpdate:     func() { calls["applyUpdate"]++ },
		Quit:            func() { calls["quit"]++ },
	}, calls
}

func findTrayRow(t *testing.T, rows []TrayMenuRow, label string) TrayMenuRow {
	t.Helper()
	for _, row := range rows {
		if row.Label == label {
			return row
		}
	}
	t.Fatalf("tray menu has no %q row", label)

	return TrayMenuRow{}
}

func TestTrayStatusLabels(t *testing.T) {
	cases := []struct {
		name    string
		current CurrentOnCall
		want    string
	}{
		{name: "active", current: activeOnCall(), want: "On call until 12 Jan 14:00"},
		{name: "scheduled", current: scheduledOnCall(), want: "On call from 05 Jan 14:00"},
		{name: "none", current: noneOnCall(), want: "No on-call period"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := TrayStatusLabel(tc.current); got != tc.want {
				t.Fatalf("TrayStatusLabel = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestFormatMomentDoesNotConsultAZone(t *testing.T) {
	if got := FormatMoment("2026-01-05T14:00"); got != "05 Jan 14:00" {
		t.Fatalf("FormatMoment = %q, want 05 Jan 14:00", got)
	}
}

func TestTrayMenuRowsStayInOrder(t *testing.T) {
	actions, _ := trayActions()
	rows := TrayMenuTemplate(activeOnCall(), actions, false)

	var labels []string
	for _, row := range rows {
		if !row.Separator {
			labels = append(labels, row.Label)
		}
	}

	want := []string{
		"On call until 12 Jan 14:00",
		"Open Duty Tracker",
		"Log incident",
		"Open report",
		"Check for Updates…",
		"Quit Duty Tracker",
	}
	if len(labels) != len(want) {
		t.Fatalf("tray labels = %v, want %v", labels, want)
	}
	for i := range want {
		if labels[i] != want[i] {
			t.Fatalf("tray labels = %v, want %v", labels, want)
		}
	}
}

func TestTrayStatusRowIsDisabledAndHasNoAction(t *testing.T) {
	actions, _ := trayActions()
	rows := TrayMenuTemplate(activeOnCall(), actions, false)
	status := rows[0]

	if status.Label != "On call until 12 Jan 14:00" || status.Enabled || status.Run != nil {
		t.Fatalf("status row = %+v, want disabled label with no action", status)
	}
}

func TestTrayPeriodActionsWorkForActiveAndScheduledPeriods(t *testing.T) {
	for _, tc := range []struct {
		name    string
		current CurrentOnCall
	}{
		{name: "active", current: activeOnCall()},
		{name: "scheduled", current: scheduledOnCall()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			actions, calls := trayActions()
			rows := TrayMenuTemplate(tc.current, actions, false)
			logRow := findTrayRow(t, rows, "Log incident")
			reportRow := findTrayRow(t, rows, "Open report")
			if !logRow.Enabled || !reportRow.Enabled {
				t.Fatalf("period actions disabled for %s: log=%v report=%v", tc.name, logRow.Enabled, reportRow.Enabled)
			}
			logRow.Run()
			reportRow.Run()
			if calls["logIncident"] != testPeriodID || calls["report"] != testPeriodID {
				t.Fatalf("calls = %v, want period id %d", calls, testPeriodID)
			}
		})
	}
}

func TestTrayPeriodActionsAreDisabledWithoutAPeriod(t *testing.T) {
	actions, calls := trayActions()
	rows := TrayMenuTemplate(noneOnCall(), actions, false)
	logRow := findTrayRow(t, rows, "Log incident")
	reportRow := findTrayRow(t, rows, "Open report")
	if logRow.Enabled || reportRow.Enabled {
		t.Fatalf("period actions enabled with no period: log=%v report=%v", logRow.Enabled, reportRow.Enabled)
	}
	if logRow.Run != nil {
		logRow.Run()
	}
	if reportRow.Run != nil {
		reportRow.Run()
	}
	if calls["logIncident"] != 0 || calls["report"] != 0 {
		t.Fatalf("period actions ran without a period: %v", calls)
	}
}

func TestTrayOpenCheckAndQuitRows(t *testing.T) {
	actions, calls := trayActions()
	rows := TrayMenuTemplate(activeOnCall(), actions, false)

	findTrayRow(t, rows, "Open Duty Tracker").Run()
	findTrayRow(t, rows, "Check for Updates…").Run()
	findTrayRow(t, rows, "Quit Duty Tracker").Run()

	if calls["openApp"] != 1 || calls["checkForUpdates"] != 1 || calls["quit"] != 1 {
		t.Fatalf("calls = %v, want open, check and quit once", calls)
	}
}

func TestTrayReadyUpdateSwapsTheCheckRowToApply(t *testing.T) {
	actions, calls := trayActions()
	rows := TrayMenuTemplate(activeOnCall(), actions, true)

	for _, row := range rows {
		if row.Label == "Check for Updates…" {
			t.Fatal("ready tray still has the check row")
		}
	}
	apply := findTrayRow(t, rows, "Restart & Apply Update…")
	apply.Run()

	if calls["applyUpdate"] != 1 || calls["checkForUpdates"] != 0 {
		t.Fatalf("calls = %v, want only applyUpdate", calls)
	}
}
