package desktop

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
)

func testRendererFS() fstest.MapFS {
	return fstest.MapFS{
		"renderer/index.html":       {Data: []byte("<!doctype html><title>Duty Tracker</title>")},
		"renderer/assets/main.js":   {Data: []byte("console.log('bundle')")},
		"renderer/assets/index.css": {Data: []byte("body { color: red; }")},
	}
}

func newProductionAssets(t *testing.T) *WebAssets {
	t.Helper()
	assets, err := NewWebAssets(WebAssetsOptions{
		FS:           testRendererFS(),
		RendererRoot: "renderer",
	})
	if err != nil {
		t.Fatal(err)
	}

	return assets
}

func serve(t *testing.T, handler http.Handler, requestURL string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, requestURL, nil)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)

	return recorder
}

func TestWebAssetsProductionServesContainedBundleWithCSP(t *testing.T) {
	assets := newProductionAssets(t)
	handler := assets.Middleware()(assets.Handler())
	policy := ContentSecurityPolicy("")

	t.Run("serves index on the root", func(t *testing.T) {
		assertRootIndex(t, handler, policy)
	})
	t.Run("serves a hashed asset with CSP", func(t *testing.T) {
		assertHashedAsset(t, handler, policy)
	})
	t.Run("wraps missing paths with 404 and CSP", func(t *testing.T) {
		assertMissingAsset(t, handler, policy)
	})
	t.Run("refuses traversal paths and wrong origins with 404 and CSP", func(t *testing.T) {
		assertTraversalRefused(t, handler, policy)
	})
}

func assertRootIndex(t *testing.T, handler http.Handler, policy string) {
	t.Helper()
	response := serve(t, handler, "wails://localhost/")
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "Duty Tracker") {
		t.Fatalf("root response = %d %q", response.Code, response.Body.String())
	}
	if got := response.Header().Get(ContentSecurityPolicyHeader); got != policy {
		t.Errorf("root CSP = %q, want %q", got, policy)
	}
}

func assertHashedAsset(t *testing.T, handler http.Handler, policy string) {
	t.Helper()
	response := serve(t, handler, "wails://localhost/assets/main.js?v=1")
	if response.Code != http.StatusOK || response.Body.String() != "console.log('bundle')" {
		t.Fatalf("asset response = %d %q", response.Code, response.Body.String())
	}
	if got := response.Header().Get(ContentSecurityPolicyHeader); got != policy {
		t.Errorf("asset CSP = %q, want %q", got, policy)
	}
}

func assertMissingAsset(t *testing.T, handler http.Handler, policy string) {
	t.Helper()
	response := serve(t, handler, "wails://localhost/assets/missing.js")
	if response.Code != http.StatusNotFound {
		t.Fatalf("missing asset status = %d, want 404", response.Code)
	}
	if got := response.Header().Get(ContentSecurityPolicyHeader); got != policy {
		t.Errorf("404 CSP = %q, want %q", got, policy)
	}
}

func assertTraversalRefused(t *testing.T, handler http.Handler, policy string) {
	t.Helper()

	for _, requestURL := range []string{
		"wails://localhost/%2e%2e/%2e%2e/etc/passwd",
		"wails://localhost/assets/%2e%2e/%2e%2e/secret",
		"https://evil.example/assets/main.js",
		"wails://localhost.evil.example/secret",
	} {
		response := serve(t, handler, requestURL)
		if response.Code != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404", requestURL, response.Code)
		}
		if got := response.Header().Get(ContentSecurityPolicyHeader); got != policy {
			t.Errorf("%s CSP = %q, want %q", requestURL, got, policy)
		}
		if strings.Contains(response.Body.String(), "console.log") {
			t.Errorf("%s served a bundle asset", requestURL)
		}
	}
}

func TestCSPMiddlewareWrapsTheWholeAssetChain(t *testing.T) {
	policy := ContentSecurityPolicy(PinnedDevServerURL)
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/wails/runtime.js" {
			w.Header().Set("Content-Type", "application/javascript")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("runtime"))

			return
		}
		http.NotFound(w, r)
	})
	handler := CSPMiddleware(policy)(next)

	runtime := serve(t, handler, "wails://localhost/wails/runtime.js")
	if runtime.Code != http.StatusOK || runtime.Header().Get(ContentSecurityPolicyHeader) != policy {
		t.Fatalf("runtime response = %d CSP %q", runtime.Code, runtime.Header().Get(ContentSecurityPolicyHeader))
	}

	missing := serve(t, handler, "wails://localhost/missing")
	if missing.Code != http.StatusNotFound || missing.Header().Get(ContentSecurityPolicyHeader) != policy {
		t.Fatalf("missing response = %d CSP %q", missing.Code, missing.Header().Get(ContentSecurityPolicyHeader))
	}
}

func TestWebAssetsDevProxyPinsTheConfiguredOriginAndWrapsCSP(t *testing.T) {
	var requestedHost, requestedURI string
	dev := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestedHost = r.Host
		requestedURI = r.RequestURI
		if r.URL.Path == "/missing.js" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set(ContentSecurityPolicyHeader, "default-src *")
		w.Header().Set("Content-Type", "application/javascript")
		_, _ = io.WriteString(w, "vite asset")
	}))
	defer dev.Close()

	parsed, err := url.Parse(dev.URL)
	if err != nil {
		t.Fatal(err)
	}
	origin := "wails://" + parsed.Host
	assets, err := NewWebAssets(WebAssetsOptions{
		FS:           testRendererFS(),
		RendererRoot: "renderer",
		DevServerURL: dev.URL,
	})
	if err != nil {
		t.Fatal(err)
	}
	handler := assets.Middleware()(assets.Handler())
	policy := ContentSecurityPolicy(dev.URL)

	response := serve(t, handler, origin+"/assets/main.js?v=1")
	if response.Code != http.StatusOK || response.Body.String() != "vite asset" {
		t.Fatalf("dev response = %d %q", response.Code, response.Body.String())
	}
	if requestedHost != parsed.Host || requestedURI != "/assets/main.js?v=1" {
		t.Fatalf("dev proxy requested host=%q uri=%q, want %q /assets/main.js?v=1", requestedHost, requestedURI, parsed.Host)
	}
	if got := response.Header().Get(ContentSecurityPolicyHeader); got != policy {
		t.Errorf("dev CSP = %q, want app policy %q, not the dev server's header", got, policy)
	}

	// A protocol-relative-looking path cannot steer the proxy to another origin.
	response = serve(t, handler, origin+"//evil.example/x")
	if response.Code != http.StatusOK {
		t.Fatalf("protocol-relative path status = %d", response.Code)
	}
	if requestedHost != parsed.Host || !strings.HasPrefix(requestedURI, "//evil.example/x") {
		t.Fatalf("steered proxy host=%q uri=%q, want fixed host %q", requestedHost, requestedURI, parsed.Host)
	}

	missing := serve(t, handler, origin+"/missing.js")
	if missing.Code != http.StatusNotFound {
		t.Fatalf("dev missing status = %d, want 404", missing.Code)
	}
	if got := missing.Header().Get(ContentSecurityPolicyHeader); got != policy {
		t.Errorf("dev 404 CSP = %q, want %q", got, policy)
	}
}

func TestNewWebAssetsRequiresFilesystem(t *testing.T) {
	if _, err := NewWebAssets(WebAssetsOptions{}); err == nil {
		t.Fatal("NewWebAssets accepted a nil filesystem")
	}
}
