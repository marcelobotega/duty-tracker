package desktop

import (
	"net/url"
	"path"
	"strings"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// The Wails page origin is wails://localhost in production and wails://localhost:5173 in the
// fixed-port development loop (#741, #740).
const (
	ProductionOrigin   = "wails://localhost"
	DevOrigin          = "wails://localhost:5173"
	PinnedDevServerURL = "http://localhost:5173"
)

// ContentSecurityPolicyHeader is the response header every asset-server response carries.
const ContentSecurityPolicyHeader = "Content-Security-Policy"

// ExternalURLRefusalMessage is the VALIDATION_FAILED field message external:open reports when the
// URL is outside the https/http/mailto allowlist.
const ExternalURLRefusalMessage = "Only https, http and mailto URLs can be opened."

// RequestTarget is the path and query of a request for the app's own Wails origin.
type RequestTarget struct {
	Pathname string
	Search   string
}

// InternalOrigin maps the configured dev-server URL to the page origin Wails gives that mode.
func InternalOrigin(devServerURL string) string {
	if devServerURL == "" {
		return ProductionOrigin
	}

	parsed, err := url.Parse(devServerURL)
	if err != nil || parsed.Host == "" {
		return ProductionOrigin
	}

	return "wails://" + parsed.Host
}

// AppRequestTarget returns the path and query of a request for the app's own Wails origin. It is
// the Go port of the Electron handler's appRequestTarget: another scheme or host (including a
// look-alike host) has no target, and only the path and query are ever handed to the asset
// handler or the dev proxy.
func AppRequestTarget(requestURL, origin string) (RequestTarget, bool) {
	requested, err := url.Parse(requestURL)
	if err != nil || requested.User != nil {
		return RequestTarget{}, false
	}

	allowed, err := url.Parse(origin)
	if err != nil {
		return RequestTarget{}, false
	}
	if !strings.EqualFold(requested.Scheme, allowed.Scheme) ||
		!strings.EqualFold(requested.Host, allowed.Host) ||
		allowed.Scheme == "" || allowed.Host == "" {
		return RequestTarget{}, false
	}

	search := ""
	if requested.RawQuery != "" {
		search = "?" + requested.RawQuery
	}

	return RequestTarget{Pathname: requested.EscapedPath(), Search: search}, true
}

// AppPathFor maps a request pathname to a file path inside the renderer root, or false when the
// path leaves it. The pathname is percent-decoded once, root requests map to index.html, and the
// cleaned path must still sit inside rendererRoot; `..` and its encoded forms are refused.
func AppPathFor(rendererRoot, pathname string) (string, bool) {
	decoded, err := url.PathUnescape(pathname)
	if err != nil {
		return "", false
	}

	relative := decoded
	if strings.HasSuffix(relative, "/") {
		relative += "index.html"
	}

	root := path.Clean(rendererRoot)
	resolved := path.Clean(path.Join(root, "."+relative))
	if root == "." {
		if resolved == ".." || strings.HasPrefix(resolved, "../") || path.IsAbs(resolved) {
			return "", false
		}

		return resolved, true
	}
	if resolved != root && !strings.HasPrefix(resolved, root+"/") {
		return "", false
	}

	return resolved, true
}

// ContentSecurityPolicy is the policy string from protocol-rules.ts delivered on every response.
// Development adds the pinned Vite HMR WebSocket origin to connect-src; production omits it.
// Vue's :style/v-show bindings need inline style attributes, so style-src keeps 'unsafe-inline';
// script-src never allows inline or eval.
func ContentSecurityPolicy(devServerURL string) string {
	connectSources := []string{"'self'"}
	if devServerURL != "" {
		if wsOrigin, ok := webSocketOrigin(devServerURL); ok {
			connectSources = append(connectSources, wsOrigin)
		}
	}

	return strings.Join([]string{
		"default-src 'self'",
		"script-src 'self'",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data:",
		"font-src 'self' data:",
		"connect-src " + strings.Join(connectSources, " "),
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	}, "; ")
}

// websocketOrigin derives the WebSocket origin of a dev server URL: http -> ws, https -> wss.
func webSocketOrigin(devServerURL string) (string, bool) {
	parsed, err := url.Parse(devServerURL)
	if err != nil || parsed.Host == "" {
		return "", false
	}

	scheme := "ws"
	if parsed.Scheme == "https" {
		scheme = "wss"
	}

	return scheme + "://" + parsed.Host, true
}

// DevServerRequestURL builds the URL for a request forwarded to the configured dev server. The
// scheme and host are fixed to devServerURL and the path/query are assigned as raw request parts,
// so a path beginning with `//`, a backslash or percent-encoded slashes cannot steer the proxy to
// another origin. It mirrors devServerRequestUrl from protocol-rules.ts.
func DevServerRequestURL(devServerURL, pathname, search string) (*url.URL, bool) {
	base, err := url.Parse(devServerURL)
	if err != nil || base.Host == "" || base.User != nil {
		return nil, false
	}
	if base.Scheme != "http" && base.Scheme != "https" {
		return nil, false
	}

	escaped := pathname
	if escaped == "" {
		escaped = "/"
	}
	if !strings.HasPrefix(escaped, "/") {
		escaped = "/" + escaped
	}

	decoded, err := url.PathUnescape(escaped)
	if err != nil {
		return nil, false
	}

	target := &url.URL{
		Scheme:   base.Scheme,
		Host:     base.Host,
		Path:     decoded,
		RawQuery: strings.TrimPrefix(search, "?"),
	}
	if target.EscapedPath() != escaped {
		target.RawPath = escaped
	}
	if !sameOrigin(target, base) {
		return nil, false
	}

	return target, true
}

func sameOrigin(left, right *url.URL) bool {
	return left != nil && right != nil &&
		strings.EqualFold(left.Scheme, right.Scheme) &&
		strings.EqualFold(left.Host, right.Host)
}

// IsInternalURL reports whether url stays on origin. It is the Go port of isInternalUrl from
// navigation-policy.ts and accepts both the production and pinned dev origins as data.
//
// Threat-model note (#741, #768): Wails v3.1.x on macOS installs no
// decidePolicyForNavigationAction delegate and its load events cannot veto a load, so same-frame
// navigation away from the wails:// origin is neither prevented nor observed. This rule is kept
// as pure policy data ready for a future upstream navigation hook; no renderer interception is
// added as a security boundary. Containment relies on the CSP above and on the renderer rendering
// only app-owned templates with no untrusted or remote content. Every external browser open goes
// through external:open and the https/http/mailto allowlist below.
func IsInternalURL(candidate, origin string) bool {
	requested, err := url.Parse(candidate)
	if err != nil {
		return false
	}

	allowed, err := url.Parse(origin)
	if err != nil || allowed.Scheme == "" || allowed.Host == "" {
		return false
	}

	return strings.EqualFold(requested.Scheme, allowed.Scheme) &&
		strings.EqualFold(requested.Host, allowed.Host)
}

// ExternalURLFor returns the URL to hand to the default browser or mail client, or false when its
// scheme is not https, http or mailto. Every external browser open goes through this allowlist;
// javascript:, file:, app:// and malformed URLs are dropped.
func ExternalURLFor(candidate string) (string, bool) {
	parsed, err := url.Parse(candidate)
	if err != nil {
		return "", false
	}

	switch parsed.Scheme {
	case "https", "http":
		if parsed.Host == "" {
			return "", false
		}
	case "mailto":
		if parsed.Opaque == "" && parsed.Path == "" {
			return "", false
		}
	default:
		return "", false
	}

	parsed.Fragment = ""
	return parsed.String(), true
}

// WindowPermissions is the main window's deny map: all five Wails permission types are denied.
// Camera and microphone are enforced by the framework's macOS media-capture delegate. The other
// three are denied by WebKit defaults without prompting: geolocation's permissions.query
// misleadingly reports "prompt" while getCurrentPosition fails at once, Notification.permission
// stays "default" while requestPermission returns "denied", and clipboard reads reject with
// NotAllowedError. Production Info.plist carries no camera/microphone/location usage strings so
// navigator.mediaDevices is never exposed.
func WindowPermissions() map[application.PermissionType]application.Permission {
	return map[application.PermissionType]application.Permission{
		application.PermissionCamera:        application.PermissionDeny,
		application.PermissionMicrophone:    application.PermissionDeny,
		application.PermissionGeolocation:   application.PermissionDeny,
		application.PermissionNotifications: application.PermissionDeny,
		application.PermissionClipboardRead: application.PermissionDeny,
	}
}

// invalidExternalURLError is the VALIDATION_FAILED refusal external:open returns outside the
// allowlist, with the field path a form can read.
func invalidExternalURLError() *domain.AppError {
	return &domain.AppError{
		Code:    "VALIDATION_FAILED",
		Message: domain.ValidationFailedMessage,
		Details: []domain.FieldIssue{{Field: "url", Message: ExternalURLRefusalMessage}},
	}
}
