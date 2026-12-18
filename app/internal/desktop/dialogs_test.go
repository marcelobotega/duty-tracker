package desktop

import (
	"sync"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type fakeDialogPresenter struct {
	mu        sync.Mutex
	requests  []DialogRequest
	callbacks []func(int)
	ready     chan struct{}
}

func (f *fakeDialogPresenter) Present(request DialogRequest, onButton func(int)) {
	f.mu.Lock()
	f.requests = append(f.requests, request)
	f.callbacks = append(f.callbacks, onButton)
	ready := f.ready
	f.mu.Unlock()
	if ready != nil {
		close(ready)
	}
}

func (f *fakeDialogPresenter) lastCallback() func(int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.callbacks[len(f.callbacks)-1]
}

func TestDialogCapsAtFourButtons(t *testing.T) {
	request := DialogRequest{
		Kind:    DialogInfo,
		Title:   "Choose",
		Message: "Pick one",
		Buttons: []DialogButton{
			{Label: "One"},
			{Label: "Two", Default: true},
			{Label: "Three", Cancel: true},
			{Label: "Four"},
			{Label: "Five"},
		},
	}

	presenter := &fakeDialogPresenter{}
	dialogs := NewDialogs(presenter)
	dialogs.Show(request, func(int) {})

	if len(presenter.requests) != 1 {
		t.Fatalf("presented %d dialogs, want 1", len(presenter.requests))
	}
	got := presenter.requests[0]
	if len(got.Buttons) != MaxDialogButtons {
		t.Fatalf("presented %d buttons, want %d", len(got.Buttons), MaxDialogButtons)
	}
	for i, want := range []string{"One", "Two", "Three", "Four"} {
		if got.Buttons[i].Label != want {
			t.Errorf("button %d = %q, want %q", i, got.Buttons[i].Label, want)
		}
	}
}

func TestDialogMapsElectronMessageToTitleAndDetailToMessage(t *testing.T) {
	dialog := &application.MessageDialog{}
	request := DialogRequest{
		Kind:    DialogQuestion,
		Title:   "Duty Tracker could not start",
		Message: "Your database could not be opened or upgraded.",
		Buttons: []DialogButton{
			{Label: "Quit", Default: true},
			{Label: "Later", Cancel: true},
		},
	}

	var selected []int
	applyDialogRequest(dialog, request, func(index int) { selected = append(selected, index) })

	if dialog.Title != request.Title {
		t.Fatalf("dialog.Title = %q, want %q", dialog.Title, request.Title)
	}
	if dialog.Message != request.Message {
		t.Fatalf("dialog.Message = %q, want %q", dialog.Message, request.Message)
	}
	if len(dialog.Buttons) != 2 {
		t.Fatalf("dialog has %d buttons, want 2", len(dialog.Buttons))
	}
	if dialog.Buttons[0].Label != "Quit" || !dialog.Buttons[0].IsDefault || dialog.Buttons[0].IsCancel {
		t.Fatalf("button 0 = %+v, want default Quit", dialog.Buttons[0])
	}
	if dialog.Buttons[1].Label != "Later" || dialog.Buttons[1].IsDefault || !dialog.Buttons[1].IsCancel {
		t.Fatalf("button 1 = %+v, want cancel Later", dialog.Buttons[1])
	}

	for _, button := range dialog.Buttons {
		button.Callback()
	}
	if len(selected) != 2 || selected[0] != 0 || selected[1] != 1 {
		t.Fatalf("callbacks delivered %v, want [0 1] in add order", selected)
	}
}

func TestApplyDialogRequestTruncatesBeforeAddingButtons(t *testing.T) {
	dialog := &application.MessageDialog{}
	request := DialogRequest{
		Kind:  DialogError,
		Title: "Five",
		Buttons: []DialogButton{
			{Label: "One"},
			{Label: "Two"},
			{Label: "Three"},
			{Label: "Four"},
			{Label: "Five"},
		},
	}
	applyDialogRequest(dialog, request, func(int) {})

	if len(dialog.Buttons) != MaxDialogButtons {
		t.Fatalf("added %d buttons, want %d", len(dialog.Buttons), MaxDialogButtons)
	}
	if dialog.Buttons[3].Label != "Four" {
		t.Fatalf("fourth button = %q, want Four", dialog.Buttons[3].Label)
	}
}

func TestShowReturnsWithoutWaitingForAnAnswer(t *testing.T) {
	presenter := &fakeDialogPresenter{}
	dialogs := NewDialogs(presenter)
	returned := make(chan struct{})

	go func() {
		dialogs.Show(DialogRequest{Kind: DialogInfo, Buttons: []DialogButton{{Label: "OK"}}}, func(int) {})
		close(returned)
	}()

	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("Show blocked on a callback dialog")
	}
}

func TestAskWrapsTheCallbackInAChannelOnlyWhenAnAnswerIsAwaited(t *testing.T) {
	presenter := &fakeDialogPresenter{ready: make(chan struct{})}
	dialogs := NewDialogs(presenter)
	go func() {
		<-presenter.ready
		presenter.lastCallback()(2)
	}()

	if got := dialogs.Ask(DialogRequest{
		Kind:    DialogQuestion,
		Buttons: []DialogButton{{Label: "One"}, {Label: "Two"}, {Label: "Three"}},
	}); got != 2 {
		t.Fatalf("Ask returned %d, want 2", got)
	}
}

func TestStartupFailureDialogIsOneQuitButton(t *testing.T) {
	request := StartupFailureDialogRequest()
	if request.Kind != DialogError {
		t.Fatalf("startup failure kind = %v, want error", request.Kind)
	}
	if request.Title != "Duty Tracker could not start" {
		t.Fatalf("startup failure title = %q", request.Title)
	}
	if request.Message != "Your database could not be opened or upgraded, so Duty Tracker has to close. Restart the app; if it fails again, restore the database from a backup." {
		t.Fatalf("startup failure message = %q", request.Message)
	}
	if len(request.Buttons) != 1 {
		t.Fatalf("startup failure has %d buttons, want 1", len(request.Buttons))
	}
	button := request.Buttons[0]
	if button.Label != "Quit" || !button.Default {
		t.Fatalf("startup failure button = %+v, want default Quit", button)
	}
}

func TestStartupFailureDialogQuitsFromTheButtonCallback(t *testing.T) {
	presenter := &fakeDialogPresenter{}
	dialogs := NewDialogs(presenter)
	quits := 0
	dialogs.ShowStartupFailure(func() { quits++ })

	if len(presenter.requests) != 1 {
		t.Fatalf("presented %d dialogs, want 1", len(presenter.requests))
	}
	presenter.callbacks[0](0)
	if quits != 1 {
		t.Fatalf("Quit callback ran %d times, want 1", quits)
	}
}
