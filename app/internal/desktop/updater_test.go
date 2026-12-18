package desktop

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha512"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"

	internalupdater "github.com/marcelorodrigo/duty-tracker/app/internal/updater"
	"github.com/wailsapp/wails/v3/pkg/updater"
)

type fakeUpdaterHost struct {
	mu      sync.Mutex
	emitted []string
}

func (f *fakeUpdaterHost) Emit(name string, _ ...any) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.emitted = append(f.emitted, name)

	return false
}

func (f *fakeUpdaterHost) OnEvent(string, func(any)) func() { return func() {} }

func (f *fakeUpdaterHost) OpenWindow(updater.WindowOptions) updater.WindowHandle {
	return &fakeUpdaterWindow{}
}

func (f *fakeUpdaterHost) Quit() {}

type fakeUpdaterWindow struct{}

func (f *fakeUpdaterWindow) EmitEvent(string, ...any) bool { return false }
func (f *fakeUpdaterWindow) Show()                         {}
func (f *fakeUpdaterWindow) Close()                        {}

type testArtifact struct {
	URL           string `json:"url"`
	Filename      string `json:"filename"`
	Size          int64  `json:"size"`
	Platform      string `json:"platform"`
	Arch          string `json:"arch"`
	DigestAlgo    string `json:"digestAlgo"`
	Digest        string `json:"digest"`
	SignatureAlgo string `json:"signatureAlgo"`
	Signature     string `json:"signature"`
}

type testManifest struct {
	SchemaVersion int            `json:"schemaVersion"`
	Version       string         `json:"version"`
	Channel       string         `json:"channel"`
	PublishedAt   string         `json:"publishedAt"`
	Artifacts     []testArtifact `json:"artifacts"`
}

func publicKeyPEM(t *testing.T, public ed25519.PublicKey) []byte {
	t.Helper()
	der, err := x509.MarshalPKIXPublicKey(public)
	if err != nil {
		t.Fatalf("MarshalPKIXPublicKey: %v", err)
	}

	return pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})
}

func signedTestManifest(t *testing.T, version, url string, data []byte, public ed25519.PublicKey, private ed25519.PrivateKey, sign bool, digestBytes []byte, filename string) testManifest {
	t.Helper()
	if digestBytes == nil {
		digest := sha512.Sum512(data)
		digestBytes = digest[:]
	}
	artifact := testArtifact{
		URL:        url,
		Filename:   filename,
		Size:       int64(len(data)),
		Platform:   runtime.GOOS,
		Arch:       runtime.GOARCH,
		DigestAlgo: "sha512",
		Digest:     base64.StdEncoding.EncodeToString(digestBytes),
	}
	if sign {
		signature, err := private.Sign(nil, digestBytes, &ed25519.Options{Hash: crypto.SHA512})
		if err != nil {
			t.Fatalf("sign digest: %v", err)
		}
		artifact.SignatureAlgo = "ed25519ph"
		artifact.Signature = base64.StdEncoding.EncodeToString(signature)
	}

	return testManifest{
		SchemaVersion: 1,
		Version:       version,
		Channel:       "stable",
		PublishedAt:   "2026-12-17T00:00:00Z",
		Artifacts:     []testArtifact{artifact},
	}
}

func TestNewUpdaterConfigUsesTheEndpointProviderEmbeddedKeyAndNoWindow(t *testing.T) {
	config, err := NewUpdaterConfig(UpdaterOptions{CurrentVersion: "0.1.12"})
	if err != nil {
		t.Fatalf("NewUpdaterConfig: %v", err)
	}
	if config.CurrentVersion != "0.1.12" {
		t.Errorf("CurrentVersion = %q, want 0.1.12", config.CurrentVersion)
	}
	if config.CheckInterval != 0 {
		t.Errorf("CheckInterval = %v, want 0 (UpdatesController owns the schedule)", config.CheckInterval)
	}
	if len(config.Providers) != 1 || config.Providers[0].Name() != "endpoint" {
		t.Fatalf("providers = %+v, want one endpoint provider", config.Providers)
	}
	if string(config.PublicKey) != string(internalupdater.PublicKey()) {
		t.Fatal("config did not use the embedded updater public key")
	}
	if config.Window != updater.WindowNone {
		t.Fatalf("Window = %#v, want updater.WindowNone", config.Window)
	}
}

func TestNewUpdaterConfigOfflineUsesTheOfflineProvider(t *testing.T) {
	config, err := NewUpdaterConfig(UpdaterOptions{CurrentVersion: "0.1.12", Offline: true})
	if err != nil {
		t.Fatalf("NewUpdaterConfig: %v", err)
	}
	if len(config.Providers) != 1 || config.Providers[0].Name() != "offline" {
		t.Fatalf("providers = %+v, want one offline provider", config.Providers)
	}
}

func TestOfflineProviderReportsNoUpdateWithoutNetwork(t *testing.T) {
	release, err := offlineProvider{}.Check(context.Background(), updater.CheckRequest{CurrentVersion: "0.1.12"})
	if err != nil || release != nil {
		t.Fatalf("offline Check = (%+v, %v), want (nil, nil)", release, err)
	}

	if err := (offlineProvider{}).Download(context.Background(), &updater.Release{}, io.Discard, func(int64, int64) {}); err == nil {
		t.Fatal("offline Download returned nil error")
	}
}

func TestNewUpdaterConfigRequiresACurrentVersion(t *testing.T) {
	if _, err := NewUpdaterConfig(UpdaterOptions{}); err == nil {
		t.Fatal("NewUpdaterConfig accepted an empty CurrentVersion")
	}
}

func TestConfigDefaultsTheManifestToTheReleaseEndpoint(t *testing.T) {
	if internalupdater.ManifestURL != "https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json" {
		t.Fatalf("manifest endpoint = %q", internalupdater.ManifestURL)
	}
}

func TestEndpointProviderSendsPlatformArchVersionAndRefusesNonNewer(t *testing.T) {
	artifactData := []byte("release payload")
	serverPublic, serverPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	_ = serverPublic

	cases := []endpointProviderCase{
		{name: "newer", manifestVer: "1.1.0", wantNewer: true},
		{name: "same", manifestVer: "1.0.0", wantNewer: false},
		{name: "older", manifestVer: "0.9.0", wantNewer: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			runEndpointProviderCase(t, tc, artifactData, serverPublic, serverPrivate)
		})
	}
}

type endpointProviderCase struct {
	name        string
	manifestVer string
	wantNewer   bool
}

func runEndpointProviderCase(
	t *testing.T,
	tc endpointProviderCase,
	artifactData []byte,
	serverPublic ed25519.PublicKey,
	serverPrivate ed25519.PrivateKey,
) {
	t.Helper()

	var lastQuery url.Values
	manifest := signedTestManifest(t, tc.manifestVer, "", artifactData, serverPublic, serverPrivate, true, nil, "app.bin")
	manifest.Artifacts[0].Platform = "darwin"
	manifest.Artifacts[0].Arch = "arm64"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastQuery = r.URL.Query()
		_ = json.NewEncoder(w).Encode(manifest)
	}))
	defer server.Close()
	manifest.Artifacts[0].URL = server.URL + "/app.bin"
	config, err := NewUpdaterConfig(UpdaterOptions{
		CurrentVersion: "1.0.0",
		ManifestURL:    server.URL + "/latest.json",
		PublicKey:      publicKeyPEM(t, serverPublic),
	})
	if err != nil {
		t.Fatalf("NewUpdaterConfig: %v", err)
	}
	release, err := config.Providers[0].Check(context.Background(), updater.CheckRequest{
		CurrentVersion: "1.0.0",
		Platform:       "darwin",
		Arch:           "arm64",
	})
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	assertEndpointRelease(t, release, tc)
	assertEndpointQuery(t, lastQuery)
}

func assertEndpointRelease(t *testing.T, release *updater.Release, tc endpointProviderCase) {
	t.Helper()

	if tc.wantNewer {
		if release == nil || release.Version != "1.1.0" {
			t.Fatalf("release = %+v, want 1.1.0", release)
		}
		return
	}
	if release != nil {
		t.Fatalf("release = %+v, want nil for a non-newer version", release)
	}
}

func assertEndpointQuery(t *testing.T, query url.Values) {
	t.Helper()

	for key, want := range map[string]string{"platform": "darwin", "arch": "arm64", "version": "1.0.0"} {
		if got := query.Get(key); got != want {
			t.Errorf("%s query = %q, want %s", key, got, want)
		}
	}
}

func TestUpdaterVerificationIsFailClosed(t *testing.T) {
	artifactData := []byte("release payload")
	trustedPublic, trustedPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	wrongPublic, wrongPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	_ = wrongPublic

	cases := []updaterVerificationCase{
		{
			name: "valid signature is accepted",
			manifest: func(t *testing.T, serverURL string) testManifest {
				return signedTestManifest(t, "1.1.0", serverURL+"/app.bin", artifactData, trustedPublic, trustedPrivate, true, nil, "app.bin")
			},
			wantStaged: true,
		},
		{
			name: "missing signature is rejected when a key is configured",
			manifest: func(t *testing.T, serverURL string) testManifest {
				return signedTestManifest(t, "1.1.0", serverURL+"/app.bin", artifactData, trustedPublic, trustedPrivate, false, nil, "app.bin")
			},
			wantErr: "must carry a signature",
		},
		{
			name: "signature under another key is rejected",
			manifest: func(t *testing.T, serverURL string) testManifest {
				return signedTestManifest(t, "1.1.0", serverURL+"/app.bin", artifactData, trustedPublic, wrongPrivate, true, nil, "app.bin")
			},
			wantErr: "did not verify",
		},
		{
			name: "digest mismatch is rejected",
			manifest: func(t *testing.T, serverURL string) testManifest {
				wrongDigest := sha512.Sum512([]byte("a different artifact"))
				return signedTestManifest(t, "1.1.0", serverURL+"/app.bin", artifactData, trustedPublic, trustedPrivate, true, wrongDigest[:], "app.bin")
			},
			wantErr: "digest mismatch",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			runUpdaterVerificationCase(t, tc, artifactData, trustedPublic, trustedPrivate)
		})
	}
}

type updaterVerificationCase struct {
	name       string
	manifest   func(t *testing.T, serverURL string) testManifest
	wantErr    string
	wantStaged bool
}

func runUpdaterVerificationCase(
	t *testing.T,
	tc updaterVerificationCase,
	artifactData []byte,
	trustedPublic ed25519.PublicKey,
	trustedPrivate ed25519.PrivateKey,
) {
	t.Helper()

	var manifest testManifest
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/latest.json":
			_ = json.NewEncoder(w).Encode(manifest)
		case "/app.bin":
			_, _ = w.Write(artifactData)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	manifest = tc.manifest(t, server.URL)

	host := &fakeUpdaterHost{}
	u := updater.New(host)
	config, err := NewUpdaterConfig(UpdaterOptions{
		CurrentVersion: "1.0.0",
		ManifestURL:    server.URL + "/latest.json",
		PublicKey:      publicKeyPEM(t, trustedPublic),
	})
	if err != nil {
		t.Fatalf("NewUpdaterConfig: %v", err)
	}
	if err := u.Init(config); err != nil {
		t.Fatalf("Init: %v", err)
	}
	release, err := u.Check(context.Background())
	if err != nil || release == nil {
		t.Fatalf("Check = (%+v, %v), want a release", release, err)
	}
	err = u.DownloadAndInstall(context.Background())
	if tc.wantStaged {
		assertStagedUpdate(t, u, err)
		return
	}
	assertRefusedUpdate(t, err, tc.wantErr)
}

func assertStagedUpdate(t *testing.T, u *updater.Updater, err error) {
	t.Helper()

	if err != nil {
		t.Fatalf("DownloadAndInstall: %v", err)
	}
	staged := u.DownloadedPath()
	if staged == "" {
		t.Fatal("valid update did not stage a path")
	}
	_ = os.RemoveAll(filepath.Dir(staged))
}

func assertRefusedUpdate(t *testing.T, err error, wantErr string) {
	t.Helper()

	if err == nil {
		t.Fatal("DownloadAndInstall accepted an untrusted update")
	}
	if !strings.Contains(err.Error(), wantErr) {
		t.Fatalf("DownloadAndInstall error = %q, want substring %q", err, wantErr)
	}
}
