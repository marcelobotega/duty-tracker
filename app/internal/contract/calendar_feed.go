package contract

// CalendarFeedEvent is one occurrence the feed preview proposes. Timestamps are Europe/Amsterdam
// wall-clock text with seconds: these values are not stored, so they carry the preview's precision
// rather than the store's minute.
type CalendarFeedEvent struct {
	StartDateTime string `json:"startDateTime"`
	EndDateTime   string `json:"endDateTime"`
	Summary       string `json:"summary"`
}

// CalendarFeedPreview is the answer to calendarFeed:preview: upcoming soonest-first and past
// most-recent-first, each limited to one hundred.
type CalendarFeedPreview struct {
	Upcoming []CalendarFeedEvent `json:"upcoming"`
	Past     []CalendarFeedEvent `json:"past"`
}

// CalendarFeedSyncResult is one feed sync run's import, followed-move and skip totals.
type CalendarFeedSyncResult struct {
	Imported int `json:"imported"`
	Updated  int `json:"updated"`
	Skipped  int `json:"skipped"`
}

// CalendarFeedLastRun is the persisted summary of the last sync attempt, as the feed pane shows it.
type CalendarFeedLastRun struct {
	RanAt    string `json:"ranAt"`
	Imported int    `json:"imported"`
	Updated  int    `json:"updated"`
	Skipped  int    `json:"skipped"`
}
