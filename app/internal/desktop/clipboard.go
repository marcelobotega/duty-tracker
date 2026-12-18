package desktop

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
)

// ClipboardService is the bound service for clipboard:writeText. The renderer denies every Chromium
// permission, so the write happens in the main process through the platform clipboard. It replaces
// the clipboard's contents rather than appending to them: the report JSON is the whole paste.
type ClipboardService struct {
	write func(string) bool
}

// NewClipboardService wires clipboard:writeText to the platform clipboard writer. Production passes
// the Wails application clipboard's SetText; a test passes a seam that records or refuses.
func NewClipboardService(write func(string) bool) *ClipboardService {
	return &ClipboardService{write: write}
}

// WriteText answers clipboard:writeText. An empty write is VALIDATION_FAILED with field "text"; a
// missing writer or a refusal from the platform is INTERNAL, because the report was not copied and
// the renderer has to say so rather than claim success.
func (s *ClipboardService) WriteText(input contract.ClipboardWriteTextRequest) error {
	_, err := ipc.Execute("clipboard:writeText", input, ipc.ValidateClipboardWriteText, func(input contract.ClipboardWriteTextRequest) (struct{}, error) {
		if s.write == nil || !s.write(input.Text) {
			return struct{}{}, ipc.InternalError()
		}

		return struct{}{}, nil
	})

	return err
}
