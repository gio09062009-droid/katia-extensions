CREATE TABLE IF NOT EXISTS plugin_submissions (
  id TEXT PRIMARY KEY,
  plugin_id TEXT NOT NULL,
  plugin_name TEXT NOT NULL,
  plugin_version TEXT NOT NULL,
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  commit_sha TEXT NOT NULL CHECK(length(commit_sha) = 40),
  manifest_json TEXT NOT NULL,
  instructions_text TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending_review', 'approved', 'rejected')),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewer_note TEXT,
  UNIQUE(plugin_id, plugin_version, repository, commit_sha)
);
CREATE INDEX IF NOT EXISTS idx_plugin_submissions_status_date ON plugin_submissions(status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_plugin_submissions_catalog ON plugin_submissions(status, reviewed_at);
