package desktop

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/wailsapp/wails/v3/pkg/updater"
)

type fakeUpdateRunner struct {
	mu        sync.Mutex
	checks    int
	restarts  int
	checkFunc func(context.Context) error
	restartFn func(context.Context) error
	onCheck   func()
	onRestart chan struct{}
}

func (f *fakeUpdateRunner) CheckAndInstall(ctx context.Context) error {
	f.mu.Lock()
	f.checks++
	fn := f.checkFunc
	onCheck := f.onCheck
	f.mu.Unlock()
	if onCheck != nil {
		onCheck()
	}
	if fn != nil {
		return fn(ctx)
	}

	return nil
}

func (f *fakeUpdateRunner) Restart(ctx context.Context) error {
	f.mu.Lock()
	f.restarts++
	restart := f.restartFn
	restarted := f.onRestart
	f.mu.Unlock()
	if restarted != nil {
		select {
		case restarted <- struct{}{}:
		default:
		}
	}
	if restart != nil {
		return restart(ctx)
	}

	return nil
}

func (f *fakeUpdateRunner) count() (checks, restarts int) {
	f.mu.Lock()
	defer f.mu.Unlock()

	return f.checks, f.restarts
}

func (f *fakeUpdateRunner) setCheck(fn func(context.Context) error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.checkFunc = fn
}

type updateEvents struct {
	mu       sync.Mutex
	statuses []contract.UpdateStatus
	ready    []bool
	emitted  chan contract.UpdateStatus
	readyCh  chan bool
	logs     []string
}

func newUpdateEvents() *updateEvents {
	return &updateEvents{
		emitted: make(chan contract.UpdateStatus, 64),
		readyCh: make(chan bool, 8),
	}
}

func (e *updateEvents) emit(status contract.UpdateStatus) {
	e.mu.Lock()
	e.statuses = append(e.statuses, status)
	e.mu.Unlock()
	e.emitted <- status
}

func (e *updateEvents) onReady(ready bool) {
	e.mu.Lock()
	e.ready = append(e.ready, ready)
	e.mu.Unlock()
	e.readyCh <- ready
}

func (e *updateEvents) logf(format string, args ...any) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.logs = append(e.logs, format)
}

func (e *updateEvents) next(t *testing.T) contract.UpdateStatus {
	t.Helper()
	select {
	case status := <-e.emitted:
		return status
	case <-time.After(2 * time.Second):
		t.Fatal("no update status was emitted")
		return contract.UpdateStatus{}
	}
}

func (e *updateEvents) drain() {
	for {
		select {
		case <-e.emitted:
		default:
			return
		}
	}
}

func (e *updateEvents) readyChanges() []bool {
	e.mu.Lock()
	defer e.mu.Unlock()

	return append([]bool(nil), e.ready...)
}

func newUpdatesHarness(t *testing.T, mutate func(*UpdatesOptions)) (*UpdatesController, *fakeUpdateRunner, *updateEvents, *[]*fakeTicker, *sync.Mutex) {
	t.Helper()
	runner := &fakeUpdateRunner{}
	events := newUpdateEvents()
	var tickers []*fakeTicker
	var tickersMu sync.Mutex
	options := UpdatesOptions{
		CurrentVersion: "1.0.0",
		Runner:         runner,
		Automatic:      true,
		SetupComplete:  true,
		Enabled:        true,
		Emit:           events.emit,
		OnReady:        events.onReady,
		Logf:           events.logf,
		NewTicker: func(interval time.Duration) UpdateTicker {
			ticker := &fakeTicker{ch: make(chan time.Time, 1)}
			ticker.mu.Lock()
			ticker.interval = interval
			ticker.mu.Unlock()
			tickersMu.Lock()
			tickers = append(tickers, ticker)
			tickersMu.Unlock()

			return ticker
		},
	}
	if mutate != nil {
		mutate(&options)
	}
	controller := NewUpdatesController(options)
	t.Cleanup(controller.Stop)

	return controller, runner, events, &tickers, &tickersMu
}

func waitFor(t *testing.T, condition func() bool, message string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal(message)
}

func tickerCount(tickers *[]*fakeTicker, mu *sync.Mutex) int {
	mu.Lock()
	defer mu.Unlock()

	return len(*tickers)
}

type scheduleCase struct {
	name      string
	enabled   bool
	setup     bool
	automatic bool
	want      bool
}

func TestUpdatesControllerAutomaticScheduleGate(t *testing.T) {
	cases := []scheduleCase{
		{name: "packaged, set up and automatic", enabled: true, setup: true, automatic: true, want: true},
		{name: "unpackaged", enabled: false, setup: true, automatic: true, want: false},
		{name: "in the wizard", enabled: true, setup: false, automatic: true, want: false},
		{name: "automatic off", enabled: true, setup: true, automatic: false, want: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertAutomaticSchedule(t, tc)
		})
	}
}

func assertAutomaticSchedule(t *testing.T, tc scheduleCase) {
	t.Helper()
	controller, runner, _, tickers, tickersMu := newUpdatesHarness(t, func(options *UpdatesOptions) {
		options.Enabled = tc.enabled
		options.SetupComplete = tc.setup
		options.Automatic = tc.automatic
	})

	controller.Start()
	if !tc.want {
		time.Sleep(25 * time.Millisecond)
		assertScheduleCount(t, runner, tickers, tickersMu, 0, "none")

		return
	}

	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 1
	}, "launch check did not start")
	assertScheduleCount(t, runner, tickers, tickersMu, 1, "1")
	if interval, _ := (*tickers)[0].snapshot(); interval != UpdateCheckInterval {
		t.Fatalf("ticker interval = %v, want %v", interval, UpdateCheckInterval)
	}
}

func assertScheduleCount(t *testing.T, runner *fakeUpdateRunner, tickers *[]*fakeTicker, mu *sync.Mutex, want int, label string) {
	t.Helper()
	if checks, _ := runner.count(); checks != want {
		t.Fatalf("checks = %d, want %s", checks, label)
	}
	if got := tickerCount(tickers, mu); got != want {
		t.Fatalf("tickers = %d, want %s", got, label)
	}
}

func TestUpdatesControllerDefersLaunchAndTickerUntilSetupCompletes(t *testing.T) {
	controller, runner, _, tickers, tickersMu := newUpdatesHarness(t, func(options *UpdatesOptions) {
		options.SetupComplete = false
	})

	controller.Start()
	time.Sleep(20 * time.Millisecond)
	if checks, _ := runner.count(); checks != 0 {
		t.Fatalf("checks before setup = %d, want 0", checks)
	}
	if got := tickerCount(tickers, tickersMu); got != 0 {
		t.Fatalf("tickers before setup = %d, want 0", got)
	}

	controller.SetupCompleted()
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 1
	}, "deferred launch check did not start")
	if got := tickerCount(tickers, tickersMu); got != 1 {
		t.Fatalf("tickers after setup = %d, want 1", got)
	}

	controller.SetupCompleted()
	time.Sleep(20 * time.Millisecond)
	if checks, _ := runner.count(); checks != 1 {
		t.Fatalf("checks after second completion = %d, want 1", checks)
	}
}

func TestUpdatesControllerDisabledNeverSchedulesButManualCheckRuns(t *testing.T) {
	controller, runner, events, tickers, tickersMu := newUpdatesHarness(t, func(options *UpdatesOptions) {
		options.Enabled = false
	})

	controller.Start()
	controller.SetupCompleted()
	controller.SetAutomatic(false)
	controller.SetAutomatic(true)
	time.Sleep(25 * time.Millisecond)
	if checks, _ := runner.count(); checks != 0 {
		t.Fatalf("checks = %d, want none while disabled", checks)
	}
	if got := tickerCount(tickers, tickersMu); got != 0 {
		t.Fatalf("tickers = %d, want none while disabled", got)
	}

	events.drain()
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		controller.OnNoUpdate()

		return nil
	})
	controller.Check()
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 1
	}, "manual check did not run")
	event := events.next(t)
	if event.State != contract.UpdateStateChecking {
		t.Fatalf("first event state = %q, want checking", event.State)
	}
	event = events.next(t)
	if event.State != contract.UpdateStateUpToDate || event.Notice != contract.UpdateNoticeUpToDate {
		t.Fatalf("manual up-to-date event = %+v, want up-to-date with notice", event)
	}
	if got := controller.Status().Notice; got != contract.UpdateNoticeNone {
		t.Fatalf("stored status notice = %q, want empty", got)
	}
}

func TestUpdatesControllerToggleStartsAndStopsHourlyTimer(t *testing.T) {
	controller, runner, events, tickers, tickersMu := newUpdatesHarness(t, func(options *UpdatesOptions) {
		options.Automatic = false
	})

	controller.Start()
	time.Sleep(20 * time.Millisecond)
	if checks, _ := runner.count(); checks != 0 {
		t.Fatalf("checks = %d, want 0 before enabling", checks)
	}

	controller.SetAutomatic(true)
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 1
	}, "enabling automatic checks did not trigger a check")
	event := events.next(t)
	if !event.Automatic {
		t.Fatal("emitted status does not report automatic checks on")
	}
	if got := tickerCount(tickers, tickersMu); got != 1 {
		t.Fatalf("tickers after enabling = %d, want 1", got)
	}

	tickersMu.Lock()
	ticker := (*tickers)[0]
	tickersMu.Unlock()
	ticker.ch <- time.Now()
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 2
	}, "hourly tick did not start a check")

	controller.SetAutomatic(false)
	_, stopped := ticker.snapshot()
	if stopped != 1 {
		t.Fatalf("ticker stopped %d times, want 1", stopped)
	}
	ticker.ch <- time.Now()
	time.Sleep(20 * time.Millisecond)
	if checks, _ := runner.count(); checks != 2 {
		t.Fatalf("checks after disabling = %d, want 2", checks)
	}
}

func TestUpdatesControllerTickerSkipsWhileFlowBusy(t *testing.T) {
	controller, runner, events, tickers, tickersMu := newUpdatesHarness(t, nil)
	release := make(chan struct{})
	started := make(chan struct{}, 4)
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		started <- struct{}{}
		<-release
		controller.OnNoUpdate()

		return nil
	})

	controller.Start()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("launch check did not start")
	}
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("launch event state = %q, want checking", event.State)
	}

	if got := tickerCount(tickers, tickersMu); got != 1 {
		t.Fatalf("tickers = %d, want 1", got)
	}
	tickersMu.Lock()
	ticker := (*tickers)[0]
	tickersMu.Unlock()

	ticker.ch <- time.Now()
	time.Sleep(25 * time.Millisecond)
	if checks, _ := runner.count(); checks != 1 {
		t.Fatalf("checks while busy = %d, want 1", checks)
	}

	release <- struct{}{}
	if event := events.next(t); event.State != contract.UpdateStateUpToDate {
		t.Fatalf("launch completion state = %q, want up-to-date", event.State)
	}
	waitFor(t, func() bool {
		controller.mu.Lock()
		defer controller.mu.Unlock()

		return !controller.flow
	}, "flow did not finish")

	ticker.ch <- time.Now()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("ticker did not start a check once idle")
	}
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("ticker event state = %q, want checking", event.State)
	}
	release <- struct{}{}
	if event := events.next(t); event.State != contract.UpdateStateUpToDate {
		t.Fatalf("ticker completion state = %q, want up-to-date", event.State)
	}
}

func TestUpdatesControllerManualErrorEmitsFailureNotice(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()

		return errors.New("dial tcp: offline")
	})

	controller.Check()
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("first event state = %q, want checking", event.State)
	}
	event := events.next(t)
	if event.State != contract.UpdateStateError || event.Notice != contract.UpdateNoticeError {
		t.Fatalf("error event = %+v, want error with failure notice", event)
	}
	if event.Error != "The update check failed." {
		t.Fatalf("error message = %q, want the friendly check failure", event.Error)
	}
	if got := controller.Status().Error; got != "The update check failed." {
		t.Fatalf("status error = %q", got)
	}
}

func TestUpdatesControllerAutomaticErrorIsSilent(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()

		return errors.New("boom")
	})

	controller.Start()
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("first event state = %q, want checking", event.State)
	}
	event := events.next(t)
	if event.State != contract.UpdateStateError {
		t.Fatalf("second event state = %q, want error", event.State)
	}
	if event.Notice != contract.UpdateNoticeNone {
		t.Fatalf("automatic error notice = %q, want none", event.Notice)
	}
}

func TestUpdatesControllerDownloadErrorNamesTheStageAndClearsTheRelease(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	release := &updater.Release{Version: "1.2.0", Notes: "Fixes"}
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		controller.OnDownloadStarted(release)

		return errors.New("connection reset")
	})

	controller.Check()
	events.next(t)
	if event := events.next(t); event.State != contract.UpdateStateDownloading || event.Version != "1.2.0" {
		t.Fatalf("download event = %+v", event)
	}
	event := events.next(t)
	if event.State != contract.UpdateStateError || event.Error != "The update could not be downloaded." {
		t.Fatalf("download error event = %+v", event)
	}
	if event.Notice != contract.UpdateNoticeError {
		t.Fatalf("download error notice = %q, want error", event.Notice)
	}
	if event.Version != "" {
		t.Fatalf("download error version = %q, want the failed release cleared", event.Version)
	}
}

func awaitReady(t *testing.T, events *updateEvents) ([]string, contract.UpdateStatus) {
	t.Helper()
	var states []string
	var final contract.UpdateStatus
	for final.State != contract.UpdateStateReady {
		final = events.next(t)
		states = append(states, final.State)
		if final.State == contract.UpdateStateDownloading && final.Written == 5 && final.Total != 10 {
			t.Fatalf("progress total = %d, want 10", final.Total)
		}
	}

	return states, final
}

func TestUpdatesControllerReadyFlowAndApply(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	release := &updater.Release{Version: "1.2.0", Notes: "# Changes"}
	runner.onRestart = make(chan struct{}, 1)
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		controller.OnDownloadStarted(release)
		controller.OnDownloadProgress(updater.Progress{Written: 5, Total: 10})
		controller.OnVerifying(release)
		controller.OnInstalling(release)
		controller.OnUpdateReady(release)

		return nil
	})

	controller.Apply()
	time.Sleep(20 * time.Millisecond)
	if _, restarts := runner.count(); restarts != 0 {
		t.Fatalf("restarts before ready = %d, want 0", restarts)
	}

	controller.Check()
	states, final := awaitReady(t, events)
	want := []string{
		contract.UpdateStateChecking,
		contract.UpdateStateDownloading,
		contract.UpdateStateDownloading,
		contract.UpdateStateVerifying,
		contract.UpdateStateInstalling,
		contract.UpdateStateReady,
	}
	if len(states) != len(want) {
		t.Fatalf("states = %v, want %v", states, want)
	}
	for i := range want {
		if states[i] != want[i] {
			t.Fatalf("states = %v, want %v", states, want)
		}
	}
	if final.Version != "1.2.0" || final.Notes != "# Changes" {
		t.Fatalf("ready status = %+v", final)
	}
	if got := controller.Status().Notice; got != contract.UpdateNoticeNone {
		t.Fatalf("stored status notice = %q, want empty", got)
	}
	if changes := events.readyChanges(); len(changes) != 1 || !changes[0] {
		t.Fatalf("ready changes = %v, want [true]", changes)
	}

	controller.Apply()
	select {
	case <-runner.onRestart:
	case <-time.After(2 * time.Second):
		t.Fatal("Apply did not call Restart")
	}
	if _, restarts := runner.count(); restarts != 1 {
		t.Fatalf("restarts = %d, want 1", restarts)
	}
}

func TestUpdatesControllerTurningOffCancelsAutomaticFlow(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	started := make(chan struct{})
	canceled := make(chan struct{})
	runner.setCheck(func(ctx context.Context) error {
		controller.OnCheckStarted()
		close(started)
		<-ctx.Done()
		close(canceled)

		return ctx.Err()
	})

	controller.Start()
	<-started
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("launch event state = %q, want checking", event.State)
	}

	controller.SetAutomatic(false)
	select {
	case <-canceled:
	case <-time.After(2 * time.Second):
		t.Fatal("turning automatic updates off did not cancel the running check")
	}

	event := events.next(t)
	if event.State != contract.UpdateStateIdle || event.Automatic {
		t.Fatalf("toggle-off event = %+v, want idle with automatic off", event)
	}
	time.Sleep(25 * time.Millisecond)
	status := controller.Status()
	if status.State != contract.UpdateStateIdle || status.Error != "" {
		t.Fatalf("status after cancel = %+v, want idle with no error", status)
	}
	select {
	case unexpected := <-events.emitted:
		t.Fatalf("cancelled automatic flow emitted %+v, want none", unexpected)
	default:
	}
}

func TestUpdatesControllerManualCheckDuringAutomaticFlowGetsOutcome(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	started := make(chan struct{})
	release := make(chan struct{})
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		started <- struct{}{}
		<-release
		controller.OnNoUpdate()

		return nil
	})

	controller.Start()
	<-started
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("launch event state = %q, want checking", event.State)
	}

	controller.Check()
	release <- struct{}{}
	event := events.next(t)
	if event.State != contract.UpdateStateUpToDate || event.Notice != contract.UpdateNoticeUpToDate {
		t.Fatalf("promoted manual event = %+v, want up-to-date with notice", event)
	}
}

func TestUpdatesControllerManualCheckAfterTerminalEventDoesNotPromote(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	firstTerminal := make(chan struct{})
	releaseFirst := make(chan struct{})
	secondDone := make(chan struct{})
	var mu sync.Mutex
	calls := 0
	runner.setCheck(func(context.Context) error {
		mu.Lock()
		calls++
		call := calls
		mu.Unlock()
		controller.OnCheckStarted()
		controller.OnNoUpdate()
		if call == 1 {
			close(firstTerminal)
			<-releaseFirst

			return nil
		}
		close(secondDone)

		return nil
	})

	controller.Start()
	select {
	case <-firstTerminal:
	case <-time.After(2 * time.Second):
		t.Fatal("launch check did not reach its terminal event")
	}
	controller.Check()
	close(releaseFirst)
	waitFor(t, func() bool {
		controller.mu.Lock()
		defer controller.mu.Unlock()

		return !controller.flow
	}, "launch flow did not finish")
	events.drain()

	controller.SetAutomatic(true)
	select {
	case <-secondDone:
	case <-time.After(2 * time.Second):
		t.Fatal("automatic check did not run")
	}
	waitFor(t, func() bool {
		controller.mu.Lock()
		defer controller.mu.Unlock()

		return !controller.flow
	}, "second automatic flow did not finish")
	var event contract.UpdateStatus
	for i := 0; i < 2; i++ {
		event = events.next(t)
	}
	if event.State != contract.UpdateStateUpToDate || event.Notice != contract.UpdateNoticeNone {
		t.Fatalf("automatic up-to-date event = %+v, want no notice", event)
	}
}

func TestUpdatesControllerSetupResetCancelsAutomaticFlow(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, nil)
	started := make(chan struct{})
	canceled := make(chan struct{})
	runner.setCheck(func(ctx context.Context) error {
		controller.OnCheckStarted()
		close(started)
		<-ctx.Done()
		close(canceled)

		return ctx.Err()
	})

	controller.Start()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("launch check did not start")
	}
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("launch event state = %q, want checking", event.State)
	}

	controller.SetupReset()
	select {
	case <-canceled:
	case <-time.After(2 * time.Second):
		t.Fatal("setup reset did not cancel the automatic flow")
	}

	event := events.next(t)
	if event.State != contract.UpdateStateIdle || !event.Automatic || event.Error != "" {
		t.Fatalf("setup reset event = %+v, want idle with automatic on", event)
	}
	time.Sleep(25 * time.Millisecond)
	status := controller.Status()
	if status.State != contract.UpdateStateIdle || !status.Automatic || status.Error != "" {
		t.Fatalf("status after setup reset = %+v, want idle automatic", status)
	}
	select {
	case unexpected := <-events.emitted:
		t.Fatalf("cancelled automatic flow emitted %+v, want none", unexpected)
	default:
	}
}

func TestUpdatesControllerManualFlowSurvivesTurningAutomaticOff(t *testing.T) {
	controller, runner, events, _, _ := newUpdatesHarness(t, func(options *UpdatesOptions) {
		options.Automatic = false
	})
	started := make(chan struct{})
	release := make(chan struct{})
	runner.setCheck(func(context.Context) error {
		controller.OnCheckStarted()
		close(started)
		<-release
		controller.OnNoUpdate()

		return nil
	})

	controller.Check()
	<-started
	if event := events.next(t); event.State != contract.UpdateStateChecking {
		t.Fatalf("manual event state = %q, want checking", event.State)
	}
	controller.SetAutomatic(false)
	release <- struct{}{}
	event := events.next(t)
	if event.State != contract.UpdateStateUpToDate || event.Notice != contract.UpdateNoticeUpToDate {
		t.Fatalf("manual outcome event = %+v, want up-to-date with notice", event)
	}
}

func TestUpdatesControllerSetupResetPausesAndReopensTheSchedule(t *testing.T) {
	controller, runner, _, tickers, tickersMu := newUpdatesHarness(t, nil)

	controller.Start()
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 1
	}, "launch check did not start")
	if got := tickerCount(tickers, tickersMu); got != 1 {
		t.Fatalf("tickers = %d, want 1", got)
	}

	controller.SetAutomatic(false)
	controller.SetupReset()
	status := controller.Status()
	if !status.Automatic {
		t.Fatal("setup reset did not restore the default automatic switch")
	}

	controller.SetupCompleted()
	waitFor(t, func() bool {
		checks, _ := runner.count()
		return checks == 2
	}, "setup completion did not restart the launch check")
	if got := tickerCount(tickers, tickersMu); got != 2 {
		t.Fatalf("tickers after reset+completion = %d, want two (old stopped, fresh started)", got)
	}
	tickersMu.Lock()
	_, oldStopped := (*tickers)[0].snapshot()
	tickersMu.Unlock()
	if oldStopped != 1 {
		t.Fatalf("old ticker stopped %d times, want 1", oldStopped)
	}
}
