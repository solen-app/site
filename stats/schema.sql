CREATE TABLE IF NOT EXISTS download_daily (
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('macos', 'windows', 'windows-portable', 'linux')),
  kind TEXT NOT NULL CHECK (kind IN ('start', 'partial', 'range_error', 'failed')),
  total INTEGER NOT NULL CHECK (total > 0),
  PRIMARY KEY (day, version, platform, kind)
);

CREATE TABLE IF NOT EXISTS github_snapshots (
  day TEXT NOT NULL,
  asset_id INTEGER NOT NULL,
  version TEXT NOT NULL,
  platform TEXT NOT NULL,
  name TEXT NOT NULL,
  downloads INTEGER NOT NULL CHECK (downloads >= 0),
  observed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (day, asset_id),
  UNIQUE (day, version, platform)
);

CREATE TABLE IF NOT EXISTS download_tracking (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at TEXT NOT NULL
);
