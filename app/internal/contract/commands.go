package contract

// AppCommandChannel is the one event the main process sends to the window when the user acts in
// the tray or the application menu (#506). Operations are request/answer; this is a notification.
const AppCommandChannel = "app:command"

// The command discriminators carried by AppCommandPayload.Type.
const (
	AppCommandNavigate        = "navigate"
	AppCommandNewPeriod       = "new-period"
	AppCommandQuickOpen       = "quick-open"
	AppCommandWindowState     = "window-state"
	AppCommandToggleSidebar   = "toggle-sidebar"
	AppCommandLogIncident     = "log-incident"
	AppCommandOpenReport      = "open-report"
	AppCommandUpdateReady     = "update-ready"
	AppCommandUpdateDismissed = "update-dismissed"
)

// AppCommandPayload is the typed payload of the app:command event. Go has no discriminated union,
// so the struct carries the type discriminator and the optional fields each variant may use. The
// generator turns it into a TS interface, and the renderer switches on Type.
type AppCommandPayload struct {
	Type        string  `json:"type"`
	Destination *string `json:"destination,omitempty"`
	Fullscreen  *bool   `json:"fullscreen,omitempty"`
	PeriodID    *int    `json:"periodId,omitempty"`
	Version     *string `json:"version,omitempty"`
}
