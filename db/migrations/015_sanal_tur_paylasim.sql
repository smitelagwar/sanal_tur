-- 015_sanal_tur_paylasim.sql
-- Giriş gerektirmeyen, süresi ve iptali yönetilebilir kısa 3B Sanal Tur paylaşım bağlantıları (/t/[token]).
-- muhendislik-site (/p/[token] ve /b/[token]) misafir paylaşım deseniyle birebir uyumludur.

CREATE TABLE IF NOT EXISTS sanal_tur_paylasimlar (
  token TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('room', 'unit', 'project')),
  room_id INTEGER,
  lighting TEXT NOT NULL DEFAULT 'day' CHECK (lighting IN ('day', 'night')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sanal_tur_paylasimlar_project
  ON sanal_tur_paylasimlar (project_slug, revoked_at, created_at DESC);
