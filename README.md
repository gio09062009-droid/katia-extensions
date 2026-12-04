# Katia Extensions

Centro independiente para reunir **Skills** y **Plugins** de Katia desde una sola interfaz.

## Sitio

- Web: https://gio09062009-droid.github.io/katia-extensions/
- Worker API: https://katia-extensions-skills-api.gio09062009.workers.dev/

GitHub Pages está publicado desde `main` / raíz. La interfaz se abrió en navegador y se verificó la conexión de ambos catálogos con la API.

## Estado real del proyecto

- [x] Repositorio separado de Katia AI.
- [x] Interfaz móvil con dos accesos: **Implementar Skill** y **Implementar Plugin**.
- [x] GitHub Pages publicado.
- [x] API de Skills desplegada.
- [x] Motor de Plugins declarativo independiente dentro de la API (rutas, validación, tabla y límite de envíos propios).
- [x] Primera fase del motor de acciones: identidad ECDSA, estado de instalación/aprobación, permisos y confirmación explícita de escrituras.
- [x] Primer adaptador oficial: Google Calendar de solo lectura (implementación en rama; pendiente configurar OAuth y desplegar).
- [x] D1 independiente y migraciones aplicadas.
- [x] Importación desde GitHub y envío a revisión para Skills.
- [x] Importación desde GitHub y envío a revisión para Plugins.
- [x] Catálogos públicos conectados: solo muestran elementos aprobados.
- [x] Ejemplo de manifiesto declarativo de Plugin.
- [x] Panel visual privado para revisar y aprobar/rechazar envíos.
- [x] Pruebas automáticas de sintaxis, validación, envíos, moderación y CORS.
- [ ] Instalación real y sincronización de Skills/Plugins con Katia AI.
- [ ] Sistema de cuentas, sincronización visitante/registrado y permisos en ejecución.
- [ ] Integración futura con Katia AI, en una fase separada y con autorización específica.

## Flujo de Skills

1. Desde **Implementar Skill**, se ingresa un repositorio público y una rama.
2. La interfaz analiza preliminarmente `katia.skill.json` y las instrucciones declarativas.
3. Al pulsar **Enviar a revisión**, la API vuelve a validar el repositorio y fija la versión a un commit SHA inmutable.
4. La API guarda el manifiesto y las instrucciones en D1 con estado `pending_review`.
5. El catálogo público muestra únicamente envíos con estado `approved`.

Formato: `katia.skill.json` con punto de entrada declarativo `.md` o `.txt`.

## Primer conector oficial: Google Calendar

El adaptador `google-calendar-reader` consulta próximos eventos mediante Google Calendar API REST y solicita solo el scope `calendar.readonly`. No crea, edita ni elimina eventos. Los tokens de renovación se cifran en el Worker antes de guardarse en D1.

Google Calendar API puede usarse sin cargos en el nivel Standard y no requiere asociar una cuenta de facturación. Mantendremos ese nivel; no activaremos el nivel Scaled ni servicios de pago. La cuota estándar tiene límites de uso. <https://developers.google.com/workspace/calendar/api/guides/quotas>

Antes de conectar una cuenta faltan tareas de configuración manual: crear el cliente OAuth de tipo aplicación web, registrar el callback del Worker, añadir los secretos privados a Cloudflare y aplicar la migración `0004_google_calendar.sql`. En modo de prueba externo de Google, la cuenta debe añadirse como test user y el refresh token caduca a los 7 días. <https://developers.google.com/identity/protocols/oauth2>

El manifiesto y las instrucciones de referencia están en [examples/google-calendar-reader](examples/google-calendar-reader/). El adaptador está en la rama de desarrollo; no está desplegado ni conectado a cuentas reales.

## Flujo de Plugins

1. Desde **Implementar Plugin**, se ingresa un repositorio público y una rama.
2. La interfaz analiza `katia.plugin.json`, proveedor, tipo de autenticación, permisos y acciones.
3. La API vuelve a validar, resuelve la rama mediante el feed público de commits de GitHub y fija el envío a un commit SHA inmutable.
4. D1 guarda el Plugin en una tabla separada, con estado `pending_review`.
5. El catálogo público muestra únicamente Plugins aprobados.

Formato canónico: `apiVersion: "katia.plugin/v1"`, compartido por SDK, Store y Runtime. Cada acción declara `requiredPermissions`; el validador comprueba que todos estén en la lista superior. El importador GitHub legado incorpora un adaptador de compatibilidad: agrega `instructions.md` como punto de entrada y limita las acciones sin metadatos de transporte a GET/read. El formato histórico `manifest_version: "1.0"` continúa aceptado para conectores OAuth heredados.

**Seguridad del motor actual:** no admite código ejecutable ni adaptadores de red genéricos. Las acciones se despachan únicamente a conectores oficiales fijados en el servidor. Open-Meteo usa un host y parámetros fijos; Google Calendar solicita solo lectura. Las instalaciones requieren consentimiento explícito por permiso. Los conectores están en rama de desarrollo y no se consideran operativos hasta completar CI, configuración y pruebas de staging.

Ejemplo de formato: [examples/plugin](examples/plugin/README.md).

## Backend y endpoints

Worker: `katia-extensions-skills-api` (API v0.4.0 en la rama de desarrollo). Infraestructura compartida, pero rutas, validadores, tablas y limitadores separados para Skills y Plugins.

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/health` | Público |
| POST | `/api/skills/submit` | Público + limitador Skills |
| GET | `/api/skills/catalog` | Público, solo aprobados |
| GET | `/api/admin/submissions` | Bearer token |
| PATCH | `/api/admin/submissions/{id}` | Bearer token |
| POST | `/api/plugins/submit` | Público + limitador Plugins |
| GET | `/api/plugins/catalog` | Público, solo aprobados |
| GET | `/api/admin/plugin-submissions` | Bearer token |
| PATCH | `/api/admin/plugin-submissions/{id}` | Bearer token |

D1: `katia-extensions-skills`, con tablas separadas `skill_submissions` y `plugin_submissions`. Los dos limitadores permiten 8 envíos por minuto por IP. La moderación usa el secreto privado `ADMIN_TOKEN`.

Documentación técnica: [worker/README.md](worker/README.md).

## Moderación inicial

El panel **Administración** consulta las colas privadas de Skills y Plugins y permite aprobar o rechazar cada envío. Rechazar exige una nota. La autenticación usa `ADMIN_TOKEN` por Bearer; no se persiste en `localStorage`.

El secreto inicial se generó automáticamente y Cloudflare no permite leerlo. Antes del primer acceso, el propietario debe reemplazarlo en Cloudflare por un valor aleatorio propio de al menos 32 caracteres y usar ese mismo valor en el panel. No compartirlo por chat ni guardarlo en el repositorio.

## Límites actuales (importante)

- Las instalaciones se registran en D1 por dispositivo y comienzan desactivadas. No descargan ni ejecutan código de repositorios.
- La ejecución solo se delega a adaptadores oficiales fijados en el Worker. No existe un runtime para ejecutar código arbitrario de terceros.
- Google Calendar cifra el refresh token con AES-GCM antes de guardarlo en D1; nunca lo guarda en el navegador ni en el manifiesto. Requiere secretos OAuth y migraciones configuradas en staging antes de usarlo.
- Open-Meteo no requiere credenciales y solo consulta el endpoint fijo de pronóstico con coordenadas confirmadas.
- El panel visual privado de moderación requiere configurar el secreto administrativo propio para iniciar sesión.
- No hay cuentas de usuario ni sincronización de instalaciones entre dispositivos.
- Todos los Plugins serán gratuitos, según la decisión del proyecto.
- No se han modificado `katia-braine`, `katia-skills`, la D1 antigua ni el sitio de producción de Katia AI.

## Pruebas

Desde `worker/`, con Node.js 22:

```sh
npm test
```

GitHub Actions comprueba la sintaxis del JavaScript del frontend y del Worker, las rutas API esperadas y las pruebas automatizadas.

## Principios

1. Mantener este proyecto y sus recursos separados de Katia AI.
2. Mantener motores, manifiestos, permisos y validadores distintos para Skills y Plugins.
3. Revisión humana obligatoria antes de publicar.
4. Plugins gratuitos.
5. No ejecutar código externo ni guardar credenciales dentro de manifiestos.
6. No habilitar instalación real ni integración con Katia AI sin revisión de seguridad y autorización específica.
