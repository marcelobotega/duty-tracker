package contract

// ClipboardWriteTextRequest is the payload of clipboard:writeText: the report JSON the report
// screen's `Copy for MyHR` puts on the clipboard for the MyHR extension to paste. The renderer
// cannot write the clipboard itself, because the app denies every Chromium permission check, so
// the one write crosses this boundary.
type ClipboardWriteTextRequest struct {
	Text string `json:"text"`
}
