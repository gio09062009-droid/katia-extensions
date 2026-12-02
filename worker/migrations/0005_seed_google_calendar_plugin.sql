INSERT OR IGNORE INTO plugin_submissions (
  id, plugin_id, plugin_name, plugin_version, repository, branch, commit_sha,
  manifest_json, instructions_text, status, submitted_at, reviewed_at, reviewer_note
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  'google-calendar-reader',
  'Google Calendar Reader',
  '1.0.0',
  'gio09062009-droid/katia-extensions',
  'feature/plugin-action-engine',
  'b32d0a41c81c33e97c780ef337d1d1e8aec48b29',
  '{"manifest_version":"1.0","id":"google-calendar-reader","name":"Google Calendar Reader","version":"1.0.0","description":"Consulta eventos próximos de Google Calendar. Solo lectura.","provider":{"name":"Google","website":"https://calendar.google.com"},"auth":{"type":"oauth2"},"permissions":["calendar.read"],"categories":["productivity"],"capabilities":["calendar.events.list"],"actions":[{"id":"list-events","name":"Listar próximos eventos","description":"Consulta los próximos eventos del calendario principal.","method":"GET","path":"/calendar/v3/calendars/primary/events","risk":"read","permission":"calendar.read"}],"entrypoint":{"type":"declarative","path":"instructions.md"}}',
  'Plugin oficial de solo lectura. El adaptador está incluido en el Worker; requiere configurar OAuth antes de utilizarlo.',
  'approved',
  datetime('now'),
  datetime('now'),
  'Conector oficial inicial de Katia Extensions; solo lectura.'
);
