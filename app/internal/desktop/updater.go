package desktop

import (
	"errors"

	internalupdater "github.com/marcelorodrigo/duty-tracker/app/internal/updater"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/endpoint"
)

// AppVersion is the running release version passed to the updater. app/frontend/package.json is
// the sole version source: the package task injects it with -ldflags -X and syncs Info.plist
// (#739, #771). Direct `go build`/`go test` binaries keep this dev fallback.
var AppVersion = "0.0.0-dev"

// UpdaterOptions configures the Wails updater adapter. The zero ManifestURL and PublicKey use the
// compiled-in endpoint and key; tests may override them.
type UpdaterOptions struct {
	CurrentVersion string
	ManifestURL    string
	PublicKey      []byte
	Window         updater.WindowOption
}

// NewUpdaterConfig builds the Wails updater configuration: the endpoint provider against the pure
// Wails Update Manifest, the embedded public key as the fail-closed trust root, and the framework's
// built-in update window. No periodic check interval is configured (#738).
func NewUpdaterConfig(options UpdaterOptions) (updater.Config, error) {
	if options.CurrentVersion == "" {
		return updater.Config{}, errors.New("desktop: updater CurrentVersion is required")
	}
	manifestURL := options.ManifestURL
	if manifestURL == "" {
		manifestURL = internalupdater.ManifestURL
	}
	provider, err := endpoint.New(endpoint.Config{URL: manifestURL})
	if err != nil {
		return updater.Config{}, err
	}
	publicKey := options.PublicKey
	if len(publicKey) == 0 {
		publicKey = internalupdater.PublicKey()
	}
	window := options.Window
	if window == nil {
		window = &updater.BuiltinWindow{}
	}

	return updater.Config{
		CurrentVersion: options.CurrentVersion,
		Providers:      []updater.Provider{provider},
		PublicKey:      publicKey,
		Window:         window,
	}, nil
}

// ConfigureUpdater initializes the app's Wails updater with the endpoint provider and embedded key.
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
