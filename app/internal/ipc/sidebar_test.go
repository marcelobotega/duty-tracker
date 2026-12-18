package ipc

import (
	"context"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

func TestSidebarSetSenderTrust(t *testing.T) {
	mainWindow := WindowIdentity{ID: 1, Name: "main"}
	trust := NewWindowTrust(mainWindow, resolverFor(mainWindow, true))

	calls := 0
	var lastOpen *bool
	service := NewSidebarService(trust, func(open *bool) {
		calls++
		lastOpen = open
	})

	mainCtx := context.WithValue(context.Background(), senderKey, mainWindow)
	open := true
	if err := service.Set(mainCtx, contract.SidebarSetRequest{Open: &open}); err != nil {
		t.Fatalf("trusted Set: %v", err)
	}
	if calls != 1 || lastOpen == nil || !*lastOpen {
		t.Errorf("callback calls=%d lastOpen=%v", calls, lastOpen)
	}

	strangerCtx := context.WithValue(
		context.Background(),
		senderKey,
		WindowIdentity{ID: 2, Name: "second"},
	)
	falsy := false
	if err := service.Set(strangerCtx, contract.SidebarSetRequest{Open: &falsy}); err != nil {
		t.Fatalf("untrusted Set returned error: %v", err)
	}
	if calls != 1 {
		t.Errorf("callback called for untrusted sender: calls=%d", calls)
	}

	if err := service.Set(context.Background(), contract.SidebarSetRequest{Open: &falsy}); err != nil {
		t.Fatalf("missing sender Set returned error: %v", err)
	}
	if calls != 1 {
		t.Errorf("callback called without sender: calls=%d", calls)
	}

	if err := service.Set(mainCtx, contract.SidebarSetRequest{Open: nil}); err != nil {
		t.Fatalf("null open Set: %v", err)
	}
	if calls != 2 || lastOpen != nil {
		t.Errorf("null open callback calls=%d lastOpen=%v", calls, lastOpen)
	}
}
