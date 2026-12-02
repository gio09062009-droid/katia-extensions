# Katia Extensions

Espacio de desarrollo independiente para reunir **Skills** y **Plugins** de Katia en una sola interfaz.

## Estado actual

- [x] Repositorio independiente.
- [x] Pantalla inicial adaptable a móviles.
- [x] Entradas separadas para Skills y Plugins.
- [x] Catálogo inicial de Skills con búsqueda y categorías.
- [x] Ficha de detalles y funciones de demostración para instalar/desinstalar.
- [ ] Importación real y análisis seguro desde GitHub.
- [ ] Catálogo y motor de Plugins.
- [ ] Permisos, administración persistente y pruebas de seguridad.
- [ ] Integración futura con Katia AI.

## Probar el prototipo

Abrí `index.html` en un navegador. En el catálogo podés buscar la Skill de demostración, abrir sus detalles y probar los botones de instalar/desinstalar.

**Importante:** la instalación actual es solo una simulación guardada en el almacenamiento local del navegador. No descarga ni ejecuta código, no instala la Skill real y no se conecta con Katia AI.

## Principios del proyecto

1. No modificar la producción de Katia AI durante el desarrollo.
2. Mantener separados los motores y formatos de Skills y Plugins.
3. Compartir la interfaz y la administración cuando corresponda.
4. Revisar y aprobar las publicaciones antes de que aparezcan en el catálogo.
5. Mantener los plugins gratuitos.
6. Aplicar permisos mínimos y revisar la seguridad antes de habilitar ejecuciones.

## Próximo paso

Diseñar la importación real de Skills desde GitHub: validar el repositorio y sus archivos, revisar el manifiesto y mostrar un informe antes de permitir cualquier instalación. No ejecutar código importado.
