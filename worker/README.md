# Katia Extensions API v0.4.0

API independiente para los motores de **Skills** y **Plugins** de Katia Extensions. Comparte Worker, D1 y autenticación administrativa, pero conserva validadores, rutas, tablas y límites de envío separados.

## Estado desplegado

- Worker: [katia-extensions-skills-api](https://katia-extensions-skills-api.gio09062009.workers.dev/)
- D1: `katia-extensions-skills`.
- Binding D1: `DB`.
- Skills rate limit: `SUBMISSION_LIMITER`, 8 solicitudes/60 segundos/IP.
- Plugins rate limit: `PLUGIN_SUBMISSION_LIMITER`, 8 solicitudes/60 segundos/IP.
- Secreto `ADMIN_TOKEN`: configurado como secreto del Worker. Su valor no está en el repositorio ni en el frontend.
- CORS: origen permitido `https://gio09062009-droid.github.io`.

## Verificación en vivo

- `GET /health` → HTTP 200, versión 0.2.0.
- `GET /api/skills/catalog` → HTTP 200, solo Skills aprobadas.
- `GET /api/plugins/catalog` → HTTP 200, solo Plugins aprobados.
- `GET /api/admin/submissions` sin token → HTTP 401.
- `GET /api/admin/plugin-submissions` sin token → HTTP 401.
- El navegador abrió el sitio de GitHub Pages y confirmó la conexión del catálogo de Skills.

Los catálogos están vacíos hasta que se reciban envíos y una persona administradora los apruebe. No se insertaron datos de prueba en la base desplegada.

## Arquitectura de datos

D1 contiene dos tablas independientes:

- `skill_submissions`: manifiesto `katia.skill.json`, instrucciones, versión, commit y estado.
- `plugin_submissions`: manifiesto `katia.plugin.json`, instrucciones, versión, commit y estado.

Ambas tablas guardan una instantánea fijada a un commit SHA de GitHub. Estados: `pending_review`, `approved`, `rejected`.

## Rutas

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/health` | Público | Estado y versión |
| POST | `/api/skills/submit` | Público + limitador Skills | Valida y registra una Skill |
| GET | `/api/skills/catalog` | Público | Lista solo Skills aprobadas |
| GET | `/api/admin/submissions?status=pending_review` | Bearer token | Lista envíos de Skills |
| PATCH | `/api/admin/submissions/{id}` | Bearer token | Aprueba/rechaza una Skill |
| POST | `/api/plugins/submit` | Público + limitador Plugins | Valida y registra un Plugin |
| GET | `/api/plugins/catalog` | Público | Lista solo Plugins aprobados |
| POST | `/api/plugins/execute` | Prueba ECDSA + Plugin instalado/activo | Valida acción y permisos; requiere adaptador oficial |
| GET | `/api/admin/plugin-submissions?status=pending_review` | Bearer token | Lista envíos de Plugins |
| PATCH | `/api/admin/plugin-submissions/{id}` | Bearer token | Aprueba/rechaza un Plugin |

## Manifiesto de Skill

Archivo raíz: `katia.skill.json`.

El manifiesto debe usar `manifest_version: "1.0"`, ID y versión válidos, punto de entrada `declarative` y un archivo interno `.md` o `.txt`. La API limita el manifiesto a 64 KiB y las instrucciones a 256 KiB.

## Manifiesto de Plugin

Archivo raíz: `katia.plugin.json`.

Campos admitidos:
- `provider`: nombre y sitio HTTPS opcional, sin credenciales.
- `auth.type`: `none`, `oauth2` o `api_key`. No se admiten secretos en el manifiesto.
- Contrato canónico `apiVersion: "katia.plugin/v1"`, compartido con SDK, Store y Runtime. El formato histórico `manifest_version: "1.0"` sigue aceptado para conectores heredados.
- `permissions`: lista de permisos declarados; las acciones canónicas usan `requiredPermissions` para declarar todos los permisos necesarios.
- `actions`: IDs, nombres, descripciones y permisos requeridos. En el importador GitHub legado, las acciones canónicas se normalizan a GET/read por defecto y las instrucciones se leen desde `instructions.md` en la raíz.
- El formato legado conserva `provider`, `auth`, `categories`, `capabilities`, acciones HTTP y `entrypoint`.

**Motor de ejecución (fase inicial):** `POST /api/plugins/execute` valida la identidad del dispositivo, que el Plugin siga aprobado, que esté instalado y activo, que la acción exista en el manifiesto y que todos sus permisos requeridos hayan sido concedidos. Se admiten listas `requiredPermissions` y el campo singular `permission` del formato legado. Las acciones de escritura exigen `confirmWrite: true`. El motor nunca toma dominios ni URLs desde el manifiesto.

Los adaptadores son una lista interna controlada por el Worker:
- **Open-Meteo**: condiciones actuales y pronóstico con host fijo `api.open-meteo.com`, coordenadas validadas, timeout y respuesta limitada. No admite URLs ni parámetros arbitrarios del cliente.
- **Google Calendar Reader**: solo lectura del calendario principal, con OAuth y refresh token cifrado en D1. No crea, edita ni elimina eventos.

### Google Calendar (OAuth 2.0, solo lectura)

Rutas:
- `POST /api/plugins/google-calendar/connect`: requiere prueba ECDSA del dispositivo, Plugin `google-calendar-reader` instalado y activo, y permiso `calendar.read`. Devuelve una URL de autorización de Google.
- `GET /oauth/google/callback`: callback OAuth fijo del Worker.
- `POST /api/plugins/execute` con `pluginId: "google-calendar-reader"` y `actionId: "list-events"`: consulta hasta 20 eventos próximos.

El conector usa exclusivamente el scope `https://www.googleapis.com/auth/calendar.readonly`. El refresh token se cifra con AES-GCM antes de guardarse en D1; la clave de cifrado y el secreto OAuth solo existen como secretos/variables privadas del Worker. La verificación usa `state`, PKCE S256, expiración de 10 minutos y callback fijo; el navegador nunca recibe tokens.

Secretos/variables requeridos en Cloudflare:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET` (secreto)
- `GOOGLE_REDIRECT_URI` (debe coincidir exactamente con la URI registrada en Google)
- `GOOGLE_TOKEN_ENCRYPTION_KEY` (secreto: 32 bytes aleatorios codificados en base64url)

Callback recomendado: `https://katia-extensions-skills-api.gio09062009.workers.dev/oauth/google/callback`.

Aplicar la migración `0004_google_calendar.sql` antes de desplegar. No desplegar hasta configurar los cuatro valores y revisar el OAuth consent screen. En modo externo de prueba de Google, solo las cuentas añadidas como test users pueden autorizar y los refresh tokens expiran a los 7 días; para uso público se requiere completar el proceso de publicación/verificación que corresponda. No se debe activar facturación ni cambiar el proyecto al nivel Scaled: mantener Google Workspace API en Standard Tier.

El manifiesto de referencia está en `examples/google-calendar-reader/`. Para instalarlo desde el catálogo, publicarlo como Plugin oficial mediante el flujo de revisión y aprobarlo. No se habilita automáticamente por existir el archivo de ejemplo.

Ejemplo: [examples/plugin/katia.plugin.json](../examples/plugin/katia.plugin.json).

## Enviar una extensión

Skill:

```json
{
  "repository": "owner/repo",
  "branch": "main"
}
```

Enviar el mismo cuerpo a `POST /api/skills/submit`.

Plugin: enviar el mismo cuerpo a `POST /api/plugins/submit`. La API busca `katia.plugin.json` en la raíz del repositorio y descarga el punto de entrada indicado.

La rama se resuelve desde el feed público Atom de GitHub a un commit SHA antes de leer los archivos. Los archivos se descargan desde `raw.githubusercontent.com` usando ese SHA, de modo que el contenido queda fijado y el Worker no depende de las cuotas anónimas de la API REST. La API vuelve a validar todo; el análisis del navegador no se considera una validación autoritativa.

## Moderación

Las rutas privadas requieren:

`Authorization: Bearer <ADMIN_TOKEN>`

Aprobar:

```json
{
  "decision": "approved",
  "note": "Revisión manual completada."
}
```

Rechazar:

```json
{
  "decision": "rejected",
  "note": "Motivo de rechazo."
}
```

El endpoint de revisión solo cambia un envío que todavía esté en `pending_review`. La aprobación publica la ficha en el catálogo; no instala ni ejecuta la extensión.

El panel visual de moderación está en la interfaz pública bajo **Administración**; las rutas siguen protegidas por Bearer token. Nunca poner el token en el frontend, el repositorio o una URL.


## Panel privado de moderación

La interfaz de GitHub Pages incluye **Administración**. El panel:
- Consulta las colas de Skills y Plugins pendientes.
- Muestra manifiesto e instrucciones como texto no ejecutable.
- Permite aprobar o rechazar un envío.
- Exige una nota para rechazar.
- Mantiene el token solo en memoria de la página; lo borra al salir o recargar y no lo guarda en `localStorage`.

El secreto inicial `ADMIN_TOKEN` fue generado automáticamente y su valor no se puede recuperar desde Cloudflare. Antes del primer acceso, el propietario debe reemplazarlo en Cloudflare por un valor aleatorio propio de al menos 32 caracteres y usar ese mismo valor en el panel. Nunca ponerlo en el frontend, repositorio, URL ni chat.

## Instalación de Plugins

La API de Plugins incorpora rutas protegidas por prueba de dispositivo ECDSA P-256, con desafíos de 120 segundos, firma vinculada al método, ruta y contenido de cada acción, y uso único. La nueva ruta de ejecución reutiliza esta prueba y verifica el estado aprobado/activo y los permisos en D1 antes de considerar un adaptador. Las instalaciones se guardan en D1 por dispositivo y Plugin; solo se permiten versiones aprobadas y permisos incluidos en el manifiesto. Toda instalación empieza desactivada. Se puede listar, activar, desactivar y desinstalar. La clave privada permanece en IndexedDB del navegador.

La instalación registra el paquete declarativo y comienza desactivada; no descarga ni ejecuta código del repositorio. La ruta de ejecución solo delega acciones a adaptadores oficiales compilados en el Worker. Open-Meteo y Google Calendar están implementados en esta rama; otros Plugins sin adaptador oficial siguen respondiendo `501 ADAPTER_NOT_CONFIGURED`. Los conectores requieren configuración y pruebas en staging antes de cualquier despliegue.

## Límites y seguridad

- Repositorios públicos, activos y no archivados.
- Manifiestos: máximo 64 KiB.
- Instrucciones: máximo 256 KiB.
- Cuerpo de envío: máximo 4 KiB.
- Rate limit separado para Skills y Plugins.
- Commit SHA fijado para evitar cambios de rama después de la revisión.
- CORS público sin credenciales para rutas de catálogo, envío y prueba de dispositivo; CORS administrativo limitado al origen oficial de GitHub Pages.
- Solo extensiones aprobadas aparecen en los catálogos públicos.
- Sin ejecución de código externo, instalación de paquetes ni llamadas genéricas a proveedores. Los secretos OAuth solo los usa el adaptador oficial de Google Calendar y no se entregan a Plugins.
- El motor rechaza acciones no declaradas, permisos no concedidos y escrituras sin confirmación.
- Los adaptadores oficiales son internos y no pueden definir su host los manifiestos.
- Moderación privada con secreto y panel visual en GitHub Pages.
- El contenido enviado es no confiable y debe revisarse antes de aprobarlo.

## Migraciones

- `migrations/0001_initial.sql`: tabla `skill_submissions`.
- `migrations/0002_plugins.sql`: tabla `plugin_submissions`.
- `migrations/0003_plugin_installs.sql`: desafíos ECDSA de un solo uso e instalaciones por dispositivo.

Las migraciones `0001`, `0002` y `0003` están aplicadas en la base D1 independiente de Katia Extensions.

## Pruebas

Con Node.js 22:

```sh
npm test
```

Las pruebas cubren validación de manifiestos, rutas, CORS, límites de envíos, instantáneas GitHub simuladas, protección administrativa y revisión de Skills y Plugins.
