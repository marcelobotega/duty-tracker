//go:build !production

package desktop

import "os"

// DevServerURLForBuild returns the one pinned development proxy origin when the Wails dev
// launcher configured a frontend dev server. The environment value is only a dev-mode switch:
// the origin itself is fixed to PinnedDevServerURL so a request cannot steer the proxy.
func DevServerURLForBuild() string {
	if os.Getenv("FRONTEND_DEVSERVER_URL") == "" {
		return ""
	}

	return PinnedDevServerURL
}
