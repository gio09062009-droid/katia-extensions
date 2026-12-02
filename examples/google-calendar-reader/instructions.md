# Google Calendar Reader

Este Plugin oficial de ejemplo consulta los próximos eventos del calendario principal de Google.

## Permiso
- `calendar.read`: acceso de solo lectura a calendarios.

## Acciones
- `list-events`: devuelve hasta 20 eventos próximos. Solo lee; no crea, modifica ni elimina eventos.

## Conexión
La autorización se realiza mediante OAuth 2.0 en el Worker oficial de Katia Extensions. Nunca pegues tokens, claves ni contraseñas en este archivo o en el chat.

## Límites
El conector solo devuelve título, inicio, fin, ubicación y estado de cada evento. No ejecuta código de este repositorio ni acepta URLs de proveedor desde el manifiesto.
