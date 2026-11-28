-- Privacy cleanup of leftover data (2026-11-28)
--
-- STATUS: APPLIED to production 2026-11-28 by the owner (Supabase SQL editor).
-- Verified after: search_logs 0, saved_routes 0, trip_history 0,
-- auth.users 0, crowd_reports with user_id/geom 0 (2 reports kept).
-- The production build deployed at that time still inserted into
-- search_logs; once the new version is live nothing writes there. If rows
-- reappear before then, re-run step 1 only.
--
-- Live state found by the 2026-11-28 audit (read-only queries):
--   search_logs    222 rows (2026-07-02..2026-11-28): per-search ~1 km cells + exact time
--   saved_routes     2 rows, 1 user, exact origin/destination coordinates
--   trip_history     1 row,  1 user
--   crowd_reports    2 rows, 1 still carries a user_id (geom column empty)
--   auth.users       1 account (left over from the old login era)
--
-- This file only DELETES ROWS / clears values. Dropping the now-unused
-- tables and columns (saved_routes, trip_history, search_logs,
-- crowd_reports.user_id / geom) is a schema change and goes in its own
-- migration once the owner decides drop vs keep-empty.

BEGIN;

-- 1. Per-search logs. Not converted into search_counts: the rows hold ~1 km
--    cells, not stations, so any conversion would be a guess.
DELETE FROM public.search_logs;

-- 2. Account-era personal data.
DELETE FROM public.saved_routes;
DELETE FROM public.trip_history;
UPDATE public.crowd_reports SET user_id = NULL WHERE user_id IS NOT NULL;
UPDATE public.crowd_reports SET geom = NULL WHERE geom IS NOT NULL;

-- 3. The one leftover auth account. Check it first:
--      SELECT id, email, created_at, last_sign_in_at FROM auth.users;
--    then delete it (the app has no login, so nothing depends on it).
DELETE FROM auth.users WHERE email = 'demo@parapo.app';

COMMIT;

-- Afterwards, expect:
--   SELECT (SELECT count(*) FROM search_logs), (SELECT count(*) FROM saved_routes),
--          (SELECT count(*) FROM trip_history), (SELECT count(*) FROM auth.users),
--          (SELECT count(*) FROM crowd_reports WHERE user_id IS NOT NULL);
--   -> 0, 0, 0, 0, 0
