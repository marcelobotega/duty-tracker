package desktop

import (
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

type fakeMenuApplier struct {
	menus [][]MenuItemSpec
}

func (f *fakeMenuApplier) SetApplicationMenu(items []MenuItemSpec) {
	f.menus = append(f.menus, items)
}

func boolPointer(value bool) *bool { return &value }

func flattenMenu(items []MenuItemSpec) []MenuItemSpec {
	var flattened []MenuItemSpec
	for _, item := range items {
		flattened = append(flattened, item)
		flattened = append(flattened, flattenMenu(item.Submenu)...)
	}

	return flattened
}

func findMenuItem(t *testing.T, items []MenuItemSpec, label string) MenuItemSpec {
	t.Helper()
	for _, item := range flattenMenu(items) {
		if item.Label == label {
			return item
		}
	}
	t.Fatalf("no menu item labelled %q", label)

	return MenuItemSpec{}
}

func menuOptions() ApplicationMenuOptions {
	return ApplicationMenuOptions{
		AppName:         AppName,
		IsPackaged:      true,
		Show:            func(contract.AppCommandPayload) {},
		ToggleSidebar:   func() {},
		CheckForUpdates: func() {},
		OpenHelp:        func() {},
	}
}

func TestApplicationMenuHasTheStandardMacShape(t *testing.T) {
	template := ApplicationMenuTemplate(menuOptions())

	var labels []string
	for _, item := range template {
		labels = append(labels, item.Label)
	}

	want := []string{"Duty Tracker", "File", "Edit", "View", "Window", "Help"}
	if !reflect.DeepEqual(labels, want) {
		t.Fatalf("top-level menus = %v, want %v", labels, want)
	}

	roles := map[string]MenuRole{
		"Edit":   MenuRoleEdit,
		"Window": MenuRoleWindow,
	}
	for label, role := range roles {
		if got := template[labelIndex(labels, label)].Role; got != role {
			t.Errorf("%s role = %q, want %q", label, got, role)
		}
	}
}

func labelIndex(labels []string, want string) int {
	for i, label := range labels {
		if label == want {
			return i
		}
	}
	return -1
}

func TestApplicationMenuAboutUsesTheNativeRoleAndUpdatesItem(t *testing.T) {
	options := menuOptions()
	updates := 0
	options.CheckForUpdates = func() { updates++ }
	template := ApplicationMenuTemplate(options)

	appMenu := template[0].Submenu
	if appMenu[0].Role != MenuRoleAbout || appMenu[0].Label != "About Duty Tracker" {
		t.Fatalf("About row = %+v, want the About role labelled About Duty Tracker", appMenu[0])
	}

	findMenuItem(t, template, "Check for Updates…").Run()
	if updates != 1 {
		t.Fatalf("Check for Updates ran %d times, want 1", updates)
	}
}

func TestApplicationMenuSidebarRowFollowsTheReportedState(t *testing.T) {
	cases := []struct {
		name   string
		open   *bool
		label  string
		enable bool
	}{
		{name: "unknown", open: nil, label: "Toggle Sidebar", enable: false},
		{name: "open", open: boolPointer(true), label: "Hide Sidebar", enable: true},
		{name: "hidden", open: boolPointer(false), label: "Show Sidebar", enable: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			toggled := 0
			options := menuOptions()
			options.SidebarOpen = tc.open
			options.ToggleSidebar = func() { toggled++ }
			template := ApplicationMenuTemplate(options)
			row := findMenuItem(t, template, tc.label)

			if row.ID != "toggle-sidebar" || row.Accelerator != "Ctrl+Cmd+S" {
				t.Fatalf("sidebar row = %+v, want id toggle-sidebar on Ctrl+Cmd+S", row)
			}
			if row.Enabled != tc.enable {
				t.Fatalf("%s enabled = %v, want %v", tc.label, row.Enabled, tc.enable)
			}
			row.Run()
			if toggled != 1 {
				t.Fatalf("sidebar toggle ran %d times, want 1", toggled)
			}
		})
	}
}

func TestApplicationMenuCommandsReachTheController(t *testing.T) {
	var shown []contract.AppCommandPayload
	options := menuOptions()
	options.Show = func(command contract.AppCommandPayload) { shown = append(shown, command) }
	template := ApplicationMenuTemplate(options)

	want := []struct {
		label string
		want  contract.AppCommandPayload
	}{
		{label: "New Period…", want: contract.AppCommandPayload{Type: contract.AppCommandNewPeriod}},
		{label: "Quick Open…", want: contract.AppCommandPayload{Type: contract.AppCommandQuickOpen}},
		{label: "Settings…", want: navigateCommand("settings")},
		{label: "Current", want: navigateCommand("current")},
		{label: "Periods", want: navigateCommand("periods")},
		{label: "Settings", want: navigateCommand("settings")},
	}

	for _, tc := range want {
		findMenuItem(t, template, tc.label).Run()
	}

	if len(shown) != len(want) {
		t.Fatalf("shown %d commands, want %d", len(shown), len(want))
	}
	for i, tc := range want {
		if !commandsEqual(shown[i], tc.want) {
			t.Errorf("%s sent %+v, want %+v", tc.label, shown[i], tc.want)
		}
	}
}

func navigateCommand(destination string) contract.AppCommandPayload {
	return contract.AppCommandPayload{Type: contract.AppCommandNavigate, Destination: &destination}
}

func commandsEqual(left, right contract.AppCommandPayload) bool {
	if left.Type != right.Type {
		return false
	}
	if left.Destination == nil || right.Destination == nil {
		return left.Destination == nil && right.Destination == nil
	}

	return *left.Destination == *right.Destination
}

func TestApplicationMenuPinsEveryShortcutInWailsSyntax(t *testing.T) {
	template := ApplicationMenuTemplate(menuOptions())
	var accelerators []string
	for _, item := range flattenMenu(template) {
		if item.Accelerator == "" {
			continue
		}
		if strings.Contains(item.Accelerator, "Control") || strings.Contains(item.Accelerator, "Command") {
			t.Errorf("accelerator %q uses Control/Command instead of Wails' Ctrl/Cmd", item.Accelerator)
		}
		accelerators = append(accelerators, item.Accelerator)
	}
	sort.Strings(accelerators)

	want := []string{
		"CmdOrCtrl+,",
		"CmdOrCtrl+1",
		"CmdOrCtrl+2",
		"CmdOrCtrl+3",
		"CmdOrCtrl+K",
		"CmdOrCtrl+N",
		"CmdOrCtrl+Q",
		"CmdOrCtrl+W",
		"Ctrl+Cmd+S",
	}
	if !reflect.DeepEqual(accelerators, want) {
		t.Fatalf("accelerators = %v, want %v", accelerators, want)
	}
	if strings.Contains(strings.Join(accelerators, " "), "CmdOrCtrl+4") {
		t.Fatal("an unexpected CmdOrCtrl+4 shortcut is pinned")
	}
}

func TestApplicationMenuRolesAndQuitItems(t *testing.T) {
	template := ApplicationMenuTemplate(menuOptions())

	roles := map[MenuRole]int{}
	for _, item := range flattenMenu(template) {
		if item.Role != MenuRoleNone {
			roles[item.Role]++
		}
	}

	for _, role := range []MenuRole{
		MenuRoleAbout, MenuRoleServices, MenuRoleHide, MenuRoleHideOthers,
		MenuRoleUnHide, MenuRoleQuit, MenuRoleClose, MenuRoleEdit, MenuRoleWindow,
		MenuRoleResetZoom, MenuRoleZoomIn, MenuRoleZoomOut, MenuRoleToggleFullscreen,
	} {
		if roles[role] != 1 {
			t.Errorf("role %q appears %d times, want 1", role, roles[role])
		}
	}

	quit := findMenuItem(t, template, "Quit Duty Tracker")
	if quit.Role != MenuRoleQuit || quit.Accelerator != "CmdOrCtrl+Q" {
		t.Fatalf("quit row = %+v, want quit role on CmdOrCtrl+Q", quit)
	}
	closeRow := findMenuItem(t, template, "Close")
	if closeRow.Role != MenuRoleClose || closeRow.Accelerator != "CmdOrCtrl+W" {
		t.Fatalf("close row = %+v, want close role on CmdOrCtrl+W", closeRow)
	}
}

func TestApplicationMenuDebugItemsOnlyInUnpackagedBuilds(t *testing.T) {
	packaged := flattenMenu(ApplicationMenuTemplate(menuOptions()))
	for _, item := range packaged {
		if item.Role == MenuRoleReload || item.Role == MenuRoleToggleDevTools {
			t.Fatalf("packaged menu contains debug role %q", item.Role)
		}
	}

	options := menuOptions()
	options.IsPackaged = false
	unpackaged := flattenMenu(ApplicationMenuTemplate(options))
	seen := map[MenuRole]bool{}
	for _, item := range unpackaged {
		seen[item.Role] = true
	}
	if !seen[MenuRoleReload] || !seen[MenuRoleToggleDevTools] {
		t.Fatal("unpackaged menu is missing Reload or Toggle Developer Tools")
	}
}

func TestApplicationMenuHelpOpensTheRepository(t *testing.T) {
	opened := 0
	options := menuOptions()
	options.OpenHelp = func() { opened++ }
	template := ApplicationMenuTemplate(options)

	findMenuItem(t, template, "Duty Tracker on GitHub").Run()
	if opened != 1 {
		t.Fatalf("Help item opened the repository %d times, want 1", opened)
	}
}

func TestApplicationMenuSwapsTheCheckRowForApplyWhenUpdateReady(t *testing.T) {
	options := menuOptions()
	checks, applies := 0, 0
	options.CheckForUpdates = func() { checks++ }
	options.ApplyUpdate = func() { applies++ }
	options.UpdateReady = true
	template := ApplicationMenuTemplate(options)

	for _, item := range flattenMenu(template) {
		if item.Label == "Check for Updates…" {
			t.Fatal("ready application menu still has the check row")
		}
	}
	findMenuItem(t, template, "Restart & Apply Update…").Run()
	if applies != 1 || checks != 0 {
		t.Fatalf("checks = %d applies = %d, want only apply", checks, applies)
	}
}

func TestApplicationMenuRebuildsWhenUpdateReadyChanges(t *testing.T) {
	applier := &fakeMenuApplier{}
	options := menuOptions()
	menu := NewApplicationMenu(applier, options)

	menu.ReportUpdateReady(true)
	if len(applier.menus) != 2 {
		t.Fatalf("builds after ready report = %d, want 2", len(applier.menus))
	}
	findMenuItem(t, applier.menus[1], "Restart & Apply Update…")

	menu.ReportUpdateReady(true)
	if len(applier.menus) != 2 {
		t.Fatalf("an unchanged ready report rebuilt the menu: builds = %d", len(applier.menus))
	}

	menu.ReportUpdateReady(false)
	if len(applier.menus) != 3 {
		t.Fatalf("builds after ready cleared = %d, want 3", len(applier.menus))
	}
	findMenuItem(t, applier.menus[2], "Check for Updates…")
}

func TestApplicationMenuRebuildsOnlyWhenSidebarStateChanges(t *testing.T) {
	applier := &fakeMenuApplier{}
	options := menuOptions()
	menu := NewApplicationMenu(applier, options)

	if len(applier.menus) != 1 {
		t.Fatalf("initial builds = %d, want 1", len(applier.menus))
	}
	if findMenuItem(t, applier.menus[0], "Toggle Sidebar").Enabled {
		t.Fatal("Toggle Sidebar enabled before a sidebar report")
	}

	menu.ReportSidebarState(boolPointer(true))
	if len(applier.menus) != 2 {
		t.Fatalf("builds after open report = %d, want 2", len(applier.menus))
	}
	if !findMenuItem(t, applier.menus[1], "Hide Sidebar").Enabled {
		t.Fatal("Hide Sidebar not enabled after open report")
	}

	menu.ReportSidebarState(boolPointer(true))
	if len(applier.menus) != 2 {
		t.Fatalf("an unchanged report rebuilt the menu: builds = %d", len(applier.menus))
	}

	menu.ReportSidebarState(nil)
	if len(applier.menus) != 3 {
		t.Fatalf("builds after unknown report = %d, want 3", len(applier.menus))
	}
	if findMenuItem(t, applier.menus[2], "Toggle Sidebar").Enabled {
		t.Fatal("Toggle Sidebar enabled after unknown report")
	}
}
