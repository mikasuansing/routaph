-- 010: one name format for stations, and one record per physical station
--
-- STATUS: APPLIED to production 2026-11-28 (via the Supabase SQL editor;
-- verified: 120 stops, 0 duplicate names, Route 3 + Katipunan jeepney point
-- at the LRT-2 station records). Data-only (no schema change).
-- Re-running is harmless: every step is guarded and becomes a no-op.
-- The merge list is a session temp table (not ON COMMIT DROP), because the
-- Supabase SQL editor may commit statement by statement.
--
-- FORMAT: "<Station name> (<Line>)", e.g. "Boni (MRT-3)", "Cubao (LRT-2)",
-- "Ayala (Carousel)". Jeepney and Route 3 street stops keep their names.
--
-- MERGES: 12 bus/jeepney stops that sit at (16-150 m from) an LRT-2
-- station are the same physical place, so the route is pointed at the
-- station's record and the duplicate is deleted. Search then shows each
-- station once.
--
-- NOT MERGED, on purpose: EDSA Carousel stops vs MRT-3 stations. They are
-- separate busway platforms 65-895 m apart (Kamuning <-> GMA-Kamuning is
-- 895 m). Merging would hide a real walk. They get distinct names instead.
--
-- After running: the app's graph cache refreshes within 5 minutes.
-- The code seed (lib/routing/graph.ts) mirrors this (checked name by name).

BEGIN;

-- ── 1. Merges: repoint references, then delete the duplicate ───────────────
CREATE TEMP TABLE IF NOT EXISTS station_merge (dup_id bigint PRIMARY KEY, keep_id bigint NOT NULL);
TRUNCATE station_merge;
INSERT INTO station_merge (dup_id, keep_id) VALUES
  (507, 306),  -- LRT Antipolo Station            -> Antipolo (LRT-2)
  (510, 305),  -- LRT Marikina-Pasig Station      -> Marikina-Pasig (LRT-2)
  (512, 304),  -- LRT Santolan Station            -> Santolan (LRT-2)
  (516, 303),  -- LRT Katipunan Station           -> Katipunan (LRT-2)
  (518, 313),  -- LRT Anonas Station              -> Anonas (LRT-2)
  (521, 302),  -- LRT Araneta Center-Cubao Station-> Cubao (LRT-2)
  (523, 312),  -- LRT Betty Go-Belmonte Station   -> Betty Go-Belmonte (LRT-2)
  (526, 311),  -- LRT Gilmore Station             -> Gilmore (LRT-2)
  (527, 310),  -- LRT J. Ruiz Station             -> J. Ruiz (LRT-2)
  (530, 309),  -- LRT V. Mapa Station             -> V. Mapa (LRT-2)
  (535, 307),  -- LRT Legarda Station             -> Legarda (LRT-2)
  (9,   303);  -- Katipunan LRT (jeepney stop)    -> Katipunan (LRT-2)

-- Safety: the kept station must exist and must not already be on the
-- duplicate's route (that would make the route visit it twice).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM station_merge m
    JOIN route_stops a ON a.stop_id = m.dup_id
    JOIN route_stops b ON b.route_id = a.route_id AND b.stop_id = m.keep_id
  ) THEN
    RAISE EXCEPTION 'merge would put a station on the same route twice; aborting';
  END IF;
END $$;

UPDATE route_stops rs SET stop_id = m.keep_id
FROM station_merge m WHERE rs.stop_id = m.dup_id;

UPDATE crowd_reports cr SET stop_id = m.keep_id
FROM station_merge m WHERE cr.stop_id = m.dup_id;

DELETE FROM stops s USING station_merge m
WHERE s.id = m.dup_id
  AND NOT EXISTS (SELECT 1 FROM route_stops rs WHERE rs.stop_id = s.id);

-- ── 2. Renames ──────────────────────────────────────────────────────────────
UPDATE stops s SET name = v.new_name
FROM (VALUES
  -- MRT-3
  (201, 'North Avenue (MRT-3)'),
  (202, 'Quezon Avenue (MRT-3)'),
  (203, 'GMA-Kamuning (MRT-3)'),
  (204, 'Cubao (MRT-3)'),
  (205, 'Ortigas (MRT-3)'),
  (206, 'Shaw Boulevard (MRT-3)'),
  (207, 'Boni (MRT-3)'),
  (208, 'Guadalupe (MRT-3)'),
  (209, 'Buendia (MRT-3)'),
  (210, 'Ayala (MRT-3)'),
  (211, 'Magallanes (MRT-3)'),
  (212, 'Taft Avenue (MRT-3)'),
  -- 213 'Santolan-Annapolis (MRT-3)' already correct
  -- LRT-2
  (301, 'Recto (LRT-2)'),
  (307, 'Legarda (LRT-2)'),
  (308, 'Pureza (LRT-2)'),
  (309, 'V. Mapa (LRT-2)'),
  (310, 'J. Ruiz (LRT-2)'),
  (311, 'Gilmore (LRT-2)'),
  (312, 'Betty Go-Belmonte (LRT-2)'),
  (313, 'Anonas (LRT-2)'),
  (305, 'Marikina-Pasig (LRT-2)'),
  (306, 'Antipolo (LRT-2)'),
  -- 302 Cubao, 303 Katipunan, 304 Santolan (LRT-2) already correct
  -- LRT-1
  (441, 'Dr. Santos (LRT-1)'),
  (440, 'Ninoy Aquino Avenue (LRT-1)'),
  (438, 'MIA Road (LRT-1)'),
  (437, 'Redemptorist-Aseana (LRT-1)'),
  (401, 'Baclaran (LRT-1)'),
  (403, 'Libertad (LRT-1)'),
  (404, 'Gil Puyat (LRT-1)'),
  (405, 'Vito Cruz (LRT-1)'),
  (406, 'Quirino (LRT-1)'),
  (407, 'Pedro Gil (LRT-1)'),
  (408, 'UN Avenue (LRT-1)'),
  (409, 'Central Terminal (LRT-1)'),
  (410, 'Carriedo (LRT-1)'),
  (411, 'Doroteo Jose (LRT-1)'),
  (412, 'Bambang (LRT-1)'),
  (413, 'Tayuman (LRT-1)'),
  (414, 'Blumentritt (LRT-1)'),
  (415, 'Abad Santos (LRT-1)'),
  (416, 'R. Papa (LRT-1)'),
  (417, '5th Avenue (LRT-1)'),
  (420, 'Fernando Poe Jr. (LRT-1)'),
  -- 439 PITX, 402 EDSA, 418 Monumento, 419 Balintawak (LRT-1) already correct
  -- EDSA Carousel
  (1,   'Monumento (Carousel)'),
  (421, 'Bagong Barrio (Carousel)'),
  (2,   'Balintawak (Carousel)'),
  (422, 'Kaingin Road (Carousel)'),
  (423, 'Roosevelt (Carousel)'),
  (424, 'SM North EDSA (Carousel)'),
  (425, 'North Avenue (Carousel)'),
  (426, 'Philam (Carousel)'),
  (427, 'Quezon Avenue (Carousel)'),
  (3,   'Kamuning (Carousel)'),
  (428, 'Nepa Q-Mart (Carousel)'),
  (4,   'Main Avenue (Carousel)'),
  (429, 'Santolan (Carousel)'),
  (5,   'Ortigas (Carousel)'),
  (6,   'Guadalupe (Carousel)'),
  (430, 'Buendia (Carousel)'),
  (7,   'Ayala (Carousel)'),
  (431, 'Tramo (Carousel)'),
  (8,   'Taft Avenue (Carousel)'),
  (432, 'Roxas Boulevard (Carousel)'),
  (433, 'SM Mall of Asia (Carousel)'),
  (434, 'DFA-Aseana (Carousel)'),
  (435, 'Ayala Malls Manila Bay (Carousel)'),
  (436, 'PITX (Carousel)')
) AS v(id, new_name)
WHERE s.id = v.id AND s.name IS DISTINCT FROM v.new_name;

-- The catalog keys stops by name: names must stay globally unique.
DO $$
BEGIN
  IF EXISTS (SELECT name FROM stops GROUP BY name HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'duplicate stop names after rename; aborting';
  END IF;
END $$;

DROP TABLE IF EXISTS station_merge;

COMMIT;
