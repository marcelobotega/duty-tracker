-- Empty strings represent absent provenance so these fields stay non-NULL TEXT values.
ALTER TABLE on_call_period ADD COLUMN feed_key TEXT NOT NULL DEFAULT '';
ALTER TABLE on_call_period ADD COLUMN last_fed_start_date_time TEXT NOT NULL DEFAULT '';
ALTER TABLE on_call_period ADD COLUMN last_fed_end_date_time TEXT NOT NULL DEFAULT '';

CREATE TABLE dismissed_occurrence (
    feed_key    TEXT PRIMARY KEY,
    dismissed_at TEXT NOT NULL
);
