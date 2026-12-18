package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// BuildWailsTrayMenu converts the tray row data into a Wails menu.
func BuildWailsTrayMenu(rows []TrayMenuRow) *application.Menu {
	menu := application.NewMenu()
	for _, row := range rows {
		if row.Separator {
			menu.AddSeparator()
			continue
		}
		item := menu.Add(row.Label)
		item.SetEnabled(row.Enabled)
		if row.Run != nil {
			run := row.Run
			item.OnClick(func(*application.Context) { run() })
		}
	}

	return menu
}

type wailsTrayRuntime struct {
	tray *application.SystemTray
}

func (w *wailsTrayRuntime) SetTemplateIcon(icon []byte)    { w.tray.SetTemplateIcon(icon) }
func (w *wailsTrayRuntime) SetMenu(menu *application.Menu) { w.tray.SetMenu(menu) }
func (w *wailsTrayRuntime) OnClick(handler func())         { w.tray.OnClick(handler) }
func (w *wailsTrayRuntime) OnRightClick(handler func())    { w.tray.OnRightClick(handler) }
func (w *wailsTrayRuntime) OpenMenu()                      { w.tray.OpenMenu() }
func (w *wailsTrayRuntime) Destroy()                       { w.tray.Destroy() }

// WailsTrayFactory returns the factory that creates the native Wails status item.
func WailsTrayFactory(app *application.App) func() (TrayRuntime, error) {
	return func() (TrayRuntime, error) {
		return &wailsTrayRuntime{tray: app.SystemTray.New()}, nil
	}
}
