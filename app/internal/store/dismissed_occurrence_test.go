package store

import "testing"

func TestDismissedOccurrenceRepository(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	if err := store.Dismissed.Dismiss("series-1|2026-04-27T00:00", "2026-04-21T12:30"); err != nil {
		t.Fatal(err)
	}

	dismissed, err := store.Dismissed.IsDismissed("series-1|2026-04-27T00:00")
	if err != nil || !dismissed {
		t.Fatalf("dismissed = (%v, %v), want true", dismissed, err)
	}
	dismissed, err = store.Dismissed.IsDismissed("unseen-series|2026-04-28T00:00")
	if err != nil || dismissed {
		t.Fatalf("unseen = (%v, %v), want false", dismissed, err)
	}

	store = temp.open()
	dismissed, err = store.Dismissed.IsDismissed("series-1|2026-04-27T00:00")
	if err != nil || !dismissed {
		t.Fatalf("dismissed after reopen = (%v, %v), want true", dismissed, err)
	}
	row, ok, err := store.Database.Get("SELECT dismissed_at AS dismissedAt FROM dismissed_occurrence WHERE feed_key = ?", "series-1|2026-04-27T00:00")
	if err != nil || !ok {
		t.Fatalf("dismissal = (%v, %v), want a row", ok, err)
	}
	if got := mustString(t, row, "dismissedAt"); got != "2026-04-21T12:30" {
		t.Errorf("dismissedAt = %q, want timestamp passed to Dismiss", got)
	}

	t.Run("repeated dismissal updates the timestamp without adding a row", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()
		feedKey := "series-2|2026-05-04T00:00"
		if err := store.Dismissed.Dismiss(feedKey, "2026-04-22T09:00"); err != nil {
			t.Fatal(err)
		}
		if err := store.Dismissed.Dismiss(feedKey, "2026-04-23T09:00"); err != nil {
			t.Fatal(err)
		}

		count, ok, err := store.Database.Get(
			"SELECT COUNT(*) AS total FROM dismissed_occurrence WHERE feed_key = ?", feedKey,
		)
		if err != nil || !ok {
			t.Fatalf("dismissal count = (%v, %v)", ok, err)
		}
		if got := mustInt(t, count, "total"); got != 1 {
			t.Errorf("dismissal count = %d, want 1", got)
		}
		row, ok, err := store.Database.Get(
			"SELECT dismissed_at AS dismissedAt FROM dismissed_occurrence WHERE feed_key = ?", feedKey,
		)
		if err != nil || !ok {
			t.Fatalf("dismissal = (%v, %v), want a row", ok, err)
		}
		if got := mustString(t, row, "dismissedAt"); got != "2026-04-23T09:00" {
			t.Errorf("dismissedAt = %q, want second timestamp", got)
		}
	})
}
