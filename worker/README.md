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
- `permissions`, `categories`, `capabilities`: listas de texto limitadas.
- `actions`: 1 a 30 acciones con ID único, descripción, método HTTP, ruta relativa y riesgo.
- `entrypoint`: instrucciones declarativas internas `.md` o `.txt`.

Las rutas de acciones no aceptan dominios externos, query strings, fragmentos ni traversal. GET debe ser `read`; los demás métodos deben declararse `write`. Se rechazan campos desconocidos para evitar que se oculten credenciales o código.

**Motor de ejecución (fase inicial):** `POST /api/plugins/execute` valida la identidad del dispositivo, que el Plugin siga aprobado, que esté instalado y activo, que la acción exista en el manifiesto y que su permiso haya sido concedido. Las acciones de escritura exigen `confirmWrite: true`. Cada acción puede declarar `permission`; si omite ese campo, solo se infiere cuando el Plugin declara exactamente un permiso. El motor nunca toma dominios ni URLs desde el manifiesto.

Los adaptadores son una lista interna controlada por el Worker. **Actualmente no hay adaptadores de proveedores habilitados**, por lo que la ruta devuelve `501 ADAPTER_NOT_CONFIGURED` después de validar la solicitud. No se hacen llamadas externas ni se aceptan hosts, código o credenciales aportados por el Plugin. La conexión real de calendario requiere elegir un proveedor y completar su autenticación segura.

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

La instalación registra el paquete declarativo; no ejecuta código del repositorio. La ruta de ejecución ya aplica controles, pero permanece cerrada con `501 ADAPTER_NOT_CONFIGURED` hasta que se habilite un adaptador oficial de proveedor. La conexión real y la gestión segura de credenciales requieren una fase de conectores/OAuth independiente.

## Límites y seguridad

- Repositorios públicos, activos y no archivados.
- Manifiestos: máximo 64 KiB.
- Instrucciones: máximo 256 KiB.
- Cuerpo de envío: máximo 4 KiB.
- Rate limit separado para Skills y Plugins.
- Commit SHA fijado para evitar cambios de rama después de la revisión.
- CORS público sin credenciales para rutas de catálogo, envío y prueba de dispositivo; CORS administrativo limitado al origen oficial de GitHub Pages.
- Solo extensiones aprobadas aparecen en los catálogos públicos.
- Sin ejecución de código externo, instalación de paquetes, acceso a credenciales ni llamadas genéricas a proveedores.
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
