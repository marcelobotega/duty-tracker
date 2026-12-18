-- 002-seed.sql
-- Seeds the app's reference data:
--   1. the default engineer profile (Mon-Fri, 09:00-17:00, 6.7% / 8.4%)
--   2. the three base rates (two on-call percentages at 0 until they are agreed, overtime base 100%)
--   3. all 72 WCA overtime allowance rows (24 hourly slots x 3 day types), from the Jumbo
--      Logistics WCA P7-2025 24/7 working-hours scheme
--
-- A seeded row is not a user action, so it records no creation time: `created_at` is the epoch,
-- which marks it as predating user activity. Any profile created in the app carries the business clock.
-- (SQLite's `now()` is UTC and this column is Europe/Amsterdam wall-clock, so a `DEFAULT now()`
-- here would store a wrong instant rather than an honest placeholder.)

INSERT INTO engineer_profile (working_days, work_start_time, work_end_time, standby_weekday_saturday_pct, standby_sunday_holiday_pct, created_at)
VALUES ('FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY', '09:00:00', '17:00:00', '0.06700', '0.08400', '1970-01-01T00:00');

INSERT INTO compensation_rate (rate_category, label, time_from, time_to, percentage) VALUES
    ('ONCALL_WEEKDAY_SATURDAY', 'On-call Monday–Saturday',   NULL, NULL, '0.0000'),
    ('ONCALL_SUNDAY_HOLIDAY',   'On-call Sunday / Holiday', NULL, NULL, '0.0000'),
    ('OVERTIME_BASE',           'Overtime base rate',       NULL, NULL, '100.0000');

-- Weekday (Mon-Fri): 00:00-06:00 50%, 06:00-18:00 0%, 18:00-22:00 35%, 22:00-00:00 50%.
-- Saturday: 00:00-22:00 50%, 22:00-00:00 75%.
-- Sunday/holiday: all 24 hours 100%.
--
-- To change a rate: UPDATE compensation_rate SET percentage = '<new value>'
--   WHERE overtime_day_type = '<day type>' AND time_from = '<HH:MM:SS>' AND time_to = '<HH:MM:SS>';

INSERT INTO compensation_rate (rate_category, overtime_day_type, label, time_from, time_to, percentage) VALUES

-- WEEKDAY
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 00:00-01:00', '00:00:00', '01:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 01:00-02:00', '01:00:00', '02:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 02:00-03:00', '02:00:00', '03:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 03:00-04:00', '03:00:00', '04:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 04:00-05:00', '04:00:00', '05:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 05:00-06:00', '05:00:00', '06:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 06:00-07:00', '06:00:00', '07:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 07:00-08:00', '07:00:00', '08:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 08:00-09:00', '08:00:00', '09:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 09:00-10:00', '09:00:00', '10:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 10:00-11:00', '10:00:00', '11:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 11:00-12:00', '11:00:00', '12:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 12:00-13:00', '12:00:00', '13:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 13:00-14:00', '13:00:00', '14:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 14:00-15:00', '14:00:00', '15:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 15:00-16:00', '15:00:00', '16:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 16:00-17:00', '16:00:00', '17:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 17:00-18:00', '17:00:00', '18:00:00', '0.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 18:00-19:00', '18:00:00', '19:00:00', '35.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 19:00-20:00', '19:00:00', '20:00:00', '35.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 20:00-21:00', '20:00:00', '21:00:00', '35.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 21:00-22:00', '21:00:00', '22:00:00', '35.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 22:00-23:00', '22:00:00', '23:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 23:00-00:00', '23:00:00', '00:00:00', '50.0000'),

-- SATURDAY
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 00:00-01:00', '00:00:00', '01:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 01:00-02:00', '01:00:00', '02:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 02:00-03:00', '02:00:00', '03:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 03:00-04:00', '03:00:00', '04:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 04:00-05:00', '04:00:00', '05:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 05:00-06:00', '05:00:00', '06:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 06:00-07:00', '06:00:00', '07:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 07:00-08:00', '07:00:00', '08:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 08:00-09:00', '08:00:00', '09:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 09:00-10:00', '09:00:00', '10:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 10:00-11:00', '10:00:00', '11:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 11:00-12:00', '11:00:00', '12:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 12:00-13:00', '12:00:00', '13:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 13:00-14:00', '13:00:00', '14:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 14:00-15:00', '14:00:00', '15:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 15:00-16:00', '15:00:00', '16:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 16:00-17:00', '16:00:00', '17:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 17:00-18:00', '17:00:00', '18:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 18:00-19:00', '18:00:00', '19:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 19:00-20:00', '19:00:00', '20:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 20:00-21:00', '20:00:00', '21:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 21:00-22:00', '21:00:00', '22:00:00', '50.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 22:00-23:00', '22:00:00', '23:00:00', '75.0000'),
('OVERTIME_ALLOWANCE', 'SATURDAY', 'Saturday 23:00-00:00', '23:00:00', '00:00:00', '75.0000'),

-- SUNDAY_HOLIDAY
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 00:00-01:00', '00:00:00', '01:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 01:00-02:00', '01:00:00', '02:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 02:00-03:00', '02:00:00', '03:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 03:00-04:00', '03:00:00', '04:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 04:00-05:00', '04:00:00', '05:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 05:00-06:00', '05:00:00', '06:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 06:00-07:00', '06:00:00', '07:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 07:00-08:00', '07:00:00', '08:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 08:00-09:00', '08:00:00', '09:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 09:00-10:00', '09:00:00', '10:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 10:00-11:00', '10:00:00', '11:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 11:00-12:00', '11:00:00', '12:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 12:00-13:00', '12:00:00', '13:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 13:00-14:00', '13:00:00', '14:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 14:00-15:00', '14:00:00', '15:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 15:00-16:00', '15:00:00', '16:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 16:00-17:00', '16:00:00', '17:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 17:00-18:00', '17:00:00', '18:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 18:00-19:00', '18:00:00', '19:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 19:00-20:00', '19:00:00', '20:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 20:00-21:00', '20:00:00', '21:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 21:00-22:00', '21:00:00', '22:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 22:00-23:00', '22:00:00', '23:00:00', '100.0000'),
('OVERTIME_ALLOWANCE', 'SUNDAY_HOLIDAY', 'Sunday/Holiday 23:00-00:00', '23:00:00', '00:00:00', '100.0000');
