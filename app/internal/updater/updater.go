// Package updater holds the pure updater policy shared by the shell wiring: the manifest
// endpoint, the embedded trust root, and the one-time cleanup of the obsolete Electron updater
// cache. Signature verification, version ordering and the swap stay in Wails' own updater; nothing
// here imports the Wails packages or the application shell.
package updater

import (
	_ "embed"
	"errors"
	"os"
	"path/filepath"
)

// ManifestURL is the pure Wails Update Manifest published with every release. The package task
// replaces it with the repository variable WAILS_STATIC_MANIFEST_URL when that is set, as the
// fallback for an endpoint that drops the updater's query parameters.
var ManifestURL = "https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json"

// CacheBundleID is the bundle identifier shared with the installed app. macOS names the
// per-bundle cache directory after it.
const CacheBundleID = "com.marcelorodrigo.dutytracker"

const electronUpdaterDirectory = "updater"

// updaterPublicKey is the PKIX PEM public key generated once with `wails3 updater genkey`. The
// matching private key is a release secret outside the repository.
//
//go:embed updater.pub.pem
var updaterPublicKey []byte

// PublicKey returns the compiled-in trust root as PKIX PEM bytes for updater.Config.PublicKey.
func PublicKey() []byte {
	return append([]byte(nil), updaterPublicKey...)
}

// CleanupObsoleteElectronUpdater removes the old Electron pending-update cache under the
// bundle-id cache directory. It deletes only the updater/ subtree and leaves every sibling cache
// (including WKWebView's) untouched. Running it on later launches is a no-op.
func CleanupObsoleteElectronUpdater(cacheHome string) error {
	if cacheHome == "" {
		return errors.New("updater: cache home is empty")
	}

	obsolete := filepath.Join(cacheHome, CacheBundleID, electronUpdaterDirectory)

	return os.RemoveAll(obsolete)
}
