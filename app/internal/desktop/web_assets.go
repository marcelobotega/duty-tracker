package desktop

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// WebAssetsOptions configures the Wails asset handler and its outermost CSP middleware. FS is the
// embedded renderer filesystem; RendererRoot is the directory inside FS that is the bundle root.
// DevServerURL is empty in production and the one pinned dev-server origin in development.
type WebAssetsOptions struct {
	FS           fs.FS
	RendererRoot string
	DevServerURL string
	Transport    http.RoundTripper
}

// WebAssets owns the CSP policy and the asset request chain: request-target origin check, renderer
// path containment and the fixed-origin dev proxy. It is the app-owned replacement for the
// Electron protocol handler's containment rules (#741, #768).
type WebAssets struct {
	options   WebAssetsOptions
	policy    string
	origin    string
	transport http.RoundTripper
}

// NewWebAssets validates the configuration and builds the handler/middleware pair.
func NewWebAssets(options WebAssetsOptions) (*WebAssets, error) {
	if options.FS == nil {
		return nil, errors.New("desktop: renderer asset filesystem is required")
	}
	if options.RendererRoot == "" {
		options.RendererRoot = "."
	}
	if options.DevServerURL != "" {
		if _, ok := DevServerRequestURL(options.DevServerURL, "/", ""); !ok {
			return nil, errors.New("desktop: invalid dev server URL")
		}
	}
	transport := options.Transport
	if transport == nil {
		transport = http.DefaultTransport
	}

	return &WebAssets{
		options:   options,
		policy:    ContentSecurityPolicy(options.DevServerURL),
		origin:    InternalOrigin(options.DevServerURL),
		transport: transport,
	}, nil
}

// InternalOrigin is the page origin this handler accepts (production wails://localhost, dev
// wails://localhost:5173).
func (a *WebAssets) InternalOrigin() string { return a.origin }

// ContentSecurityPolicy is the policy string the middleware attaches.
func (a *WebAssets) ContentSecurityPolicy() string { return a.policy }

// Middleware wraps the entire asset server chain outermost, including Wails' runtime routes,
// missing paths and the dev-proxy responses.
func (a *WebAssets) Middleware() application.Middleware {
	return CSPMiddleware(a.policy)
}

// Handler serves the embedded renderer (production) or proxies to the configured dev-server
// origin (development) after origin and containment checks.
func (a *WebAssets) Handler() http.Handler {
	return http.HandlerFunc(a.serveHTTP)
}

// AssetOptions is the Wails AssetOptions pair for application.Options.
func (a *WebAssets) AssetOptions() application.AssetOptions {
	return application.AssetOptions{
		Handler:    a.Handler(),
		Middleware: a.Middleware(),
	}
}

// CSPMiddleware sets Content-Security-Policy before calling the next handler, so every response
// — 200, 404, runtime.js and dev proxy alike — carries the policy.
func CSPMiddleware(policy string) application.Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set(ContentSecurityPolicyHeader, policy)
			next.ServeHTTP(w, r)
		})
	}
}

func (a *WebAssets) serveHTTP(w http.ResponseWriter, r *http.Request) {
	target, ok := AppRequestTarget(requestURL(r), a.origin)
	if !ok {
		writeNotFound(w)
		return
	}

	if a.options.DevServerURL != "" {
		a.serveDevProxy(w, r, target)
		return
	}

	file, ok := AppPathFor(a.options.RendererRoot, target.Pathname)
	if !ok {
		writeNotFound(w)
		return
	}
	a.serveFile(w, r, file)
}

func requestURL(r *http.Request) string {
	if r.URL != nil && r.URL.IsAbs() {
		copied := *r.URL
		copied.Fragment = ""

		return copied.String()
	}

	uri := r.RequestURI
	if uri == "" && r.URL != nil {
		uri = r.URL.RequestURI()
	}

	return "wails://" + r.Host + uri
}

func (a *WebAssets) serveFile(w http.ResponseWriter, r *http.Request, name string) {
	file, err := a.options.FS.Open(name)
	if err != nil {
		writeNotFound(w)

		return
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil || info.IsDir() {
		writeNotFound(w)

		return
	}

	if seeker, ok := file.(io.ReadSeeker); ok {
		http.ServeContent(w, r, info.Name(), info.ModTime(), seeker)
		return
	}

	contents, err := io.ReadAll(file)
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, info.Name(), info.ModTime(), bytes.NewReader(contents))
}

func (a *WebAssets) serveDevProxy(w http.ResponseWriter, r *http.Request, target RequestTarget) {
	upstreamURL, ok := DevServerRequestURL(a.options.DevServerURL, target.Pathname, target.Search)
	if !ok {
		writeNotFound(w)
		return
	}

	outgoing := r.Clone(r.Context())
	outgoing.URL = upstreamURL
	outgoing.Host = upstreamURL.Host
	outgoing.RequestURI = ""
	outgoing.Header = r.Header.Clone()
	outgoing.Header.Del("Content-Security-Policy")

	response, err := a.transport.RoundTrip(outgoing)
	if err != nil {
		http.Error(w, "Bad Gateway", http.StatusBadGateway)
		return
	}
	defer func() { _ = response.Body.Close() }()

	copyProxyHeaders(w.Header(), response.Header)
	w.WriteHeader(response.StatusCode)
	_, _ = io.Copy(w, response.Body)
}

func copyProxyHeaders(destination, source http.Header) {
	for key, values := range source {
		switch {
		case strings.EqualFold(key, ContentSecurityPolicyHeader):
			continue
		case isHopByHopHeader(key):
			continue
		}
		destination.Del(key)
		for _, value := range values {
			destination.Add(key, value)
		}
	}
}

func isHopByHopHeader(key string) bool {
	switch strings.ToLower(key) {
	case "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
		"te", "trailer", "transfer-encoding", "upgrade":
		return true
	default:
		return false
	}
}

func writeNotFound(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte("Not found"))
}
