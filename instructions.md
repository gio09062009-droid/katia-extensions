# Katia Import Smoke Test

Plugin de prueba técnica para validar el flujo de importación desde un repositorio GitHub.

## Alcance
- No contiene JavaScript ejecutable.
- No solicita permisos.
- No realiza llamadas a servicios externos.
- No modifica datos ni activa conectores.
- La única acción declarada es descriptiva y no debe ejecutarse.

## Resultado esperado
El servidor debe validar el manifiesto, fijar el commit de esta rama y registrar el envío con estado pending_review.
