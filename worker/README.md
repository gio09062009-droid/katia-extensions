# Skills API — Katia Extensions

Backend independiente para recibir Skills declarativas desde GitHub, guardar una copia inmutable de la versión enviada y ponerla en una cola de revisión humana.

## Estado

Código preparado; **todavía no desplegado**. No crea recursos ni modifica Workers, D1 o proyectos de Katia AI existentes.

## Arquitectura

- Cloudflare Worker: API HTTP.
- Cloudflare D1: metadatos, manifiesto, instrucciones y estado de revisión.
- GitHub API pública: lectura del repositorio y resolución de un commit SHA.
- Rate Limiting binding: obligatorio para aceptar envíos.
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

## Configuración previa al despliegue

1. Crear un Worker nuevo llamado `katia-extensions-skills-api`; no reutilizar `katia-braine` ni `katia-skills`.
2. Crear una base D1 nueva llamada `katia-extensions-skills`.
3. Ejecutar la migración `migrations/0001_initial.sql`.
4. Configurar el binding D1 con el nombre `DB`.
5. Configurar un Rate Limiting binding llamado `SUBMISSION_LIMITER` y una política conservadora. Sin este binding, el endpoint de envíos responde `503`.
6. Guardar un secreto `ADMIN_TOKEN` de al menos 32 caracteres. No compartirlo ni incluirlo en el frontend.
7. Configurar `ALLOWED_ORIGINS` con el origen exacto del sitio que vaya a usar esta API.
8. Revisar CORS, límites y registros; luego probar en un entorno de prueba antes de conectar el frontend.

`wrangler.example.toml` es una plantilla con un ID de D1 ficticio; no se puede desplegar tal cual. No contiene secretos.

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

