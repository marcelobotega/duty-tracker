//go:build !darwin || !cgo || purego

package desktop

// applyAppAppearance is a no-op outside the macOS cgo build (and in the experimental purego
// build, whose AppKit access is out of scope). The non-macOS build keeps the rest of the module
// testable on Ubuntu.
func applyAppAppearance(ThemePreference) {
	// No-op outside the macOS cgo build.
}
