# Katia Extensions

Espacio independiente para reunir **Skills** y **Plugins** de Katia desde una sola interfaz.

## Sitio

- Web: https://gio09062009-droid.github.io/katia-extensions/
- API de Skills: https://katia-extensions-skills-api.gio09062009.workers.dev/

## Estado real

- [x] Repositorio separado de Katia AI.
- [x] Interfaz móvil con dos accesos: **Implementar Skill** y **Implementar Plugin**.
- [x] GitHub Pages configurado para publicar `main` desde la raíz.
- [x] API independiente de Skills desplegada en Cloudflare.
- [x] Base D1 independiente y migración aplicada.
- [x] Formulario conectado para enviar Skills a revisión.
- [x] Catálogo conectado: solo muestra Skills aprobadas.
- [x] CI para sintaxis del frontend y Worker, pruebas unitarias y verificaciones de integración.
- [ ] Publicación inicial de GitHub Pages y prueba de navegador pendientes de confirmación.
- [ ] Panel privado de moderación para aprobar/rechazar envíos.
- [ ] Instalación real y sincronización de Skills con Katia AI.
- [ ] Motor de Plugins separado.
- [ ] Integración con Katia AI, siempre en una fase posterior y con autorización propia.

## Flujo actual de Skills

1. Desde **Implementar Skill**, se ingresa un repositorio público y una rama de GitHub.
2. La interfaz hace un análisis preliminar del manifiesto `katia.skill.json` y de las instrucciones declarativas.
3. Al pulsar **Enviar a revisión**, la API vuelve a validar el repositorio y resuelve la rama a un commit SHA inmutable.
4. La API guarda una copia del manifiesto y las instrucciones en D1 con estado `pending_review`.
5. El catálogo público devuelve exclusivamente las Skills con estado `approved`.

El envío no publica automáticamente una Skill. La aprobación es una decisión administrativa y no instala ni ejecuta contenido en Katia.

## Backend independiente

- Worker: `katia-extensions-skills-api`.
- D1: `katia-extensions-skills`.
- Rutas: `GET /health`, `POST /api/skills/submit`, `GET /api/skills/catalog`, `GET /api/admin/submissions`, `PATCH /api/admin/submissions/{id}`.
- Seguridad: secreto administrativo en Cloudflare, límite de envíos y punto de entrada declarativo Markdown/texto.
- Documentación: [worker/README.md](worker/README.md).

## Límites actuales

- El catálogo solo presenta publicaciones aprobadas.
- Las marcas de instalar/desinstalar en la interfaz siguen siendo **simulaciones locales**. No descargan, ejecutan ni conectan una Skill a Katia AI.
- El panel privado de moderación todavía no existe; las rutas de administración están protegidas por secreto y no se exponen al navegador.
- El motor de Plugins todavía no está implementado.
- No se han modificado `katia-braine`, `katia-skills`, la D1 antigua ni el sitio de producción de Katia AI.

## Desarrollo y pruebas

Backend con Node.js 22:

```sh
cd worker
npm test
```

GitHub Actions valida la sintaxis del JavaScript incrustado en `index.html`, la sintaxis del Worker y las pruebas del backend.

## Principios

1. Mantener este proyecto y sus recursos separados de Katia AI.
2. Skills y Plugins usan motores, formatos y permisos distintos.
3. Cualquier publicación pasa por revisión humana.
4. Todos los Plugins serán gratuitos.
5. No ejecutar código externo en el navegador ni dentro de Katia.
6. No habilitar instalación real ni integración con Katia AI sin una revisión de seguridad y autorización específica.
