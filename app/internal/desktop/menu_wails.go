package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// WailsMenuApplier installs the spec as the Wails application menu. It is the only place the
// menu spec touches pkg/application.
type WailsMenuApplier struct {
	App *application.App
}

// SetApplicationMenu converts the spec to a Wails menu and installs it. Menu.Update() replaces the
// native menu in place, so a rebuild keeps the same application menu object.
func (a *WailsMenuApplier) SetApplicationMenu(items []MenuItemSpec) {
	menu := application.NewMenu()
	populateApplicationMenu(menu, items)
	if a.App != nil && a.App.Menu != nil {
		a.App.Menu.SetApplicationMenu(menu)
	}
}

func populateApplicationMenu(menu *application.Menu, items []MenuItemSpec) {
	for _, item := range items {
		switch {
		case item.Separator:
			menu.AddSeparator()
		case item.Role != MenuRoleNone && len(item.Submenu) == 0:
			menu.AddRole(wailsRole(item.Role))
		case len(item.Submenu) > 0:
			submenu := menu.AddSubmenu(item.Label)
			populateApplicationMenu(submenu, item.Submenu)
		default:
			menuItem := menu.Add(item.Label)
			menuItem.SetEnabled(item.Enabled)
			if item.Accelerator != "" {
				menuItem.SetAccelerator(item.Accelerator)
			}
			if item.Run != nil {
				run := item.Run
				menuItem.OnClick(func(*application.Context) { run() })
			}
		}
	}
}

func wailsRole(role MenuRole) application.Role {
	switch role {
	case MenuRoleAbout:
		return application.About
	case MenuRoleServices:
		return application.ServicesMenu
	case MenuRoleHide:
		return application.Hide
	case MenuRoleHideOthers:
		return application.HideOthers
	case MenuRoleUnHide:
		return application.UnHide
	case MenuRoleQuit:
		return application.Quit
	case MenuRoleClose:
		return application.CloseWindow
	case MenuRoleEdit:
		return application.EditMenu
	case MenuRoleWindow:
		return application.WindowMenu
	case MenuRoleResetZoom:
		return application.ResetZoom
	case MenuRoleZoomIn:
		return application.ZoomIn
	case MenuRoleZoomOut:
		return application.ZoomOut
	case MenuRoleToggleFullscreen:
		return application.ToggleFullscreen
	case MenuRoleReload:
		return application.Reload
	case MenuRoleToggleDevTools:
		return application.OpenDevTools
	default:
		return application.NoRole
	}
}
