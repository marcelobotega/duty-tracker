package desktop

import (
	"errors"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
)

// OpenExternalURL applies the https/http/mailto allowlist and hands the vetted URL to the opener
// (the Wails browser manager in production). Every external browser open — external:open and the
// Help menu alike — goes through this helper, never app.Browser.OpenURL directly.
func OpenExternalURL(rawURL string, open func(string) error) error {
	external, ok := ExternalURLFor(rawURL)
	if !ok {
		return invalidExternalURLError()
	}
	if open == nil {
		return errors.New("desktop: external browser opener is not configured")
	}

	return open(external)
}

// ExternalService is the bound service for external:open. Its one method opens only allowlisted
// URLs; a refused URL is VALIDATION_FAILED with field "url".
type ExternalService struct {
	open func(string) error
}

// NewExternalService wires external:open to the provided browser opener.
func NewExternalService(open func(string) error) *ExternalService {
	return &ExternalService{open: open}
}

// Open answers external:open.
func (s *ExternalService) Open(input contract.ExternalOpenRequest) error {
	_, err := ipc.Execute("external:open", input, nil, func(input contract.ExternalOpenRequest) (struct{}, error) {
		return struct{}{}, OpenExternalURL(input.URL, s.open)
	})

	return err
}
