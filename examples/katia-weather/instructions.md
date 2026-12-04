# Katia Weather

Plugin demostrativo para futuras consultas meteorológicas desde Katia.

## Propósito

Permitir que Katia consulte condiciones actuales y pronósticos meteorológicos a partir de coordenadas geográficas proporcionadas por el usuario.

## Proveedor previsto

- Nombre: Open-Meteo
- Sitio: https://open-meteo.com
- Autenticación declarada: none
- No se incluyen claves, tokens ni credenciales.

## Acción declarada

- `get-current`: requiere `weather.current.read` y `location.coordinates.use`.
- `get-forecast`: requiere `weather.forecast.read` y `location.coordinates.use`.
- Ambas acciones son GET de solo lectura; el adaptador fija el host y los parámetros permitidos.

## Datos de entrada previstos

- latitude: número decimal entre -90 y 90.
- longitude: número decimal entre -180 y 180.
- `forecastDays`: entero entre 1 y 7, solo para el pronóstico.
- El adaptador selecciona los campos meteorológicos y la zona horaria de forma fija; el usuario no puede enviar URL, host ni parámetros arbitrarios.

La ubicación debe ser elegida o confirmada por el usuario. No se debe solicitar ni almacenar ubicación precisa en segundo plano.

## Reglas de respuesta

- Indicar claramente la ubicación y la hora local de los datos.
- Diferenciar observaciones actuales de pronósticos.
- Mostrar unidades.
- Informar cuando el proveedor no responda o falten datos; no inventar condiciones.
- No presentar un pronóstico como garantía.
- No guardar el historial de ubicaciones sin consentimiento explícito.

## Límites actuales

Este paquete declara metadatos canónicos para revisión. El adaptador Open-Meteo de la rama experimental usa exclusivamente `https://api.open-meteo.com/v1/forecast`, parámetros fijos, coordenadas validadas y un límite de respuesta. No se ejecuta código del repositorio ni se permite elegir un destino de red.

## Estado

- [x] Manifiesto declarativo inicial.
- [x] Permisos de solo lectura declarados.
- [x] Uso de coordenadas sujeto a consentimiento.
- [x] Validación estática con el validador del Worker de desarrollo.
- [ ] Revisión humana del paquete.
- [x] Adaptador HTTP limitado en la rama experimental del motor.
- [ ] Pruebas de integración en staging.
- [ ] Integración con Katia AI.
