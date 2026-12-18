-- 001-schema.sql
-- Tables and constraints for the profile, compensation rates, on-call periods, holidays, and incidents.
--
-- Every value is stored as TEXT in one agreed format: money and percentages as exact decimals at their
-- stored scale ('0.06700'),
-- times 'HH:MM:SS', dates 'YYYY-MM-DD', timestamps Europe/Amsterdam wall-clock 'YYYY-MM-DDTHH:MM'.
-- There is no REAL column and no datetime column, so nothing can round a percentage or shift an
-- instant by the machine's time zone.
--
-- `created_at` has no DEFAULT because SQLite's `now()` is UTC while this column represents
-- Europe/Amsterdam wall-clock time. Callers write the value from the business clock.

CREATE TABLE engineer_profile (
    id                           INTEGER PRIMARY KEY,
    working_days                 TEXT NOT NULL,
    work_start_time              TEXT NOT NULL,
    work_end_time                TEXT NOT NULL,
    hourly_rate                  TEXT NOT NULL DEFAULT '1.00',
    standby_weekday_saturday_pct TEXT NOT NULL DEFAULT '0.06700',
    standby_sunday_holiday_pct   TEXT NOT NULL DEFAULT '0.08400',
    calendar_feed_url            TEXT,
    created_at                   TEXT NOT NULL
);

CREATE TABLE compensation_rate (
    id                INTEGER PRIMARY KEY,
    rate_category     TEXT NOT NULL CHECK (rate_category IN
                      ('ONCALL_WEEKDAY_SATURDAY','ONCALL_SUNDAY_HOLIDAY','OVERTIME_BASE','OVERTIME_ALLOWANCE')),
    overtime_day_type TEXT CHECK (overtime_day_type IN ('WEEKDAY', 'SATURDAY', 'SUNDAY_HOLIDAY')),
    label             TEXT NOT NULL,
    time_from         TEXT,
    time_to           TEXT,
    percentage        TEXT NOT NULL
);

-- SQLite treats NULLs as distinct in unique indexes, so a plain index would accept duplicate base
-- rates (both time columns are NULL). Folding NULL to '' makes those rows conflict; '' is not a valid
-- value for any indexed column.
CREATE UNIQUE INDEX uq_compensation_rate ON compensation_rate (
    rate_category,
    COALESCE(overtime_day_type, ''),
    COALESCE(time_from, ''),
    COALESCE(time_to, '')
);

CREATE TABLE on_call_period (
    id              INTEGER PRIMARY KEY,
    start_date_time TEXT NOT NULL,
    end_date_time   TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE TABLE holiday (
    id                INTEGER PRIMARY KEY,
    on_call_period_id INTEGER NOT NULL REFERENCES on_call_period (id) ON DELETE CASCADE,
    name              TEXT NOT NULL,
    date              TEXT NOT NULL,
    UNIQUE (on_call_period_id, date)
);

CREATE TABLE incident (
    id                INTEGER PRIMARY KEY,
    on_call_period_id INTEGER NOT NULL REFERENCES on_call_period (id) ON DELETE CASCADE,
    name              TEXT NOT NULL,
    start_date_time   TEXT NOT NULL,
    end_date_time     TEXT NOT NULL,
    created_at        TEXT NOT NULL
);
