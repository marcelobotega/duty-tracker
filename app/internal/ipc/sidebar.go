package ipc

import (
	"context"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
)

// SenderTrust decides whether a request came from the main window. WindowTrust implements it from
// the sender window in the request context.
type SenderTrust interface {
	Allows(ctx context.Context) bool
}

// SidebarService receives the renderer's sidebar open/closed reports. Only the main window is
// trusted; a report from any other sender is silently ignored, matching the Electron registrar.
type SidebarService struct {
	trust          SenderTrust
	onSidebarState func(open *bool)
}

// NewSidebarService wires the sidebar report to its trust guard and handler.
func NewSidebarService(trust SenderTrust, onSidebarState func(open *bool)) *SidebarService {
	return &SidebarService{trust: trust, onSidebarState: onSidebarState}
}

// Set answers sidebar:set.
func (s *SidebarService) Set(ctx context.Context, input contract.SidebarSetRequest) error {
	_, err := Execute("sidebar:set", input, nil, func(input contract.SidebarSetRequest) (struct{}, error) {
		if s.trust == nil || !s.trust.Allows(ctx) {
			return struct{}{}, nil
		}
		if s.onSidebarState != nil {
			s.onSidebarState(input.Open)
		}

		return struct{}{}, nil
	})

	return err
}
