package main

import (
	"context"
	"embed"
	"fmt"
	"io"
	"log"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/desktop"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/gateway"
	"github.com/marcelorodrigo/duty-tracker/app/internal/ipc"
	"github.com/marcelorodrigo/duty-tracker/app/internal/store"
	internalupdater "github.com/marcelorodrigo/duty-tracker/app/internal/updater"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	wailsupdater "github.com/wailsapp/wails/v3/pkg/updater"
)

//go:embed all:frontend/dist
var assets embed.FS

// Register the one typed main-to-window event where `wails3 generate bindings` scans the shell
// package, with a direct call and a constant name so the generator discovers it.
func init() {
	application.RegisterEvent[contract.AppCommandPayload](contract.AppCommandChannel)
	application.RegisterEvent[contract.UpdateStatus](contract.UpdateEventChannel)
}

// WindowSender reads the calling window from the Wails request context for the IPC sender-trust
// guard. It stays in the shell because internal/ipc must not import pkg/application.
func WindowSender(ctx context.Context) (ipc.WindowIdentity, bool) {
	window, ok := ctx.Value(application.WindowKey).(application.Window)
	if !ok || window == nil {
		return ipc.WindowIdentity{}, false
	}

	return ipc.WindowIdentity{ID: window.ID(), Name: window.Name()}, true
}

// mainWindowTrust checks the live main window's identity. The window is created after the services
// are registered, so the controller is read through a supplier rather than captured once.
type mainWindowTrust struct {
	controller func() *desktop.MainWindowController
	resolve    ipc.SenderResolver
}

func (t mainWindowTrust) Allows(ctx context.Context) bool {
	if t.controller == nil || t.resolve == nil {
		return false
	}
	controller := t.controller()
	if controller == nil {
		return false
	}
	sender, ok := t.resolve(ctx)

	return ok && sender.Name == desktop.MainWindowName && controller.OwnsWindow(sender.ID)
}

func main() {
	clock := domain.SystemClock()
	var controller *desktop.MainWindowController
	var applicationMenu *desktop.ApplicationMenu
	var tray *desktop.AppTray

	webAssets, err := desktop.NewWebAssets(desktop.WebAssetsOptions{
		FS:           assets,
		RendererRoot: "frontend/dist",
		DevServerURL: desktop.DevServerURLForBuild(),
	})
	if err != nil {
		log.Fatal(err)
	}

	smokeArgs, err := desktop.ParseSmokeArgs(os.Args[1:])
	if err != nil {
		log.Fatal(err)
	}

	var smokeExitCode atomic.Int32

	app := application.New(application.Options{
		Name:        desktop.AppName,
		Description: desktop.AppName,
		Assets:      webAssets.AssetOptions(),
		// In smoke mode a failed flow must still exit non-zero after the normal shutdown cleanup.
		PostShutdown: func() {
			if code := smokeExitCode.Load(); code != 0 {
				os.Exit(int(code))
			}
		},
		Mac: application.MacOptions{
			// Closing the last window leaves the app alive in the tray; Quit cleans up on shutdown.
			// If the tray could not be created, TrayWindowHooks quits on the main window closing.
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
	})

	dialogs := desktop.NewDialogs(&desktop.WailsDialogPresenter{App: app})

	realDataHome := application.Path(application.PathDataHome)
	dataHome := realDataHome
	var smokeHome desktop.SmokeDataHome
	if smokeArgs.Enabled {
		smokeHome, err = desktop.ResolveSmokeDataHome(smokeArgs, realDataHome, nil)
		if err != nil {
			log.Fatal(err)
		}
		dataHome = smokeHome.Root
	}

	var opened *store.Store
	storeCloser := desktop.RunStartup(desktop.StartupOptions{
		DatabasePath: desktop.DatabasePath(dataHome),
		OpenStore: func(path string) (io.Closer, error) {
			openedStore, err := store.OpenStore(store.OpenStoreOptions{File: path})
			if err != nil {
				return nil, err
			}
			opened = openedStore

			return openedStore, nil
		},
		Events:            app.Event,
		Quit:              app.Quit,
		ShowFailureDialog: dialogs.ShowStartupFailure,
		CreateWindow: func() {
			controller.ApplyThemePreference(controller.ThemePreference())
			controller.Show()
		},
		Stderr: os.Stderr,
	})

	// A failed store leaves no window and no tray: the run loop only presents the one-button Quit
	// dialog registered on the application-finished-launching event (#767). A smoke launch fails
	// fast instead of waiting for a human to dismiss that dialog.
	if storeCloser == nil {
		if smokeArgs.Enabled {
			log.Printf("[smoke] store could not be opened")
			if err := smokeHome.Cleanup(); err != nil {
				log.Printf("[smoke] cleanup data directory: %v", err)
			}
			os.Exit(1)
		}

		if err := app.Run(); err != nil {
			log.Fatal(err)
		}

		return
	}

	var smokeResults chan desktop.SmokeOutcome
	if smokeArgs.Enabled {
		smokeResults = make(chan desktop.SmokeOutcome, 1)
		app.Event.On(desktop.SmokeResultEvent, func(event *application.CustomEvent) {
			outcome, decodeErr := desktop.DecodeSmokeOutcome(event.Data)
			if decodeErr != nil {
				outcome = desktop.SmokeOutcome{
					OK:      false,
					Stage:   "result",
					Message: decodeErr.Error(),
				}
			}

			select {
			case smokeResults <- outcome:
			default:
			}
		})
	}

	storedTheme, err := opened.Settings.ReadTheme()
	if err != nil {
		log.Printf("[startup] reading theme preference: %v", err)
		storedTheme = domain.ThemeSystem
	}

	automaticUpdates, err := opened.Settings.ReadAutoUpdate()
	if err != nil {
		log.Printf("[updater] reading automatic updates setting: %v", err)
		automaticUpdates = true
	}
	setupStatus, err := usecase.CurrentStatus(opened.Setup, opened.State)
	if err != nil {
		log.Printf("[updater] reading setup status: %v", err)
	}
	setupComplete := err == nil && setupStatus.Completed

	applyTheme := func(preference domain.ThemePreference) {
		if controller != nil {
			controller.ApplyThemePreference(desktop.ThemePreference(preference))
		}
	}

	controller = desktop.NewMainWindowController(desktop.ControllerOptions{
		NewWindow: func(options application.WebviewWindowOptions) desktop.RuntimeWindow {
			return app.Window.NewWithOptions(options)
		},
		Events:       app.Event,
		DarkMode:     app.Env,
		InitialTheme: desktop.ThemePreference(storedTheme),
	})

	packaged := !app.Env.Info().Debug && desktop.AppVersion != "0.0.0-dev"
	if err := desktop.ConfigureUpdater(app.Updater, desktop.UpdaterOptions{
		CurrentVersion: desktop.AppVersion,
		Offline:        !packaged || smokeArgs.Enabled,
	}); err != nil {
		log.Printf("[updater] configuration failed: %v", err)
	}

	updatesController := desktop.NewUpdatesController(desktop.UpdatesOptions{
		CurrentVersion: desktop.AppVersion,
		Runner:         app.Updater,
		Automatic:      automaticUpdates,
		SetupComplete:  setupComplete,
		Enabled:        packaged && !smokeArgs.Enabled,
		Emit: func(status contract.UpdateStatus) {
			app.Event.Emit(contract.UpdateEventChannel, status)
		},
		OnReady: func(ready bool) {
			if applicationMenu != nil {
				applicationMenu.ReportUpdateReady(ready)
			}
			if tray != nil {
				tray.Refresh()
			}
		},
		Logf: log.Printf,
	})

	// The framework updater emits its lifecycle on the application event bus; the controller keeps
	// the renderer's snapshot in step and turns manual-check outcomes into notices.
	app.Event.On(wailsupdater.EventCheckStarted, func(*application.CustomEvent) {
		updatesController.OnCheckStarted()
	})
	app.Event.On(wailsupdater.EventDownloadStarted, func(event *application.CustomEvent) {
		release, _ := event.Data.(*wailsupdater.Release)
		updatesController.OnDownloadStarted(release)
	})
	app.Event.On(wailsupdater.EventDownloadProgress, func(event *application.CustomEvent) {
		progress, ok := event.Data.(wailsupdater.Progress)
		if !ok {
			return
		}
		updatesController.OnDownloadProgress(progress)
	})
	app.Event.On(wailsupdater.EventVerifying, func(event *application.CustomEvent) {
		release, _ := event.Data.(*wailsupdater.Release)
		updatesController.OnVerifying(release)
	})
	app.Event.On(wailsupdater.EventInstalling, func(event *application.CustomEvent) {
		release, _ := event.Data.(*wailsupdater.Release)
		updatesController.OnInstalling(release)
	})
	app.Event.On(wailsupdater.EventUpdateReady, func(event *application.CustomEvent) {
		release, _ := event.Data.(*wailsupdater.Release)
		updatesController.OnUpdateReady(release)
	})
	app.Event.On(wailsupdater.EventNoUpdate, func(*application.CustomEvent) {
		updatesController.OnNoUpdate()
	})

	clockService := ipc.NewClockService(clock)
	calendarFeedService := ipc.NewCalendarFeedService(
		opened.Profile,
		clock,
		gateway.NewHTTPCalendarFeedGateway(),
		domain.ParseCalendarFeed,
		opened.Periods,
		opened.Dismissed,
		opened.Settings,
	)
	syncController := desktop.NewCalendarSyncController(desktop.CalendarSyncOptions{
		Sync: calendarFeedService.Sync,
		ReadURL: func() (*string, error) {
			profile, err := opened.Profile.Find()
			if err != nil || profile == nil {
				return nil, err
			}
			return profile.CalendarFeedURL, nil
		},
		Logf: log.Printf,
	})
	profileService := ipc.NewProfileService(opened.Profile, clock, syncController.ProfileSaved)
	rateService := ipc.NewCompensationRateService(opened.Rates)
	periodService := ipc.NewOnCallPeriodService(opened.Periods, opened.Holidays, clock, opened.Database)
	periodCalculationService := ipc.NewOnCallPeriodCalculationService(
		opened.Periods,
		opened.Holidays,
		opened.Profile,
		opened.Incidents,
		opened.Rates,
	)
	incidentService := ipc.NewIncidentService(opened.Incidents, opened.Periods, opened.Profile, opened.Holidays, opened.Rates, clock)
	holidayService := ipc.NewHolidayService(opened.Periods, opened.Holidays)
	setupService := ipc.NewSetupService(
		opened.Setup,
		opened.State,
		clock,
		opened.Settings,
		applyTheme,
		ipc.SetupLifecycle{
			OnComplete: func() {
				updatesController.SetupCompleted()
				syncController.SetupCompleted()
			},
			OnReset: func() {
				updatesController.SetupReset()
				syncController.SetupReset()
			},
		},
	)
	themeService := ipc.NewThemeService(opened.Settings, applyTheme)
	updatesService := ipc.NewUpdatesService(
		updatesController.Status,
		updatesController.Check,
		updatesController.Apply,
		opened.Settings,
		updatesController.SetAutomatic,
	)
	sidebarService := ipc.NewSidebarService(mainWindowTrust{
		controller: func() *desktop.MainWindowController { return controller },
		resolve:    WindowSender,
	}, func(open *bool) {
		if applicationMenu != nil {
			applicationMenu.ReportSidebarState(open)
		}
	})
	externalService := desktop.NewExternalService(app.Browser.OpenURL)
	clipboardService := desktop.NewClipboardService(app.Clipboard.SetText)

	serviceOptions := application.ServiceOptions{MarshalError: ipc.MarshalError}
	app.RegisterService(application.NewServiceWithOptions(clockService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(profileService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(rateService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(periodService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(periodCalculationService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(incidentService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(holidayService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(calendarFeedService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(setupService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(themeService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(updatesService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(sidebarService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(externalService, serviceOptions))
	app.RegisterService(application.NewServiceWithOptions(clipboardService, serviceOptions))

	// An older build staged pending updates in the bundle-id Caches directory. Remove only that
	// obsolete updater subtree on launch, leaving WKWebView caches untouched (#738). Smoke runs stay
	// isolated from the account's caches as well as its database.
	if !smokeArgs.Enabled {
		if err := internalupdater.CleanupObsoleteUpdaterCache(application.Path(application.PathCacheHome)); err != nil {
			log.Printf("[startup] obsolete updater cache cleanup: %v", err)
		}
	}

	checkForUpdates := updatesController.Check

	show := func(command contract.AppCommandPayload) {
		controller.Show()
		controller.Send(command)
	}
	periodCommand := func(commandType string) func(int) {
		return func(periodID int) {
			id := periodID
			controller.Show()
			controller.Send(contract.AppCommandPayload{Type: commandType, PeriodID: &id})
		}
	}

	applicationMenu = desktop.NewApplicationMenu(&desktop.WailsMenuApplier{App: app}, desktop.ApplicationMenuOptions{
		AppName:    desktop.AppName,
		IsPackaged: !app.Env.Info().Debug,
		Show:       show,
		ToggleSidebar: func() {
			controller.Send(contract.AppCommandPayload{Type: contract.AppCommandToggleSidebar})
		},
		CheckForUpdates: checkForUpdates,
		ApplyUpdate:     updatesController.Apply,
		OpenHelp: func() {
			if err := desktop.OpenExternalURL(desktop.RepositoryURL, app.Browser.OpenURL); err != nil {
				log.Printf("[menu] could not open repository: %v", err)
			}
		},
	})

	readCurrent := usecase.ReadCurrentOnCall(opened.Periods, clock)
	tray = desktop.CreateTrayOrReport(desktop.TrayOptions{
		ReadUpdateReady: updatesController.UpdateReady,
		ReadCurrent: func() desktop.CurrentOnCall {
			current, err := readCurrent()
			if err != nil {
				log.Printf("[tray] reading on-call periods: %v", err)

				return desktop.CurrentOnCall{Status: desktop.OnCallNone}
			}
			if current.Period == nil {
				return desktop.CurrentOnCall{Status: desktop.OnCallNone}
			}

			period := desktop.TrayPeriod{
				ID:            current.Period.ID,
				StartDateTime: current.Period.StartDateTime,
				EndDateTime:   current.Period.EndDateTime,
				CreatedAt:     current.Period.CreatedAt,
			}
			switch current.Status {
			case usecase.OnCallStatusActive:
				return desktop.CurrentOnCall{Status: desktop.OnCallActive, Period: &period}
			case usecase.OnCallStatusScheduled:
				return desktop.CurrentOnCall{Status: desktop.OnCallScheduled, Period: &period}
			default:
				return desktop.CurrentOnCall{Status: desktop.OnCallNone}
			}
		},
		Actions: desktop.TrayMenuActions{
			OpenApp:         controller.Show,
			LogIncident:     periodCommand(contract.AppCommandLogIncident),
			Report:          periodCommand(contract.AppCommandOpenReport),
			CheckForUpdates: checkForUpdates,
			ApplyUpdate:     updatesController.Apply,
			Quit:            app.Quit,
		},
		ToggleWindow: controller.Toggle,
		NewTray:      desktop.WailsTrayFactory(app),
	}, log.Printf)

	app.Window.OnCreate(func(window application.Window) {
		if window == nil || window.Name() != desktop.MainWindowName {
			return
		}
		desktop.AttachMainWindowEvents(window, desktop.TrayWindowHooks(tray, app.Quit))
		window.OnWindowEvent(events.Mac.WebViewDidFinishNavigation, func(*application.WindowEvent) {
			updatesController.Start()
			syncController.Start()
			if setupComplete {
				syncController.SetupCompleted()
			}
		})
		if smokeArgs.Enabled {
			desktop.AttachSmokeScript(window)
		}
	})

	var cleanupOnce sync.Once
	cleanup := func() {
		cleanupOnce.Do(func() {
			updatesController.Stop()
			syncController.Stop()
			if tray != nil {
				tray.Destroy()
			}
			controller.Close()
			if err := opened.Close(); err != nil {
				log.Printf("[shutdown] close store: %v", err)
			}
			if smokeArgs.Enabled {
				if err := smokeHome.Cleanup(); err != nil {
					log.Printf("[smoke] cleanup data directory: %v", err)
				}
			}
		})
	}
	app.OnShutdown(cleanup)

	if smokeArgs.Enabled {
		go runSmoke(smokeResults, desktop.SmokeTimeout, smokeExitCode.Store, app.Quit)
	}

	if err := app.Run(); err != nil {
		cleanup()
		log.Fatal(err)
	}
}

// runSmoke waits for the page-driven smoke result (or its timeout), prints the outcome and quits
// the shell. PostShutdown turns a recorded failure into a non-zero process exit code after the
// normal cleanup has closed the store and removed the throwaway profile.
func runSmoke(
	results <-chan desktop.SmokeOutcome,
	timeout time.Duration,
	setExitCode func(int32),
	quit func(),
) {
	var outcome desktop.SmokeOutcome
	select {
	case outcome = <-results:
	case <-time.After(timeout):
		outcome = desktop.SmokeOutcome{
			OK:      false,
			Stage:   "timeout",
			Message: fmt.Sprintf("smoke did not finish within %s", timeout),
		}
	}

	if outcome.OK {
		fmt.Printf("[smoke] PASS version=%s stages=%s message=%s details=%v\n",
			desktop.AppVersion, strings.Join(outcome.Stages, ","), outcome.Message, outcome.Details)
		setExitCode(0)
		quit()

		return
	}

	setExitCode(1)
	fmt.Fprintf(os.Stderr, "[smoke] FAIL stage=%s message=%s stages=%s\n",
		outcome.Stage, outcome.Message, strings.Join(outcome.Stages, ","))
	quit()
}
