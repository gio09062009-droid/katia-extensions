CREATE TABLE IF NOT EXISTS plugin_device_challenges (
  challenge_id TEXT PRIMARY KEY,
  public_key_spki TEXT NOT NULL,
  context_hash TEXT NOT NULL CHECK(length(context_hash) = 64),
  message TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_plugin_device_challenges_expiry ON plugin_device_challenges(expires_at);

CREATE TABLE IF NOT EXISTS plugin_installs (
  device_id TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  plugin_version TEXT NOT NULL,
  repository TEXT NOT NULL,
  commit_sha TEXT NOT NULL CHECK(length(commit_sha) = 40),
  granted_permissions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK(status IN ('enabled','disabled')),
  installed_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(device_id, plugin_id)
);
CREATE INDEX IF NOT EXISTS idx_plugin_installs_device ON plugin_installs(device_id, status);
