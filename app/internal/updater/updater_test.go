package updater

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestManifestEndpointIsTheReleaseLatestManifest(t *testing.T) {
	want := "https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json"
	if ManifestURL != want {
		t.Fatalf("ManifestURL = %q, want %q", ManifestURL, want)
	}
}

func TestPublicKeyIsEmbeddedAsPEMAndParsesAsEd25519(t *testing.T) {
	key := PublicKey()
	if !strings.HasPrefix(string(key), "-----BEGIN PUBLIC KEY-----") {
		t.Fatalf("embedded public key is not PKIX PEM: %q", key)
	}

	block, _ := pem.Decode(key)
	if block == nil {
		t.Fatal("embedded public key is not valid PEM")
	}

	parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		t.Fatalf("ParsePKIXPublicKey: %v", err)
	}

	if _, ok := parsed.(ed25519.PublicKey); !ok {
		t.Fatalf("embedded public key parsed as %T, want ed25519.PublicKey", parsed)
	}
}

func TestPublicKeyReturnsACopy(t *testing.T) {
	key := PublicKey()
	original := key[0]
	key[0] = '!'
	if PublicKey()[0] != original {
		t.Fatal("mutating the returned public key changed the embedded key")
	}
}

func TestCleanupRemovesOnlyTheObsoleteElectronUpdaterSubtree(t *testing.T) {
	cacheHome := t.TempDir()
	bundleCaches := filepath.Join(cacheHome, CacheBundleID)
	webKitFile := filepath.Join(bundleCaches, "WebKit", "NetworkCache", "entry")
	obsoleteFile := filepath.Join(bundleCaches, "updater", "pending", "update.zip")
	otherAppUpdater := filepath.Join(cacheHome, "com.example.other", "updater", "keep")

	for _, file := range []string{webKitFile, obsoleteFile, otherAppUpdater} {
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("keep"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if err := CleanupObsoleteElectronUpdater(cacheHome); err != nil {
		t.Fatalf("CleanupObsoleteElectronUpdater: %v", err)
	}

	if _, err := os.Stat(filepath.Join(bundleCaches, "updater")); !os.IsNotExist(err) {
		t.Fatalf("obsolete updater subtree still exists: err=%v", err)
	}
	for _, kept := range []string{webKitFile, otherAppUpdater, bundleCaches} {
		if _, err := os.Stat(kept); err != nil {
			t.Errorf("cleanup removed %s: %v", kept, err)
		}
	}

	if err := CleanupObsoleteElectronUpdater(cacheHome); err != nil {
		t.Fatalf("second cleanup: %v", err)
	}
}

func TestCleanupDoesNotFollowASymlinkedUpdaterDirectory(t *testing.T) {
	cacheHome := t.TempDir()
	bundleCaches := filepath.Join(cacheHome, CacheBundleID)
	if err := os.MkdirAll(bundleCaches, 0o755); err != nil {
		t.Fatal(err)
	}

	outside := filepath.Join(t.TempDir(), "outside")
	if err := os.MkdirAll(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	outsideFile := filepath.Join(outside, "keep")
	if err := os.WriteFile(outsideFile, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(bundleCaches, "updater")); err != nil {
		t.Skipf("symlink unsupported: %v", err)
	}

	if err := CleanupObsoleteElectronUpdater(cacheHome); err != nil {
		t.Fatalf("CleanupObsoleteElectronUpdater: %v", err)
	}

	if _, err := os.Stat(outsideFile); err != nil {
		t.Fatalf("cleanup followed the symlink and removed outside data: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(bundleCaches, "updater")); !os.IsNotExist(err) {
		t.Fatalf("symlink updater still present: err=%v", err)
	}
}

func TestCleanupRequiresACacheHome(t *testing.T) {
	if err := CleanupObsoleteElectronUpdater(""); err == nil {
		t.Fatal("CleanupObsoleteElectronUpdater(\"\") succeeded, want an error")
	}
}
