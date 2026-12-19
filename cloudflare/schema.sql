-- A primary key collision rejects simultaneous changes to the same revision.
CREATE TABLE IF NOT EXISTS versions (
  revision INTEGER PRIMARY KEY,
  editor TEXT NOT NULL,
  description TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
);
INSERT OR IGNORE INTO versions VALUES
  (0, 'System', 'Original roster', strftime('%Y-%m-%dT%H:%M:%fZ','now'), '{"overrides":{},"sources":{},"arrivals":[]}');
