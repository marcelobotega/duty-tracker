package store

import "github.com/marcelorodrigo/duty-tracker/app/internal/usecase"

func newDismissedOccurrenceRepository(database Database) usecase.DismissedOccurrences {
	return &dismissedOccurrenceRepository{database: database}
}

type dismissedOccurrenceRepository struct {
	database Database
}

func (r *dismissedOccurrenceRepository) Dismiss(feedKey, dismissedAt string) error {
	_, err := r.database.Run(
		`INSERT INTO dismissed_occurrence (feed_key, dismissed_at) VALUES (?, ?)
		 ON CONFLICT (feed_key) DO UPDATE SET dismissed_at = excluded.dismissed_at`,
		feedKey,
		dismissedAt,
	)
	return err
}

func (r *dismissedOccurrenceRepository) IsDismissed(feedKey string) (bool, error) {
	row, ok, err := r.database.Get(
		"SELECT EXISTS (SELECT 1 FROM dismissed_occurrence WHERE feed_key = ?) AS dismissed",
		feedKey,
	)
	if err != nil || !ok {
		return false, err
	}

	dismissed, err := row.intValue("dismissed")
	if err != nil {
		return false, err
	}

	return dismissed == 1, nil
}
