package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// MaxDialogButtons is macOS NSAlert's limit. Wails truncates at four and reverses the visual
// order while keeping callback indices in add order; the wrapper enforces the cap itself so the
// app never relies on a fifth button.
const MaxDialogButtons = 4

// DialogKind mirrors the four message-dialog kinds Wails offers.
type DialogKind int

const (
	DialogInfo DialogKind = iota
	DialogQuestion
	DialogWarning
	DialogError
)

// DialogButton is one button in an app dialog. Indices follow add order.
type DialogButton struct {
	Label   string
	Default bool
	Cancel  bool
}

// DialogRequest is the app-level dialog shape. Electron's `message` becomes Title (the alert
// headline) and `detail` becomes Message (the informative text).
type DialogRequest struct {
	Kind    DialogKind
	Title   string
	Message string
	Buttons []DialogButton
}

// Normalized caps the buttons at the macOS four-button limit and copies the slice so a caller
// cannot mutate a presented dialog.
func (r DialogRequest) Normalized() DialogRequest {
	buttons := r.Buttons
	if len(buttons) > MaxDialogButtons {
		buttons = buttons[:MaxDialogButtons]
	}
	r.Buttons = append([]DialogButton(nil), buttons...)

	return r
}

// DialogPresenter shows a dialog and reports the pressed button index. The production presenter
// builds a Wails MessageDialog.
type DialogPresenter interface {
	Present(request DialogRequest, onButton func(index int))
}

// Dialogs is the app-facing dialog wrapper. Show takes a callback and never waits; Ask wraps the
// callback in a buffered channel only where an answer is awaited.
type Dialogs struct {
	presenter DialogPresenter
}

// NewDialogs builds the wrapper over a presenter.
func NewDialogs(presenter DialogPresenter) *Dialogs {
	return &Dialogs{presenter: presenter}
}

// Show presents the normalized request and returns immediately. onButton may run later.
func (d *Dialogs) Show(request DialogRequest, onButton func(index int)) {
	if d == nil || d.presenter == nil {
		return
	}
	d.presenter.Present(request.Normalized(), onButton)
}

// Ask presents the request and waits for the pressed button index.
func (d *Dialogs) Ask(request DialogRequest) int {
	answer := make(chan int, 1)
	d.Show(request, func(index int) {
		select {
		case answer <- index:
		default:
		}
	})

	return <-answer
}

// StartupFailureDialogRequest is the one-button error shown when the store cannot be opened.
func StartupFailureDialogRequest() DialogRequest {
	return DialogRequest{
		Kind:    DialogError,
		Title:   "Duty Tracker could not start",
		Message: "Your database could not be opened or upgraded, so Duty Tracker has to close. Restart the app; if it fails again, restore the database from a backup.",
		Buttons: []DialogButton{{Label: "Quit", Default: true}},
	}
}

// ShowStartupFailure presents the one-button Quit dialog and calls quit from its callback.
func (d *Dialogs) ShowStartupFailure(quit func()) {
	request := StartupFailureDialogRequest()
	d.Show(request, func(int) {
		if quit != nil {
			quit()
		}
	})
}

// WailsDialogPresenter presents the app's dialogs with Wails' native MessageDialog.
type WailsDialogPresenter struct {
	App *application.App
}

// Present builds the native dialog and shows it. Wails runs the click callback with the add-order
// index even though AppKit displays the buttons reversed.
func (p *WailsDialogPresenter) Present(request DialogRequest, onButton func(index int)) {
	if p == nil || p.App == nil || p.App.Dialog == nil {
		return
	}
	dialog := wailsMessageDialog(p.App, request.Kind)
	applyDialogRequest(dialog, request, onButton)
	dialog.Show()
}

func wailsMessageDialog(app *application.App, kind DialogKind) *application.MessageDialog {
	switch kind {
	case DialogQuestion:
		return app.Dialog.Question()
	case DialogWarning:
		return app.Dialog.Warning()
	case DialogError:
		return app.Dialog.Error()
	default:
		return app.Dialog.Info()
	}
}

// applyDialogRequest maps the Electron-style title/message pair and button flags onto a Wails
// MessageDialog. Production calls it from WailsDialogPresenter.
func applyDialogRequest(dialog *application.MessageDialog, request DialogRequest, onButton func(index int)) {
	request = request.Normalized()
	dialog.SetTitle(request.Title).SetMessage(request.Message)
	for index, button := range request.Buttons {
		index := index
		added := dialog.AddButton(button.Label)
		if button.Default {
			added.SetAsDefault()
		}
		if button.Cancel {
			added.SetAsCancel()
		}
		if onButton != nil {
			added.OnClick(func() { onButton(index) })
		}
	}
}
