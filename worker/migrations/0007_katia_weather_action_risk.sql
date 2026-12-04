-- Ensure the approved built-in Katia Weather actions declare an explicit
-- read-only HTTP policy. The runtime intentionally rejects actions without it.
UPDATE plugin_submissions
SET
  manifest_json = json_set(
    manifest_json,
    '$.actions[0].method', 'GET',
    '$.actions[0].risk', 'read',
    '$.actions[1].method', 'GET',
    '$.actions[1].risk', 'read'
  ),
  reviewed_at = datetime('now'),
  reviewer_note = 'Corrección de política: acciones Open-Meteo explícitamente GET/read.'
WHERE plugin_id = 'katia-weather'
  AND plugin_version = '0.1.0'
  AND status = 'approved'
  AND json_valid(manifest_json);
