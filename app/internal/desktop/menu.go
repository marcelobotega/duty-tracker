package desktop

import (
	"sync"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

// RepositoryURL is the project link in the Help menu.
const RepositoryURL = "https://github.com/marcelorodrigo/duty-tracker"

// MenuRole names the native roles the application menu uses. The shell maps them to Wails'
// application roles; the spec stays plain data so tests can read it without a running app.
type MenuRole string

const (
	MenuRoleNone             MenuRole = ""
	MenuRoleAbout            MenuRole = "about"
	MenuRoleServices         MenuRole = "services"
	MenuRoleHide             MenuRole = "hide"
	MenuRoleHideOthers       MenuRole = "hide-others"
	MenuRoleUnHide           MenuRole = "unhide"
	MenuRoleQuit             MenuRole = "quit"
	MenuRoleClose            MenuRole = "close"
	MenuRoleEdit             MenuRole = "edit-menu"
	MenuRoleWindow           MenuRole = "window-menu"
	MenuRoleResetZoom        MenuRole = "reset-zoom"
	MenuRoleZoomIn           MenuRole = "zoom-in"
	MenuRoleZoomOut          MenuRole = "zoom-out"
	MenuRoleToggleFullscreen MenuRole = "toggle-fullscreen"
	MenuRoleReload           MenuRole = "reload"
	MenuRoleToggleDevTools   MenuRole = "toggle-devtools"
)

// MenuItemSpec is one row of the application menu. Accelerators use Wails' syntax (`Ctrl+Cmd+S`,
// not Electron's `Control+Command+S`).
type MenuItemSpec struct {
	ID          string
	Label       string
	Role        MenuRole
	Accelerator string
	Enabled     bool
	Separator   bool
	Submenu     []MenuItemSpec
	Run         func()
}

// ApplicationMenuOptions describes the one application menu. SidebarOpen is nil until the
// renderer reports whether the sidebar is visible.
type ApplicationMenuOptions struct {
	AppName         string
	IsPackaged      bool
	SidebarOpen     *bool
	UpdateReady     bool
	Show            func(contract.AppCommandPayload)
	ToggleSidebar   func()
	CheckForUpdates func()
	ApplyUpdate     func()
	OpenHelp        func()
}

func enabledItem(label string, run func()) MenuItemSpec {
	return MenuItemSpec{Label: label, Enabled: true, Run: run}
}

func roleItem(label string, role MenuRole) MenuItemSpec {
	return MenuItemSpec{Label: label, Role: role, Enabled: true}
}

func separatorItem() MenuItemSpec { return MenuItemSpec{Separator: true} }

func destinationItem(label, accelerator, destination string, show func(contract.AppCommandPayload)) MenuItemSpec {
	item := enabledItem(label, func() {
		if show == nil {
			return
		}
		destination := destination
		show(contract.AppCommandPayload{
			Type:        contract.AppCommandNavigate,
			Destination: &destination,
		})
	})
	item.Accelerator = accelerator

	return item
}

// ApplicationMenuTemplate is the standard macOS menu shape (#506, #614): app, File, Edit, View,
// Window, Help. Every shortcut is a menu accelerator over the one app:command channel. About is
// the native standard panel, which reads name, icon and version from Info.plist.
func ApplicationMenuTemplate(options ApplicationMenuOptions) []MenuItemSpec {
	appName := options.AppName
	if appName == "" {
		appName = AppName
	}
	show := func(command contract.AppCommandPayload) {
		if options.Show != nil {
			options.Show(command)
		}
	}

	sidebarLabel := "Toggle Sidebar"
	if options.SidebarOpen != nil {
		if *options.SidebarOpen {
			sidebarLabel = "Hide Sidebar"
		} else {
			sidebarLabel = "Show Sidebar"
		}
	}
	sidebarEnabled := options.SidebarOpen != nil
	toggleSidebar := enabledItem(sidebarLabel, func() {
		if options.ToggleSidebar != nil {
			options.ToggleSidebar()
		}
	})
	toggleSidebar.ID = "toggle-sidebar"
	toggleSidebar.Accelerator = "Ctrl+Cmd+S"
	toggleSidebar.Enabled = sidebarEnabled

	newPeriod := enabledItem("New Period…", func() {
		show(contract.AppCommandPayload{Type: contract.AppCommandNewPeriod})
	})
	newPeriod.Accelerator = "CmdOrCtrl+N"

	quickOpen := enabledItem("Quick Open…", func() {
		show(contract.AppCommandPayload{Type: contract.AppCommandQuickOpen})
	})
	quickOpen.Accelerator = "CmdOrCtrl+K"

	settings := destinationItem("Settings…", "CmdOrCtrl+,", "settings", show)

	updatesLabel, updatesRun := updateRow(options.UpdateReady, options.CheckForUpdates, options.ApplyUpdate)
	checkForUpdates := enabledItem(updatesLabel, func() {
		if updatesRun != nil {
			updatesRun()
		}
	})

	openHelp := enabledItem("Duty Tracker on GitHub", func() {
		if options.OpenHelp != nil {
			options.OpenHelp()
		}
	})

	quit := roleItem("Quit "+appName, MenuRoleQuit)
	quit.Accelerator = "CmdOrCtrl+Q"

	closeItem := roleItem("Close", MenuRoleClose)
	closeItem.Accelerator = "CmdOrCtrl+W"

	viewItems := []MenuItemSpec{
		toggleSidebar,
		quickOpen,
		separatorItem(),
		destinationItem("Current", "CmdOrCtrl+1", "current", show),
		destinationItem("Periods", "CmdOrCtrl+2", "periods", show),
		destinationItem("Settings", "CmdOrCtrl+3", "settings", show),
		separatorItem(),
		roleItem("Actual Size", MenuRoleResetZoom),
		roleItem("Zoom In", MenuRoleZoomIn),
		roleItem("Zoom Out", MenuRoleZoomOut),
	}
	if !options.IsPackaged {
		viewItems = append(viewItems,
			separatorItem(),
			roleItem("Reload", MenuRoleReload),
			roleItem("Toggle Developer Tools", MenuRoleToggleDevTools),
		)
	}
	viewItems = append(viewItems,
		separatorItem(),
		roleItem("Toggle Full Screen", MenuRoleToggleFullscreen),
	)

	return []MenuItemSpec{
		{
			Label:   appName,
			Enabled: true,
			Submenu: []MenuItemSpec{
				roleItem("About "+appName, MenuRoleAbout),
				settings,
				checkForUpdates,
				separatorItem(),
				roleItem("Services", MenuRoleServices),
				separatorItem(),
				roleItem("Hide "+appName, MenuRoleHide),
				roleItem("Hide Others", MenuRoleHideOthers),
				roleItem("Show All", MenuRoleUnHide),
				separatorItem(),
				quit,
			},
		},
		{
			Label:   "File",
			Enabled: true,
			Submenu: []MenuItemSpec{
				newPeriod,
				separatorItem(),
				closeItem,
			},
		},
		roleItem("Edit", MenuRoleEdit),
		{
			Label:   "View",
			Enabled: true,
			Submenu: viewItems,
		},
		roleItem("Window", MenuRoleWindow),
		{
			Label:   "Help",
			Enabled: true,
			Submenu: []MenuItemSpec{openHelp},
		},
	}
}

// MenuApplier installs a built menu. The production implementation converts the spec to a Wails
// menu; tests record the specs.
type MenuApplier interface {
	SetApplicationMenu(items []MenuItemSpec)
}

// ApplicationMenu owns the installed menu and rebuilds it when the renderer reports a new
// sidebar state (#675). A command that arrives before the window exists goes through Show.
type ApplicationMenu struct {
	mu          sync.Mutex
	applier     MenuApplier
	options     ApplicationMenuOptions
	sidebarOpen *bool
	updateReady bool
}

// NewApplicationMenu builds and installs the initial menu.
func NewApplicationMenu(applier MenuApplier, options ApplicationMenuOptions) *ApplicationMenu {
	if options.AppName == "" {
		options.AppName = AppName
	}
	menu := &ApplicationMenu{applier: applier, options: options}
	if options.SidebarOpen != nil {
		open := *options.SidebarOpen
		menu.sidebarOpen = &open
	}
	menu.updateReady = options.UpdateReady
	menu.rebuildLocked()

	return menu
}

// ReportSidebarState rebuilds the menu only when the reported state changed. A nil report is the
// renderer saying it has no decision yet (first run or full screen).
func (m *ApplicationMenu) ReportSidebarState(open *bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if sameSidebarState(m.sidebarOpen, open) {
		return
	}
	if open == nil {
		m.sidebarOpen = nil
	} else {
		value := *open
		m.sidebarOpen = &value
	}
	m.rebuildLocked()
}

// ReportUpdateReady rebuilds the menu only when the staged-update state changed, swapping the
// check row for the apply row.
func (m *ApplicationMenu) ReportUpdateReady(ready bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.updateReady == ready {
		return
	}
	m.updateReady = ready
	m.rebuildLocked()
}

func (m *ApplicationMenu) rebuildLocked() {
	if m.applier == nil {
		return
	}
	options := m.options
	options.SidebarOpen = m.sidebarOpen
	options.UpdateReady = m.updateReady
	m.applier.SetApplicationMenu(ApplicationMenuTemplate(options))
}

func sameSidebarState(left, right *bool) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}

	return *left == *right
}
