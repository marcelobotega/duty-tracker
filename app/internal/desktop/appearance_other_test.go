//go:build !darwin || !cgo || purego

package desktop

import "testing"

func TestApplyAppAppearanceIsANoopOutsideMacOS(t *testing.T) {
	applyAppAppearance(ThemeSystem)
}
