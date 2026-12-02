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
- [x] API independiente para recibir Skills y ponerlas en revisión humana (código preparado; aún no desplegado).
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

## Backend independiente de Skills

El Worker y la migración D1 están en `worker/`. El backend permite registrar una versión fijada a un commit de GitHub, conservar una instantánea, revisar envíos de forma privada y publicar en el catálogo solo lo aprobado. Requiere un Worker, una D1 y un limitador nuevos; la plantilla de configuración contiene valores ficticios. **El backend todavía no está desplegado ni conectado al sitio.** Consultá `worker/README.md` para rutas, configuración, límites y pruebas.

## Próximos pasos

1. Crear y configurar los recursos independientes de Cloudflare, con revisión previa de los permisos y costos.
2. Conectar el formulario de envío y el catálogo del frontend al backend una vez probado.
3. Diseñar el motor de Plugins por separado, con manifiesto, permisos revocables y aislamiento.
4. Implementar instalación real de Skills e integración con Katia AI solo después de superar revisiones y pruebas de seguridad, y con autorización específica.
