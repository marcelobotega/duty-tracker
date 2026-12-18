-- 003-rate-label.sql
-- Puts the correct en dash in the first base rate's label.
--
-- Fresh stores receive the corrected label from `002-seed.sql`. This migration updates existing
-- stores that already contain the earlier hyphenated spelling. The exact match leaves any other label
-- unchanged.

UPDATE compensation_rate
   SET label = 'On-call Monday–Saturday'
 WHERE rate_category = 'ONCALL_WEEKDAY_SATURDAY'
   AND label = 'On-call Monday-Saturday';
