# Katia Weather — paquete de demostración

Este directorio es un ejemplo dentro del repositorio del motor, no un repositorio publicable por sí mismo. Para usarlo como fuente de envío, copiá el contenido de esta carpeta a la raíz de un repositorio independiente: el Worker busca `katia.plugin.json` en la raíz y resuelve `instructions.md` desde allí.

## Archivos

- `katia.plugin.json`: manifiesto declarativo legado `manifest_version: "1.0"` con permisos requeridos por acción.
- `instructions.md`: propósito, permisos, datos previstos y límites.

## Estado

Es un ejemplo de desarrollo dentro de una rama separada. El manifiesto conserva el formato aceptado por el Worker legado y añade `requiredPermissions` por acción, que requiere la actualización experimental del motor. No está enviado al catálogo, aprobado, instalado ni conectado a Katia AI.

Antes de publicarlo se requiere integrar la validación de `requiredPermissions`, ejecutar las pruebas del adaptador Open-Meteo en CI y probar la integración completa en staging. El Worker de producción no debe recibir este ejemplo hasta aprobar esa migración.

No modificar Katia AI ni su Worker de producción desde este ejemplo.
