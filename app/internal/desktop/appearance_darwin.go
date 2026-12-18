//go:build darwin && cgo && !purego

package desktop

/*
#cgo CFLAGS: -mmacosx-version-min=12.0 -x objective-c
#cgo LDFLAGS: -framework Cocoa -mmacosx-version-min=12.0

#import <Cocoa/Cocoa.h>
#import <stdlib.h>
#import <string.h>

static void dutySetAppAppearance(const char* name) {
    NSString* appearanceName = nil;
    if (name != NULL && strlen(name) > 0) {
        appearanceName = [NSString stringWithUTF8String:name];
    }
    void (^apply)(void) = ^{
        @autoreleasepool {
            NSAppearance* appearance = nil;
            if (appearanceName != nil) {
                appearance = [NSAppearance appearanceNamed:appearanceName];
            }
            [NSApp setAppearance:appearance];
        }
    };
    if ([NSThread isMainThread]) {
        apply();
    } else {
        dispatch_sync(dispatch_get_main_queue(), apply);
    }
}
*/
import "C"

import "unsafe"

// applyAppAppearance is the macOS-only AppKit bridge (#742). It sets NSApp's appearance to the
// standard Aqua or DarkAqua appearance, or nil for the system appearance. The Chromium/WebKit
// page follows the window appearance through prefers-color-scheme; no window recreation is needed.
func applyAppAppearance(preference ThemePreference) {
	name := AppearanceName(preference)
	cName := C.CString(name)
	defer C.free(unsafe.Pointer(cName))

	C.dutySetAppAppearance(cName)
}
