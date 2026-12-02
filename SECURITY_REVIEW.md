# Revisión técnica y de seguridad — Katia Extensions MVP

**Fecha:** 2026-12-02  
**Alcance:** sitio independiente, API Skills/Plugins, D1, importación GitHub, catálogos y moderación.  
**Tipo de revisión:** revisión técnica interna y pruebas automatizadas; no equivale a una auditoría externa de seguridad ni a una certificación de producción.

## Resultado

**Apto como MVP independiente para pruebas controladas**, con las limitaciones enumeradas al final. No se habilitó instalación ni ejecución de extensiones dentro de Katia AI.

## Componentes revisados

- Sitio: GitHub Pages, publicado desde `main` / raíz.
- API: Cloudflare Worker `katia-extensions-skills-api`, versión `0.2.0`.
- Base D1 independiente: `katia-extensions-skills`.
- Tablas separadas: `skill_submissions` y `plugin_submissions`.
- Limitadores separados: `SUBMISSION_LIMITER` y `PLUGIN_SUBMISSION_LIMITER`.
- Secreto administrativo: `ADMIN_TOKEN` como secreto del Worker.

## Controles revisados

### Skills
- Manifiesto `katia.skill.json` con lista permitida de campos.
- Punto de entrada limitado a instrucciones declarativas `.md` o `.txt`.
- Rechazo de campos desconocidos, rutas fuera del repositorio y puntos de entrada ejecutables.
- Repositorio público y activo.
- Rama resuelta a un commit SHA; archivos leídos desde ese SHA.
- Catálogo público limitado a registros aprobados.

### Plugins
- Manifiesto separado `katia.plugin.json` y validador independiente.
- Lista permitida de campos, proveedor HTTPS y autenticación declarada sin credenciales.
- Acciones HTTP declarativas, rutas relativas y nivel de riesgo obligatorio.
- Rechazo de dominios externos en rutas, traversal, query strings, código y campos desconocidos.
- Catálogo público limitado a registros aprobados.
- El Worker no ejecuta acciones ni llama a proveedores.

### Administración
- Rutas privadas protegidas por `Authorization: Bearer`.
- Sin token, ambas colas administrativas devuelven HTTP 401.
- Panel visual con revisión de Skills y Plugins.
- Rechazo exige motivo.
- El token se mantiene solo en memoria de la página y se borra al salir o recargar; no se escribe en `localStorage`.

### Red y almacenamiento
- CORS restringido al origen de GitHub Pages.
- Límites de tamaño para manifiestos, instrucciones y solicitudes.
- Límite separado de 8 envíos por minuto por IP para cada motor.
- No se depende de la API REST anónima de GitHub: se usa el feed público Atom para resolver commits y `raw.githubusercontent.com` para leer archivos fijados a SHA.
- Los envíos quedan en `pending_review`; no se publican automáticamente.

## Pruebas

- GitHub Actions: ejecución final correcta.
- **35 pruebas aprobadas, 0 fallidas.**
- Sintaxis del JavaScript del frontend y del Worker.
- Comprobaciones de rutas API, ausencia de diálogos nativos y no persistencia del token.
- Pruebas de validación, CORS, limitadores, instantáneas GitHub simuladas, colas y moderación.
- Pruebas controladas de envío real desde la interfaz para una Skill y un Plugin: ambas llegaron a `pending_review`; los registros temporales fueron eliminados después.
- Verificación en vivo posterior: `/health` HTTP 200; ambos catálogos HTTP 200; ambas rutas administrativas HTTP 401 sin credenciales.
- Conteo final D1: 0 envíos de Skills y 0 envíos de Plugins.

## Límites que siguen pendientes

1. El propietario debe reemplazar el `ADMIN_TOKEN` inicial por un valor aleatorio propio de al menos 32 caracteres desde Cloudflare y usarlo en **Administración**. El valor inicial no se puede recuperar ni se comparte.
2. Los botones de instalar/desinstalar son simulaciones locales; no descargan ni ejecutan nada.
3. No hay todavía instalación real, ejecución de acciones de Plugins, gestión de credenciales de proveedores ni aislamiento de runtime.
4. No hay sistema de cuentas ni sincronización visitante/registrado.
5. La integración con Katia AI queda para una fase separada, después de otra revisión y autorización específica.

## Protección de producción

Durante este trabajo no se modificaron:
- Worker `katia-braine`.
- Worker `katia-skills`.
- D1 antigua `katia-skills-registry`.
- Sitio de producción de Katia AI.

**Conclusión:** la base independiente de Katia Extensions (Skills + Plugins declarativos, revisión y catálogos) está implementada y verificada como MVP. No debe describirse como instalación real ni como integración completa con Katia AI hasta completar las fases pendientes.
