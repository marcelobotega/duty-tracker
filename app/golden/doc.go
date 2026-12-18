// Package golden replays the shared fixtures in the repository's fixtures/golden directory through
// the real store, use cases and IPC services (#736). Every fixture file must appear in a case table,
// so a fixture nobody replays cannot silently drift.
package golden
