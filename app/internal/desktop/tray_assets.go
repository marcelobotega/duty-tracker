package desktop

import _ "embed"

// The menu-bar template icon (#506, #508): pure-alpha PNGs embedded in the binary, so a packaged
// app never reads them from a path beside the bundle. The @2x partner is kept for parity with the
// icon script and checked by the asset test; Wails' SetTemplateIcon takes one image.
//
//go:embed assets/tray/dutyTemplate.png
var trayIconPNG []byte

//go:embed assets/tray/dutyTemplate@2x.png
var trayIconRetinaPNG []byte

// The update-ready badge variant: the same clock glyph with a corner dot. It stays a monochrome
// template image so macOS paints it in the menu-bar's own colour in both schemes.
//
//go:embed assets/tray/dutyUpdateTemplate.png
var trayUpdateIconPNG []byte

//go:embed assets/tray/dutyUpdateTemplate@2x.png
var trayUpdateIconRetinaPNG []byte

// TrayIconPNG returns the 16x16 template icon macOS paints in the menu-bar's own colour.
func TrayIconPNG() []byte { return append([]byte(nil), trayIconPNG...) }

// TrayIconRetinaPNG returns the 32x32 @2x partner of the template icon.
func TrayIconRetinaPNG() []byte { return append([]byte(nil), trayIconRetinaPNG...) }

// TrayUpdateIconPNG returns the 16x16 badge variant shown while an update is ready to apply.
func TrayUpdateIconPNG() []byte { return append([]byte(nil), trayUpdateIconPNG...) }

// TrayUpdateIconRetinaPNG returns the 32x32 @2x partner of the badge variant.
func TrayUpdateIconRetinaPNG() []byte { return append([]byte(nil), trayUpdateIconRetinaPNG...) }
