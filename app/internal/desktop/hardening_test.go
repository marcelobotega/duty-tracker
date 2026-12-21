package desktop

import "testing"

func TestContentSecurityPolicy(t *testing.T) {
	t.Run("production locks the renderer to its own origin and adds no dev server", func(t *testing.T) {
		policy := ContentSecurityPolicy("")

		want := "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
			"img-src 'self' data:; font-src 'self' data:; connect-src 'self'; " +
			"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
		if policy != want {
			t.Fatalf("production CSP = %q, want %q", policy, want)
		}
	})

	t.Run("development allows only the pinned Vite HMR socket", func(t *testing.T) {
		policy := ContentSecurityPolicy(PinnedDevServerURL)

		if !contains(policy, "connect-src 'self' ws://localhost:5173") {
			t.Errorf("dev CSP = %q, want ws://localhost:5173 in connect-src", policy)
		}
		if !contains(policy, "script-src 'self'") {
			t.Errorf("dev CSP = %q, want script-src 'self'", policy)
		}
		if contains(policy, "'unsafe-eval'") {
			t.Errorf("dev CSP = %q, must not allow unsafe-eval", policy)
		}
	})

	t.Run("https dev server maps to wss", func(t *testing.T) {
		if policy := ContentSecurityPolicy("https://localhost:5173/"); !contains(policy, "connect-src 'self' wss://localhost:5173") {
			t.Fatalf("https dev CSP = %q, want wss origin", policy)
		}
	})
}

func TestAppRequestTarget(t *testing.T) {
	cases := []struct {
		name       string
		requestURL string
		origin     string
		want       RequestTarget
		ok         bool
	}{
		{
			name:       "hands on only path and query of the bundle origin",
			requestURL: "wails://localhost/assets/main.js?v=1",
			origin:     ProductionOrigin,
			want:       RequestTarget{Pathname: "/assets/main.js", Search: "?v=1"},
			ok:         true,
		},
		{
			name:       "accepts the dev origin with its pinned port",
			requestURL: "wails://localhost:5173/@vite/client",
			origin:     DevOrigin,
			want:       RequestTarget{Pathname: "/@vite/client"},
			ok:         true,
		},
		{
			name:       "refuses another origin",
			requestURL: "https://evil.example/assets/main.js",
			origin:     ProductionOrigin,
			ok:         false,
		},
		{
			name:       "refuses a look-alike host",
			requestURL: "wails://localhost.evil.example/secret",
			origin:     ProductionOrigin,
			ok:         false,
		},
		{
			name:       "refuses the dev origin in production",
			requestURL: "wails://localhost:5173/",
			origin:     ProductionOrigin,
			ok:         false,
		},
		{
			name:       "refuses the production origin when dev is configured",
			requestURL: "wails://localhost/",
			origin:     DevOrigin,
			ok:         false,
		},
		{
			name:       "refuses a malformed URL",
			requestURL: "not a url",
			origin:     ProductionOrigin,
			ok:         false,
		},
		{
			name:       "refuses userinfo on the look-alike origin",
			requestURL: "wails://user@localhost/",
			origin:     ProductionOrigin,
			ok:         false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := AppRequestTarget(tc.requestURL, tc.origin)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("AppRequestTarget(%q, %q) = (%+v, %v), want (%+v, %v)", tc.requestURL, tc.origin, got, ok, tc.want, tc.ok)
			}
		})
	}
}

func TestAppPathFor(t *testing.T) {
	rendererRoot := "/opt/duty-tracker/out/renderer"

	cases := []struct {
		name     string
		pathname string
		want     string
		ok       bool
	}{
		{name: "root serves index.html", pathname: "/", want: rendererRoot + "/index.html", ok: true},
		{name: "maps an asset inside the bundle", pathname: "/assets/main.js", want: rendererRoot + "/assets/main.js", ok: true},
		{name: "refuses .. traversal", pathname: "/../../etc/passwd", ok: false},
		{name: "refuses percent-encoded traversal", pathname: "/%2e%2e/%2e%2e/etc/passwd", ok: false},
		{name: "refuses nested traversal", pathname: "/assets/../../../etc/passwd", ok: false},
		{name: "refuses invalid percent encoding", pathname: "/%zz", ok: false},
		{name: "does not let a similar prefix escape", pathname: "/../renderer2/secret", ok: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := AppPathFor(rendererRoot, tc.pathname)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("AppPathFor(%q) = (%q, %v), want (%q, %v)", tc.pathname, got, ok, tc.want, tc.ok)
			}
		})
	}
}

func TestDevServerRequestURL(t *testing.T) {
	const base = "http://localhost:5173/"

	cases := []struct {
		name     string
		pathname string
		search   string
		wantHref string
	}{
		{
			name:     "keeps a protocol-relative-looking path on the dev server",
			pathname: "//evil.example/x",
			wantHref: "http://localhost:5173//evil.example/x",
		},
		{
			name:     "keeps the Vite client path",
			pathname: "/@vite/client",
			wantHref: "http://localhost:5173/@vite/client",
		},
		{
			name:     "keeps path and query string",
			pathname: "/src/main.ts",
			search:   "?v=1",
			wantHref: "http://localhost:5173/src/main.ts?v=1",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertDevServerURL(t, base, tc.pathname, tc.search, tc.wantHref)
		})
	}

	t.Run("never returns a URL on another origin than the dev server", func(t *testing.T) {
		assertDevServerOriginPinned(t, base)
	})

	t.Run("refuses invalid percent encoding", func(t *testing.T) {
		if _, ok := DevServerRequestURL(base, "/%zz", ""); ok {
			t.Fatal("DevServerRequestURL accepted invalid percent encoding")
		}
	})
}

func assertDevServerURL(t *testing.T, base, pathname, search, wantHref string) {
	t.Helper()

	got, ok := DevServerRequestURL(base, pathname, search)
	if !ok || got.String() != wantHref {
		t.Fatalf("DevServerRequestURL(%q, %q) = (%v, %v), want %q", pathname, search, got, ok, wantHref)
	}
}

func assertDevServerOriginPinned(t *testing.T, base string) {
	t.Helper()

	for _, pathname := range []string{"//evil.example/x", `/\evil.example/x`, "/%2f%2fevil.example/x"} {
		target, ok := DevServerRequestURL(base, pathname, "")
		if !ok {
			t.Fatalf("DevServerRequestURL(%q) refused a path inside the fixed origin", pathname)
		}
		if target.Scheme != "http" || target.Host != "localhost:5173" {
			t.Errorf("DevServerRequestURL(%q) = %s, want origin http://localhost:5173", pathname, target.String())
		}
	}
}

func TestInternalURLPolicy(t *testing.T) {
	t.Run("production origin accepts only wails://localhost", func(t *testing.T) {
		if InternalOrigin("") != ProductionOrigin {
			t.Fatalf("InternalOrigin(production) = %q, want %q", InternalOrigin(""), ProductionOrigin)
		}
		cases := []struct {
			url  string
			want bool
		}{
			{"wails://localhost/index.html#/", true},
			{"wails://localhost/assets/main.js", true},
			{"wails://localhost:5173/index.html", false},
			{"wails://elsewhere/index.html", false},
			{"https://example.com/", false},
			{"not a url", false},
		}
		for _, tc := range cases {
			if got := IsInternalURL(tc.url, ProductionOrigin); got != tc.want {
				t.Errorf("IsInternalURL(%q, production) = %v, want %v", tc.url, got, tc.want)
			}
		}
	})

	t.Run("dev origin includes the pinned port", func(t *testing.T) {
		if got := InternalOrigin(PinnedDevServerURL); got != DevOrigin {
			t.Fatalf("InternalOrigin(dev) = %q, want %q", got, DevOrigin)
		}
		cases := []struct {
			url  string
			want bool
		}{
			{"wails://localhost:5173/?mode=dev", true},
			{"wails://localhost:5173/assets/main.js", true},
			{"wails://localhost/index.html", false},
			{"wails://localhost:5174/index.html", false},
			{"app://bundle/index.html", false},
		}
		for _, tc := range cases {
			if got := IsInternalURL(tc.url, DevOrigin); got != tc.want {
				t.Errorf("IsInternalURL(%q, dev) = %v, want %v", tc.url, got, tc.want)
			}
		}
	})
}

func TestExternalURLAllowlist(t *testing.T) {
	cases := []struct {
		name   string
		url    string
		want   string
		accept bool
	}{
		{name: "https", url: "https://example.com/docs?x=1", want: "https://example.com/docs?x=1", accept: true},
		{name: "http", url: "http://example.com/", want: "http://example.com/", accept: true},
		{name: "mailto", url: "mailto:someone@example.com", want: "mailto:someone@example.com", accept: true},
		{name: "javascript scheme", url: "javascript:alert(1)", accept: false},
		{name: "file scheme", url: "file:///etc/passwd", accept: false},
		{name: "app scheme", url: "app://bundle/index.html", accept: false},
		{name: "https without host", url: "https://", accept: false},
		{name: "not a url", url: "nonsense", accept: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := ExternalURLFor(tc.url)
			if ok != tc.accept || got != tc.want {
				t.Fatalf("ExternalURLFor(%q) = (%q, %v), want (%q, %v)", tc.url, got, ok, tc.want, tc.accept)
			}
		})
	}
}

func contains(text, fragment string) bool {
	return len(text) >= len(fragment) && (text == fragment || indexOf(text, fragment) >= 0)
}

func indexOf(text, fragment string) int {
	for i := 0; i+len(fragment) <= len(text); i++ {
		if text[i:i+len(fragment)] == fragment {
			return i
		}
	}
	return -1
}
