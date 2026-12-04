INSERT OR IGNORE INTO plugin_submissions (
  id, plugin_id, plugin_name, plugin_version, repository, branch, commit_sha,
  manifest_json, instructions_text, status, submitted_at, reviewed_at, reviewer_note
) VALUES (
  '00000000-0000-4000-8000-000000000002',
  'katia-weather',
  'Katia Weather',
  '0.1.0',
  'gio09062009-droid/katia-extensions',
  'feature/katia-weather-example',
  'a3b7423808eaa5fcf4a33a078841de10d20d9525',
  '{"apiVersion":"katia.plugin/v1","id":"katia-weather","version":"0.1.0","name":"Katia Weather","description":"Plugin de demostración para consultar condiciones meteorológicas y pronósticos.","permissions":["weather.current.read","weather.forecast.read","location.coordinates.use"],"actions":[{"id":"get-current","name":"Consultar condiciones actuales","description":"Lee las condiciones actuales para coordenadas confirmadas por el usuario.","requiredPermissions":["weather.current.read","location.coordinates.use"]},{"id":"get-forecast","name":"Consultar pronóstico","description":"Lee el pronóstico diario para coordenadas confirmadas por el usuario.","requiredPermissions":["weather.forecast.read","location.coordinates.use"]}]}',
  'Plugin oficial de demostración. Usa Open-Meteo mediante adaptador de solo lectura, host y parámetros fijos, coordenadas confirmadas por el usuario, timeout y límite de respuesta.',
  'approved',
  datetime('now'),
  datetime('now'),
  'Conector oficial de prueba de Katia AI; solo lectura y permisos por acción.'
);
