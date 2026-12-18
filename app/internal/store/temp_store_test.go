package store

import (
	"os"
	"path/filepath"
	"testing"
)

// tempStore is a throwaway directory holding one duty-tracker.db, so the tests exercise the real
// file the app opens rather than an in-memory database: WAL, the backup copy and the "does it
// survive a reopen" questions only exist for a file.
type tempStore struct {
	t     *testing.T
	dir   string
	file  string
	store *Store
}

func newTempStore(t *testing.T) *tempStore {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "Duty Tracker")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("create temp store directory: %v", err)
	}

	ts := &tempStore{t: t, dir: dir, file: filepath.Join(dir, "duty-tracker.db")}
	t.Cleanup(ts.close)

	return ts
}

// open opens the file the way the app does, migrations and all.
func (ts *tempStore) open() *Store {
	ts.t.Helper()

	ts.close()

	s, err := OpenStore(OpenStoreOptions{File: ts.file})
	if err != nil {
		ts.t.Fatalf("open store: %v", err)
	}
	ts.store = s

	return s
}

func (ts *tempStore) close() {
	if ts.store != nil {
		if err := ts.store.Close(); err != nil {
			ts.t.Errorf("close store: %v", err)
		}
		ts.store = nil
	}
}
