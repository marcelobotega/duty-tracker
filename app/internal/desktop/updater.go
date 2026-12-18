package desktop

import (
	"context"
	"errors"
	"io"

	internalupdater "github.com/marcelorodrigo/duty-tracker/app/internal/updater"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/endpoint"
)

// AppVersion is the running release version passed to the updater. app/frontend/package.json is
// the sole version source: the package task injects it with -ldflags -X and syncs Info.plist
// (#739, #771). Direct `go build`/`go test` binaries keep this dev fallback.
var AppVersion = "0.0.0-dev"

// UpdaterOptions configures the Wails updater adapter. The zero ManifestURL and PublicKey use the
// compiled-in endpoint and key; tests may override them. Offline replaces the endpoint provider
// with one that confirms "no update" without any network request: development and smoke builds
// must never touch the published manifest URL.
type UpdaterOptions struct {
	CurrentVersion string
	ManifestURL    string
	PublicKey      []byte
	Offline        bool
}

// offlineProvider is the development/smoke provider: it answers "up to date" and refuses to
// download, so the manual check flow works without a request to the release endpoint.
type offlineProvider struct{}

func (offlineProvider) Name() string { return "offline" }

func (offlineProvider) Check(context.Context, updater.CheckRequest) (*updater.Release, error) {
	return nil, nil
}

func (offlineProvider) Download(context.Context, *updater.Release, io.Writer, func(int64, int64)) error {
	return errors.New("desktop: updater is offline")
}

// NewUpdaterConfig builds the Wails updater configuration: the endpoint provider against the pure
// Wails Update Manifest, the embedded public key as the fail-closed trust root, and no framework
// window — the renderer's Updates pane and the toast are the only update UI. No framework
// CheckInterval is configured; UpdatesController owns launch, hourly, toggle and setup gating.
func NewUpdaterConfig(options UpdaterOptions) (updater.Config, error) {
	if options.CurrentVersion == "" {
		return updater.Config{}, errors.New("desktop: updater CurrentVersion is required")
	}

	var provider updater.Provider
	if options.Offline {
		provider = offlineProvider{}
	} else {
		manifestURL := options.ManifestURL
		if manifestURL == "" {
			manifestURL = internalupdater.ManifestURL
		}
		endpointProvider, err := endpoint.New(endpoint.Config{URL: manifestURL})
		if err != nil {
			return updater.Config{}, err
		}
		provider = endpointProvider
	}
	publicKey := options.PublicKey
	if len(publicKey) == 0 {
		publicKey = internalupdater.PublicKey()
	}

	return updater.Config{
		CurrentVersion: options.CurrentVersion,
		Providers:      []updater.Provider{provider},
		PublicKey:      publicKey,
		Window:         updater.WindowNone,
	}, nil
}

// ConfigureUpdater initializes the app's Wails updater with the provider and embedded key.
func ConfigureUpdater(target *updater.Updater, options UpdaterOptions) error {
	if target == nil {
		return errors.New("desktop: updater is nil")
	}
	config, err := NewUpdaterConfig(options)
	if err != nil {
		return err
	}

	return target.Init(config)
}
