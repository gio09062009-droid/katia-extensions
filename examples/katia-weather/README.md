# Katia Weather — paquete de demostración

Este directorio es un ejemplo dentro del repositorio del motor, no un repositorio publicable por sí mismo. Para usarlo como fuente de envío, copiá `katia.plugin.json` e `instructions.md` a la raíz de un repositorio independiente. El SDK y el Worker nuevo validan el contrato canónico; el importador GitHub legado usa un adaptador de compatibilidad que busca `instructions.md` en la raíz.

## Archivos

- `katia.plugin.json`: manifiesto canónico `apiVersion: "katia.plugin/v1"` del SDK con permisos requeridos por acción.
- `instructions.md`: propósito, permisos, datos previstos y límites.

## Estado

Es un ejemplo de desarrollo dentro de una rama separada. El manifiesto usa el contrato canónico del SDK. La importación mediante el Worker legado requiere el adaptador de compatibilidad del PR #2. No está enviado al catálogo, aprobado, instalado ni conectado a Katia AI.

Antes de publicarlo se requiere integrar la validación de `requiredPermissions`, ejecutar las pruebas del adaptador Open-Meteo en CI y probar la integración completa en staging. El Worker de producción no debe recibir este ejemplo hasta aprobar esa migración.

No modificar Katia AI ni su Worker de producción desde este ejemplo.
