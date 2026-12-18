package store

import (
	"errors"
	"fmt"
	"io"
	"os"
)

// BackUpBeforeMigrating copies the database file before a migration touches it, and returns the
// copy's path. An empty path with a nil error means no copy was needed: a database at version 0
// holds no data worth keeping, so the first run is not backed up.
//
// The checkpoint comes first: in WAL mode the newest committed pages live in <file>-wal until a
// checkpoint moves them, so copying the .db alone can back up a file that is missing the very rows
// the upgrade is about to rewrite.
func BackUpBeforeMigrating(database Database, file string, version int) (string, error) {
	if version == 0 {
		return "", nil
	}
	if _, err := os.Stat(file); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", nil
		}

		return "", err
	}

	if err := checkpoint(database, file); err != nil {
		return "", err
	}

	backup := fmt.Sprintf("%s.v%d.bak", file, version)
	if err := copyFile(file, backup); err != nil {
		return "", err
	}

	return backup, nil
}

// checkpoint runs `PRAGMA wal_checkpoint(TRUNCATE)` and reads its row. It reports busy: 1 when a
// reader is still holding an older snapshot: the pages stay in the WAL and the file about to be
// copied is missing them. Exec() throws that row away, so the result is read and an incomplete
// checkpoint aborts the upgrade rather than producing a backup that silently predates the last
// commits.
func checkpoint(database Database, file string) error {
	row, ok, err := database.Get("PRAGMA wal_checkpoint(TRUNCATE)")
	if err != nil {
		return err
	}
	busy, hasBusy := row.Int("busy")
	if !ok || !hasBusy || busy != 0 {
		return fmt.Errorf(
			"cannot checkpoint %s before migrating: another connection is reading it, so the copy would miss committed pages",
			file,
		)
	}

	return nil
}

func copyFile(source, destination string) error {
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer func() { _ = input.Close() }()

	info, err := input.Stat()
	if err != nil {
		return err
	}

	output, err := os.OpenFile(destination, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, info.Mode())
	if err != nil {
		return err
	}

	if _, err := io.Copy(output, input); err != nil {
		_ = output.Close()
		return err
	}

	return output.Close()
}
