package store

import "github.com/marcelorodrigo/duty-tracker/app/internal/usecase"

// SetupRecord is what the store recorded about the first run (#504), kept in app_setting rather
// than in the five data tables: this is setup bookkeeping, so the stored data does not carry it.
// CompletedAt is 'YYYY-MM-DDTHH:MM', the Europe/Amsterdam wall-clock minute the wizard was finished
// or skipped — or nil when it never ran, which is every store the migrations just created.
type SetupRecord = usecase.SetupRecord

// SetupRepository reads and writes the first-run bookkeeping.
type SetupRepository interface {
	Read() (SetupRecord, error)

	// Complete records the minute the wizard was dealt with, replacing an earlier record.
	Complete(completedAt string) error
}

// setupCompletedAtKey is the one key this build reads. A second setting is a second constant, not
// a shape change.
const setupCompletedAtKey = "setup_completed_at"

func newSetupRepository(database Database) SetupRepository {
	return &setupRepository{database: database}
}

type setupRepository struct {
	database Database
}

func (r *setupRepository) Read() (SetupRecord, error) {
	row, ok, err := r.database.Get(
		"SELECT value FROM app_setting WHERE key = ?", setupCompletedAtKey,
	)
	if err != nil {
		return SetupRecord{}, err
	}
	if !ok {
		return SetupRecord{}, nil
	}
	completedAt, ok := row.String("value")
	if !ok {
		return SetupRecord{}, nil
	}

	return SetupRecord{CompletedAt: &completedAt}, nil
}

func (r *setupRepository) Complete(completedAt string) error {
	// An upsert rather than an insert: the wizard can be walked again after a reset, and a primary
	// key collision would answer an INTERNAL where the newest minute is the whole answer.
	_, err := r.database.Run(
		`INSERT INTO app_setting (key, value) VALUES (?, ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
		setupCompletedAtKey, completedAt,
	)

	return err
}
