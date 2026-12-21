package contract

// UpdateEventChannel is the typed event Go emits whenever the updater's status changes. It is a
// snapshot event, not a request/answer; the renderer reads the current status through
// updates:status and keeps the latest event.
const UpdateEventChannel = "app:update"

// The update flow's wire states.
const (
	UpdateStateIdle        = "idle"
	UpdateStateChecking    = "checking"
	UpdateStateDownloading = "downloading"
	UpdateStateVerifying   = "verifying"
	UpdateStateInstalling  = "installing"
	UpdateStateReady       = "ready"
	UpdateStateUpToDate    = "up-to-date"
	UpdateStateError       = "error"
)

// The one-shot notices a status event may carry: manual checks turn their outcome into a toast,
// while automatic checks stay silent. Updates:status never returns a notice.
const (
	UpdateNoticeNone     = ""
	UpdateNoticeUpToDate = "up-to-date"
	UpdateNoticeError    = "error"
)

// UpdateStatus is the updater's snapshot as the renderer sees it: the running version, the flow
// state, the release being downloaded or staged, download progress, a friendly error message and
// whether automatic checks are on. Notice is only set on an emitted event.
type UpdateStatus struct {
	CurrentVersion string `json:"currentVersion"`
	State          string `json:"state"`
	Version        string `json:"version"`
	Notes          string `json:"notes"`
	Error          string `json:"error"`
	Automatic      bool   `json:"automatic"`
	Written        int64  `json:"written"`
	Total          int64  `json:"total"`
	Notice         string `json:"notice,omitempty"`
}

// UpdateSettings is the automatic-updates switch the Settings pane writes.
type UpdateSettings struct {
	Automatic bool `json:"automatic"`
}
