package desktop

import (
	"bytes"
	"image/png"
	"testing"
)

func decodeTrayPNG(t *testing.T, data []byte) (width, height int, alphaAt func(x, y int) uint8, coloured int) {
	t.Helper()
	image, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("decode tray PNG: %v", err)
	}
	bounds := image.Bounds()
	width, height = bounds.Dx(), bounds.Dy()
	alphaAt = func(x, y int) uint8 {
		if x < 0 || y < 0 || x >= width || y >= height {
			return 0
		}
		_, _, _, alpha := image.At(x, y).RGBA()
		return uint8(alpha >> 8)
	}
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			r, g, b, a := image.At(x, y).RGBA()
			if a > 0 && (r != 0 || g != 0 || b != 0) {
				coloured++
			}
		}
	}

	return width, height, alphaAt, coloured
}

func TestTrayTemplateIconShipsBothScales(t *testing.T) {
	width, height, _, _ := decodeTrayPNG(t, TrayIconPNG())
	if width != 16 || height != 16 {
		t.Fatalf("1x tray icon = %dx%d, want 16x16", width, height)
	}
	width, height, _, _ = decodeTrayPNG(t, TrayIconRetinaPNG())
	if width != 32 || height != 32 {
		t.Fatalf("@2x tray icon = %dx%d, want 32x32", width, height)
	}
}

func TestTrayTemplateIconIsAlphaOnly(t *testing.T) {
	_, _, alphaAt, coloured := decodeTrayPNG(t, TrayIconPNG())
	if coloured != 0 {
		t.Fatalf("template icon has %d coloured pixels, want none", coloured)
	}
	hasClear, hasInked := false, false
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			switch alphaAt(x, y) {
			case 0:
				hasClear = true
			case 255:
				hasInked = true
			}
		}
	}
	if !hasClear || !hasInked {
		t.Fatalf("template icon alpha range missing: clear=%v inked=%v", hasClear, hasInked)
	}
}

func TestTrayUpdateTemplateIconShipsBothScalesAndIsAlphaOnly(t *testing.T) {
	width, height, _, coloured := decodeTrayPNG(t, TrayUpdateIconPNG())
	if width != 16 || height != 16 || coloured != 0 {
		t.Fatalf("1x update icon = %dx%d with %d coloured pixels, want 16x16 alpha-only", width, height, coloured)
	}
	width, height, _, coloured = decodeTrayPNG(t, TrayUpdateIconRetinaPNG())
	if width != 32 || height != 32 || coloured != 0 {
		t.Fatalf("@2x update icon = %dx%d with %d coloured pixels, want 32x32 alpha-only", width, height, coloured)
	}
	if bytes.Equal(TrayUpdateIconPNG(), TrayIconPNG()) {
		t.Fatal("update icon is identical to the plain icon")
	}
}

func TestTrayUpdateTemplateIconDrawsTheCornerDot(t *testing.T) {
	_, _, alphaAt, _ := decodeTrayPNG(t, TrayUpdateIconRetinaPNG())
	if got := alphaAt(26, 26); got != 255 {
		t.Fatalf("alpha at the update dot centre = %d, want 255", got)
	}
	if got := alphaAt(16, 16); got != 0 {
		t.Fatalf("alpha at the icon centre = %d, want 0", got)
	}
}

func TestTrayTemplateIconDrawsTheTwoOClockHand(t *testing.T) {
	_, _, alphaAt, _ := decodeTrayPNG(t, TrayIconRetinaPNG())
	if got := alphaAt(20, 14); got != 255 {
		t.Fatalf("alpha on the 2 o'clock hand cap = %d, want 255", got)
	}
	if got := alphaAt(16, 11); got != 0 {
		t.Fatalf("alpha where the old 12 o'clock hand was = %d, want 0", got)
	}
	if got := alphaAt(21, 18); got != 0 {
		t.Fatalf("alpha where the old 4 o'clock hand was = %d, want 0", got)
	}
}
