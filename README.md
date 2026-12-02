# Katia Extensions

Espacio de desarrollo independiente para reunir **Skills** y **Plugins** de Katia en una sola interfaz.

## Estado actual

- [x] Repositorio independiente.
- [x] Pantalla inicial adaptable a móviles.
- [x] Entradas separadas para Skills y Plugins.
- [x] Catálogo inicial de Skills con búsqueda y categorías.
- [x] Ficha de detalles y funciones de demostración para instalar/desinstalar.
- [x] Análisis preliminar de Skills desde repositorios públicos de GitHub (solo lectura; sin instalación ni ejecución).
- [ ] Catálogo y motor de Plugins.
- [ ] Permisos, administración persistente y pruebas de seguridad.
- [ ] Integración futura con Katia AI.

## Probar el prototipo

Abrí `index.html` en un navegador. En el catálogo podés buscar la Skill de demostración, abrir sus detalles y probar los botones de instalar/desinstalar (simulados). En **Importar desde GitHub**, probá `gio09062009-droid/katia-skill-demo` con la rama `main` para analizar el manifiesto y las instrucciones.

**Importante:** las instalaciones del catálogo siguen siendo una simulación local. El análisis de GitHub consulta solo repositorios públicos y lee `katia.skill.json` más el archivo declarativo indicado en el manifiesto. No ejecuta código, no instala la Skill real, no aprueba publicaciones y no se conecta con Katia AI. El informe es preliminar y no sustituye una auditoría de seguridad. Hay límites de tamaño para los archivos analizados.

## Principios del proyecto

1. No modificar la producción de Katia AI durante el desarrollo.
2. Mantener separados los motores y formatos de Skills y Plugins.
3. Compartir la interfaz y la administración cuando corresponda.
4. Revisar y aprobar las publicaciones antes de que aparezcan en el catálogo.
5. Mantener los plugins gratuitos.
6. Aplicar permisos mínimos y revisar la seguridad antes de habilitar ejecuciones.

## Próximos pasos

1. Completar un backend independiente para validar paquetes del lado servidor y registrar envíos para revisión humana.
2. Diseñar el motor de Plugins por separado, con manifiesto, permisos revocables y aislamiento.
3. Implementar instalación real de Skills solo después de superar las revisiones y pruebas de seguridad.
4. Integrar con Katia AI en una etapa posterior, con autorización específica y sin tocar la producción durante este prototipo.
