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

- ID: get-forecast
- Método: GET
- Ruta declarativa: /v1/forecast
- Riesgo: read
- Permisos declarados: weather.current.read, weather.forecast.read, location.coordinates.use

## Datos de entrada previstos

- latitude: número decimal entre -90 y 90.
- longitude: número decimal entre -180 y 180.
- current: variables meteorológicas actuales solicitadas.
- daily: variables de pronóstico diario solicitadas.
- timezone: zona horaria solicitada; preferir una zona explícita o el valor documentado por el proveedor.

La ubicación debe ser elegida o confirmada por el usuario. No se debe solicitar ni almacenar ubicación precisa en segundo plano.

## Reglas de respuesta

- Indicar claramente la ubicación y la hora local de los datos.
- Diferenciar observaciones actuales de pronósticos.
- Mostrar unidades.
- Informar cuando el proveedor no responda o falten datos; no inventar condiciones.
- No presentar un pronóstico como garantía.
- No guardar el historial de ubicaciones sin consentimiento explícito.

## Límites actuales

Este paquete es una declaración de metadatos para revisión. No contiene código ejecutable, no realiza solicitudes HTTP y no está conectado a Katia AI.

La ruta declarada es relativa. Antes de implementar un adaptador real, se debe fijar explícitamente el host permitido del proveedor, los parámetros permitidos, los límites de respuesta y las reglas de privacidad. La existencia de este manifiesto no autoriza solicitudes externas ni concede permisos al Plugin.

## Estado

- [x] Manifiesto declarativo inicial.
- [x] Permisos de solo lectura declarados.
- [x] Uso de coordenadas sujeto a consentimiento.
- [ ] Validación con el validador del Worker.
- [ ] Revisión humana del paquete.
- [ ] Adaptador HTTP seguro y limitado.
- [ ] Pruebas de integración en staging.
- [ ] Integración con Katia AI.
