-- 013: anonymous aggregate search counts (replaces per-search rows)
--
-- STATUS: written 2026-11-28, NOT YET APPLIED. Review, then apply.
--
-- WHY
--   The app promises "no accounts, no stored location history, anonymous
--   aggregate statistics only". search_logs broke that: one row per search
--   with origin and destination rounded to ~1 km plus an exact timestamp, so
--   a "my location" search roughly reveals where someone was, and when.
--
-- WHAT THIS DOES (additive only; nothing is dropped or deleted here)
--   - search_counts: one row per (Manila day, hour, origin station,
--     destination station) holding a COUNT. Stations, not coordinates: the
--     app records the station a route boards at and the one it ends at.
--     No coordinates, no IP, no user or device id, no per-search row.
--   - increment_search_count(): the only write path. Executable by the
--     service role only (the /api/v1/routes/plan handler); anon and
--     authenticated can neither call it nor touch the table.
--   - RLS enabled with NO policies = deny-all for anon/authenticated.
--
-- Cleanup of the old search_logs rows is a separate, reviewed step
-- (supabase/sql/2026-11-28_privacy_cleanup.sql), not part of this file.
--
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS public.search_counts (
  day            date     NOT NULL,
  hour           smallint NOT NULL CHECK (hour BETWEEN 0 AND 23),
  origin_stop_id bigint   NOT NULL REFERENCES public.stops(id) ON DELETE CASCADE,
  dest_stop_id   bigint   NOT NULL REFERENCES public.stops(id) ON DELETE CASCADE,
  count          integer  NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (day, hour, origin_stop_id, dest_stop_id)
);

COMMENT ON TABLE public.search_counts IS
  'Anonymous aggregate route-search counts per Manila day/hour and station pair. No coordinates, IPs or identifiers.';

-- RLS: enabled, no policies -> anon/authenticated get nothing. The service
-- role (server only) bypasses RLS.
ALTER TABLE public.search_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.search_counts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.increment_search_count(
  p_origin_stop_id bigint,
  p_dest_stop_id   bigint,
  p_at             timestamptz DEFAULT now()
) RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.search_counts AS sc (day, hour, origin_stop_id, dest_stop_id, count)
  VALUES (
    (p_at AT TIME ZONE 'Asia/Manila')::date,
    EXTRACT(HOUR FROM p_at AT TIME ZONE 'Asia/Manila')::smallint,
    p_origin_stop_id,
    p_dest_stop_id,
    1
  )
  ON CONFLICT (day, hour, origin_stop_id, dest_stop_id)
  DO UPDATE SET count = sc.count + 1;
$$;

REVOKE ALL ON FUNCTION public.increment_search_count(bigint, bigint, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_search_count(bigint, bigint, timestamptz) TO service_role;
