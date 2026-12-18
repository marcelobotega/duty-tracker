package desktop

import (
	"context"
	"sync"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/wailsapp/wails/v3/pkg/updater"
)

// UpdateCheckInterval is how often automatic update checks run while the app is running (tray-only
// included). The framework's own CheckInterval cannot be re-armed after StopPeriodicCheck, and the
// launch check must wait for setup, so this controller owns the timer.
const UpdateCheckInterval = time.Hour

const (
	updateCheckLabel = "Check for Updates…"
	updateApplyLabel = "Restart & Apply Update…"
)

// updateRow is the one updater row the App menu and tray both build from the ready state.
func updateRow(updateReady bool, check, apply func()) (string, func()) {
	if updateReady {
		return updateApplyLabel, apply
	}

	return updateCheckLabel, check
}

// UpdateRunner is the subset of Wails' updater the controller drives.
type UpdateRunner interface {
	CheckAndInstall(ctx context.Context) error
	Restart(ctx context.Context) error
}

// UpdateTicker aliases the tray timer seam so the updater controller and tray share one fake.
type UpdateTicker = TrayTicker

// UpdatesOptions wires the controller to the updater runner, the persisted switch, the setup gate
// and the shell callbacks that reflect the ready state.
type UpdatesOptions struct {
	CurrentVersion string
	Runner         UpdateRunner
	Automatic      bool
	SetupComplete  bool
	// Enabled is true only for packaged, non-smoke launches: the launch check and hourly timer run
	// there. Manual checks always work (development uses the offline provider).
	Enabled   bool
	Emit      func(contract.UpdateStatus)
	OnReady   func(bool)
	Logf      func(string, ...any)
	NewTicker func(time.Duration) UpdateTicker
	Interval  time.Duration
}

// UpdatesController runs the update flow around the framework updater: schedule start/stop from
// the automatic switch and setup completion, status snapshots for updates:status and the app:update
// event, manual-check notices, and the ready callback the tray/menu reflect.
type UpdatesController struct {
	mu             sync.Mutex
	runner         UpdateRunner
	status         contract.UpdateStatus
	automatic      bool
	setupComplete  bool
	enabled        bool
	started        bool
	stopped        bool
	flow           bool
	manualFlow     bool
	policyCanceled bool
	launchChecked  bool
	flowCancel     context.CancelFunc
	ticker         UpdateTicker
	tickerStop     chan struct{}
	ready          bool
	emit           func(contract.UpdateStatus)
	onReady        func(bool)
	logf           func(string, ...any)
	newTicker      func(time.Duration) UpdateTicker
	interval       time.Duration
}

// NewUpdatesController builds the updater controller. Start begins the packaged schedule.
func NewUpdatesController(options UpdatesOptions) *UpdatesController {
	interval := options.Interval
	if interval <= 0 {
		interval = UpdateCheckInterval
	}
	newTicker := options.NewTicker
	if newTicker == nil {
		newTicker = func(interval time.Duration) UpdateTicker {
			return &timeTicker{ticker: time.NewTicker(interval)}
		}
	}

	return &UpdatesController{
		runner:        options.Runner,
		automatic:     options.Automatic,
		setupComplete: options.SetupComplete,
		enabled:       options.Enabled,
		emit:          options.Emit,
		onReady:       options.OnReady,
		logf:          options.Logf,
		newTicker:     newTicker,
		interval:      interval,
		status: contract.UpdateStatus{
			CurrentVersion: options.CurrentVersion,
			State:          contract.UpdateStateIdle,
			Automatic:      options.Automatic,
		},
	}
}

// Status answers the current snapshot without the one-shot notice.
func (c *UpdatesController) Status() contract.UpdateStatus {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.snapshotLocked()
}

// UpdateReady reports whether a verified update is staged and waiting for Restart & Apply.
func (c *UpdatesController) UpdateReady() bool {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.status.State == contract.UpdateStateReady
}

func (c *UpdatesController) snapshotLocked() contract.UpdateStatus {
	status := c.status
	status.Notice = contract.UpdateNoticeNone

	return status
}

// Start begins the packaged schedule: a launch check once setup is complete (when automatic checks
// are on) and the hourly timer. Development and smoke runs never schedule automatic checks.
func (c *UpdatesController) Start() {
	c.mu.Lock()
	if c.started || c.stopped {
		c.mu.Unlock()

		return
	}
	c.started = true
	launch := c.enabled && c.automatic && c.setupComplete && !c.launchChecked
	if launch {
		c.launchChecked = true
	}
	if c.enabled && c.automatic && c.setupComplete {
		c.startTickerLocked()
	}
	c.mu.Unlock()

	if launch {
		c.triggerFlow(false)
	}
}

// SetupCompleted releases the deferred launch check when the wizard finishes after Start.
func (c *UpdatesController) SetupCompleted() {
	c.mu.Lock()
	if c.setupComplete {
		c.mu.Unlock()

		return
	}
	c.setupComplete = true
	launch := c.started && c.enabled && c.automatic && !c.launchChecked
	if launch {
		c.launchChecked = true
	}
	if c.started && c.enabled && c.automatic {
		c.startTickerLocked()
	}
	c.mu.Unlock()

	if launch {
		c.triggerFlow(false)
	}
}

// SetupReset pauses the schedule while the wizard is back up and restores the seed's default for
// the automatic switch (the store reset removed the recorded value).
func (c *UpdatesController) SetupReset() {
	c.mu.Lock()
	c.setupComplete = false
	c.launchChecked = false
	c.automatic = true
	c.status.Automatic = true
	c.stopTickerLocked()
	var cancel context.CancelFunc
	if c.flow && !c.manualFlow {
		c.policyCanceled = true
		cancel = c.flowCancel
		c.resetStatusLocked(contract.UpdateStateIdle)
	}
	status := c.snapshotLocked()
	c.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	c.notify(status, contract.UpdateNoticeNone)
}

// SetAutomatic applies the persisted automatic-updates switch: off stops the hourly timer and
// cancels an in-flight automatic flow (a manual check keeps running); on starts the timer and
// triggers an immediate check when the packaged schedule is eligible.
func (c *UpdatesController) SetAutomatic(enabled bool) {
	c.mu.Lock()
	changed := c.automatic != enabled
	c.automatic = enabled
	c.status.Automatic = enabled
	shouldCheck := false
	canceledFlow := false
	var cancel context.CancelFunc
	if enabled {
		if c.started && c.enabled && c.setupComplete {
			c.launchChecked = true
			c.startTickerLocked()
			shouldCheck = true
		}
	} else {
		c.stopTickerLocked()
		// shortcut: an automatic flow is cancelled but a flow that already reached Ready stays staged;
		// the user can still apply it or dismiss it.
		if c.flow && !c.manualFlow {
			c.policyCanceled = true
			cancel = c.flowCancel
			c.resetStatusLocked(contract.UpdateStateIdle)
			canceledFlow = true
		}
	}
	status := c.snapshotLocked()
	c.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if changed || canceledFlow {
		c.notify(status, contract.UpdateNoticeNone)
	}
	if shouldCheck {
		c.triggerFlow(false)
	}
}

// Check starts a manual check. During an automatic flow it joins that flow so the outcome still
// carries its notice; while an update is ready it is ignored (the row is already apply).
func (c *UpdatesController) Check() {
	c.triggerFlow(true)
}

// Apply restarts into the staged update. Restart spawns the framework helper, quits this process
// and lets the helper swap the bundle and relaunch.
func (c *UpdatesController) Apply() {
	if !c.UpdateReady() {
		return
	}

	go func() {
		if err := c.runner.Restart(context.Background()); err != nil && c.logf != nil {
			c.logf("[updater] restart failed: %v", err)
		}
	}()
}

// Stop stops the timer and cancels any in-flight flow; later events are ignored.
func (c *UpdatesController) Stop() {
	c.mu.Lock()
	c.stopped = true
	cancel := c.flowCancel
	c.stopTickerLocked()
	c.mu.Unlock()

	if cancel != nil {
		cancel()
	}
}

func (c *UpdatesController) startTickerLocked() {
	if !c.started || c.stopped || !c.enabled || !c.automatic || !c.setupComplete || c.ticker != nil {
		return
	}
	ticker := c.newTicker(c.interval)
	stop := make(chan struct{})
	c.ticker = ticker
	c.tickerStop = stop

	go c.loop(ticker, stop)
}

func (c *UpdatesController) stopTickerLocked() {
	if c.ticker == nil {
		return
	}
	close(c.tickerStop)
	c.ticker.Stop()
	c.ticker = nil
	c.tickerStop = nil
}

func (c *UpdatesController) loop(ticker UpdateTicker, stop <-chan struct{}) {
	for {
		select {
		case <-stop:
			return
		case _, ok := <-ticker.Chan():
			if !ok {
				return
			}
			c.triggerFlow(false)
		}
	}
}

func (c *UpdatesController) triggerFlow(manual bool) {
	c.mu.Lock()
	if c.stopped {
		c.mu.Unlock()

		return
	}
	if c.flow {
		// A manual trigger during an automatic flow joins it so the outcome still gets its toast.
		if manual && !c.manualFlow && updateBusy(c.status.State) {
			c.manualFlow = true
		}
		c.mu.Unlock()

		return
	}
	if updateBusy(c.status.State) {
		c.mu.Unlock()

		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	c.flow = true
	c.flowCancel = cancel
	c.policyCanceled = false
	if manual {
		c.manualFlow = true
	}
	c.mu.Unlock()

	go func() {
		err := c.runner.CheckAndInstall(ctx)
		cancel()

		c.mu.Lock()
		c.flow = false
		c.flowCancel = nil
		stopped := c.stopped
		canceled := c.policyCanceled
		c.policyCanceled = false
		c.mu.Unlock()

		if stopped || canceled {
			return
		}
		if err != nil {
			c.flowFailed(err)
		}
	}()
}

func updateBusy(state string) bool {
	switch state {
	case contract.UpdateStateChecking, contract.UpdateStateDownloading, contract.UpdateStateVerifying,
		contract.UpdateStateInstalling, contract.UpdateStateReady:
		return true
	default:
		return false
	}
}

// mutate applies one change to the stored status under the lock, then emits a snapshot carrying
// the returned notice and reflects a ready-state change through OnReady.
func (c *UpdatesController) mutate(change func(*contract.UpdateStatus) string) {
	c.mu.Lock()
	notice := change(&c.status)
	status := c.snapshotLocked()
	ready := c.status.State == contract.UpdateStateReady
	readyChanged := ready != c.ready
	c.ready = ready
	c.mu.Unlock()

	c.notify(status, notice)
	if readyChanged && c.onReady != nil {
		c.onReady(ready)
	}
}

func (c *UpdatesController) notify(status contract.UpdateStatus, notice string) {
	if c.emit != nil {
		status.Notice = notice
		c.emit(status)
	}
}

func (c *UpdatesController) rejectEvents() bool {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.stopped || c.policyCanceled
}

func (c *UpdatesController) resetStatusLocked(state string) {
	c.status.State = state
	c.status.Version = ""
	c.status.Notes = ""
	c.status.Error = ""
	c.status.Written = 0
	c.status.Total = 0
}

// OnCheckStarted records the framework check beginning; called from the updater event bus.
func (c *UpdatesController) OnCheckStarted() {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		c.resetStatusLocked(contract.UpdateStateChecking)

		return contract.UpdateNoticeNone
	})
}

// OnDownloadStarted records a newer release beginning to download.
func (c *UpdatesController) OnDownloadStarted(release *updater.Release) {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		status.State = contract.UpdateStateDownloading
		status.Error = ""
		status.Written = 0
		status.Total = 0
		applyRelease(status, release)

		return contract.UpdateNoticeNone
	})
}

// OnDownloadProgress records the bytes downloaded so far.
func (c *UpdatesController) OnDownloadProgress(progress updater.Progress) {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		status.State = contract.UpdateStateDownloading
		status.Written = progress.Written
		status.Total = progress.Total

		return contract.UpdateNoticeNone
	})
}

// OnVerifying records the signature/digest verification starting.
func (c *UpdatesController) OnVerifying(release *updater.Release) {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		status.State = contract.UpdateStateVerifying
		applyRelease(status, release)

		return contract.UpdateNoticeNone
	})
}

// OnInstalling records the verified artifact being unpacked and staged.
func (c *UpdatesController) OnInstalling(release *updater.Release) {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		status.State = contract.UpdateStateInstalling
		applyRelease(status, release)

		return contract.UpdateNoticeNone
	})
}

// OnUpdateReady records the staged update waiting for Restart & Apply.
func (c *UpdatesController) OnUpdateReady(release *updater.Release) {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		status.State = contract.UpdateStateReady
		status.Error = ""
		applyRelease(status, release)
		c.manualFlow = false

		return contract.UpdateNoticeNone
	})
}

// OnNoUpdate records the current version as the latest.
func (c *UpdatesController) OnNoUpdate() {
	if c.rejectEvents() {
		return
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		notice := contract.UpdateNoticeNone
		if c.manualFlow {
			notice = contract.UpdateNoticeUpToDate
		}
		c.manualFlow = false
		c.resetStatusLocked(contract.UpdateStateUpToDate)

		return notice
	})
}

func applyRelease(status *contract.UpdateStatus, release *updater.Release) {
	if release == nil {
		return
	}
	if release.Version != "" {
		status.Version = release.Version
	}
	if release.Notes != "" {
		status.Notes = release.Notes
	}
}

func (c *UpdatesController) flowFailed(err error) {
	if c.logf != nil {
		c.logf("[updater] check failed: %v", err)
	}
	c.mutate(func(status *contract.UpdateStatus) string {
		var message string
		switch status.State {
		case contract.UpdateStateDownloading:
			message = "The update could not be downloaded."
		case contract.UpdateStateVerifying:
			message = "The update could not be verified."
		case contract.UpdateStateInstalling:
			message = "The update could not be installed."
		default:
			message = "The update check failed."
		}
		notice := contract.UpdateNoticeNone
		if c.manualFlow {
			notice = contract.UpdateNoticeError
		}
		c.manualFlow = false
		c.resetStatusLocked(contract.UpdateStateError)
		status.Error = message

		return notice
	})
}
