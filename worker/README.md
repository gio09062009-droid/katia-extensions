# Skills API — Katia Extensions

Backend independiente para recibir Skills declarativas desde GitHub, guardar una copia inmutable de la versión enviada y ponerla en una cola de revisión humana.

## Estado desplegado

- Worker: [katia-extensions-skills-api](https://katia-extensions-skills-api.gio09062009.workers.dev/)
- D1: `katia-extensions-skills` (migración `0001_initial.sql` aplicada).
- Binding D1: `DB`.
- Rate Limiting binding: `SUBMISSION_LIMITER` — 8 solicitudes por 60 segundos por IP.
- Secreto `ADMIN_TOKEN`: configurado como secreto del Worker; su valor no se guarda en el repositorio.
- CORS: permite el origen `https://gio09062009-droid.github.io`.

Comprobaciones en vivo:
- `GET /health` → HTTP 200.
- `GET /api/skills/catalog` → HTTP 200; devuelve catálogo vacío mientras no haya publicaciones aprobadas.
- `GET /api/admin/submissions` sin token → HTTP 401.

El frontend todavía no está conectado. No se ha enviado ni aprobado ninguna Skill durante estas pruebas. Los Workers existentes de Katia AI (`katia-braine` y `katia-skills`) y la D1 existente no fueron modificados.

## Arquitectura

- Cloudflare Worker: API HTTP.
- Cloudflare D1: metadatos, manifiesto, instrucciones y estado de revisión.
- GitHub API pública: lectura del repositorio y resolución de un commit SHA.
- Rate Limiting binding: limita los envíos públicos.
- `ADMIN_TOKEN`: secreto del Worker para las rutas privadas de moderación.

La API guarda el contenido leído desde el commit SHA exacto, no desde una rama que pueda cambiar después. Solo admite manifiestos `katia.skill.json` con punto de entrada declarativo `.md` o `.txt`. No ejecuta código ni instala paquetes.

## Rutas

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/health` | Público | Estado básico del servicio |
| POST | `/api/skills/submit` | Público + rate limit | Analiza y registra un envío como `pending_review` |
| GET | `/api/skills/catalog` | Público | Devuelve únicamente envíos aprobados |
| GET | `/api/admin/submissions?status=pending_review` | Bearer token | Lista envíos para revisión |
| PATCH | `/api/admin/submissions/{id}` | Bearer token | Aprueba o rechaza un envío |

### Enviar una Skill

Cuerpo JSON:

```json
{
  "repository": "gio09062009-droid/katia-skill-demo",
  "branch": "main"
}
```

La rama puede omitirse para usar la rama predeterminada. La API valida el repositorio público, resuelve el commit, descarga el manifiesto y el punto de entrada, valida el formato y guarda una instantánea. La respuesta incluye el ID del envío y su estado.

### Revisar un envío

La ruta privada requiere `Authorization: Bearer <ADMIN_TOKEN>`.

Cuerpo para aprobar:

```json
{
  "decision": "approved",
  "note": "Revisión manual completada."
}
```

Para rechazar, usar `"decision": "rejected"` y explicar el motivo en `note`.

La aprobación hace que la entrada aparezca en el catálogo público; **no instala ni ejecuta la Skill en Katia**.

## Configuración y despliegue

Los recursos independientes ya están creados en Cloudflare. Para reproducir el despliegue en otra cuenta:

1. Crear un Worker nuevo llamado `katia-extensions-skills-api`.
2. Crear una base D1 nueva llamada `katia-extensions-skills`.
3. Ejecutar la migración `migrations/0001_initial.sql`.
4. Configurar el binding D1 con el nombre `DB`.
5. Configurar un Rate Limiting binding llamado `SUBMISSION_LIMITER`.
6. Guardar un secreto `ADMIN_TOKEN` de al menos 32 caracteres. No compartirlo ni incluirlo en el frontend.
7. Configurar `ALLOWED_ORIGINS` con el origen exacto del sitio que vaya a usar esta API.
8. Probar las rutas antes de conectar el frontend.

`wrangler.example.toml` es una plantilla de referencia. No contiene secretos.

## Límites y seguridad

- Solo repositorios públicos, activos y no archivados.
- Solo punto de entrada declarativo Markdown o texto.
- Manifiesto máximo: 64 KiB.
- Instrucciones máximas: 256 KiB.
- Cuerpo de envío máximo: 4 KiB.
- Los archivos se leen desde el commit SHA resuelto para evitar cambios de rama durante el análisis.
- Los permisos declarados se guardan para revisión; no se conceden ni se ejecutan.
- Envíos duplicados del mismo ID, versión, repositorio y commit se rechazan.
- Moderación privada con secreto; no hay panel de administración todavía.
- La revisión humana es obligatoria antes de aparecer en el catálogo.
- La API no implementa todavía instalación, desinstalación, sincronización de cuentas, ejecución de Skills ni motor de Plugins.

## Pruebas

Desde esta carpeta, con Node.js 22:

```sh
npm test
```

Las pruebas cubren formato de repositorio, rama, manifiesto declarativo, rutas, permisos y comparación del token. El workflow del repositorio también ejecuta comprobaciones de sintaxis y estas pruebas.
