-- 016_tour_pack_layouts.sql
-- Multi-project encrypted layout storage for TourPack v1 scenes.
-- Existing selvi_layouts remains untouched for 100% backward compatibility
-- with mustafa-selvi production records.

CREATE TABLE IF NOT EXISTS tour_layouts (
  user_id       UUID        NOT NULL REFERENCES belge_account_users(id) ON DELETE CASCADE,
  project_id    TEXT        NOT NULL,
  scene_version TEXT        NOT NULL DEFAULT 'v1',
  version       INTEGER     NOT NULL DEFAULT 1,
  payload       TEXT        NOT NULL,
  last_room_id  INTEGER,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, project_id)
);

CREATE INDEX IF NOT EXISTS tour_layouts_project_idx
  ON tour_layouts (project_id, updated_at DESC);
