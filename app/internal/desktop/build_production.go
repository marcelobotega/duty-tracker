//go:build production

package desktop

// DevServerURLForBuild is empty in production builds: the embedded renderer is served from
// wails://localhost and no dev proxy exists.
func DevServerURLForBuild() string {
	return ""
}
