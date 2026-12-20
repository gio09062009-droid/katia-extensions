# Katia Code Engine — arquitectura de desarrollo

**Estado:** propuesta técnica en rama aislada.  
**Producción:** sin cambios.  
**Objetivo inicial:** programación asistida sobre repositorios, evolucionando hacia un agente de código con herramientas reales, inspirado en el flujo de Claude Code.

## 1. Hallazgos confirmados en la infraestructura actual

### Aplicación principal
- La web principal vive en `gio09062009-droid/katia-ai`.
- El frontend envía el chat a `katia-braine`.
- La sección Skills ya tiene catálogo, importación desde GitHub, instalación, activación y desactivación.
- La identidad del dispositivo usa una clave ECDSA P-256 no exportable almacenada en IndexedDB.

### Flujo real de Skills
- `katia-braine` actúa como orquestador y proxy autenticado.
- `katia-skills` mantiene el catálogo, los paquetes versionados y las instalaciones por identidad.
- Los paquetes se fijan a un commit de GitHub y a un SHA-256; al recuperarlos se vuelve a comprobar la huella.
- La ejecución del chat carga como máximo tres Skills habilitadas, solo si coinciden con capacidades detectadas, y limita el contexto de Skills a 12 KiB.
- Las instrucciones se insertan como datos no confiables; no se ejecutan como código.
- R2 es opcional en la configuración actual: sin bucket, el Worker puede recuperar el paquete desde el commit fijado en GitHub.

### Límites actuales
- El selector de Skills reconoce tareas de documentos, resumen y explicación. No tiene capacidades de programación.
- El analizador de paquetes admite archivos declarativos de texto (`.md`, `.json`, `.txt`) y bloquea código ejecutable y binarios.
- El runtime de Skills no es un terminal ni un entorno de ejecución.
- `katia-extensions-skills-api` mantiene rutas de catálogo/envío de Skills y el flujo de Plugins. Su catálogo de Skills es una vía paralela a la ruta principal Brain → katia-skills; no deben mezclarse ni migrarse sin una decisión explícita.
- El motor actual de Plugins usa adaptadores internos controlados por el servidor. No ofrece ejecución arbitraria de código externo.

## 2. Principio de arquitectura

Separar cuatro conceptos:

1. **Skill:** instrucciones, procedimientos, referencias y criterios de calidad.
2. **Tool:** una operación concreta y tipada, por ejemplo leer un archivo o consultar el estado de Git.
3. **Code Engine:** orquestador que decide qué herramientas usar, en qué orden y con qué límites.
4. **Runner:** entorno aislado donde se abre un workspace y, cuando esté disponible, se ejecutan pruebas o comandos permitidos.

Una Skill nunca concede permisos por sí sola. Una descripción de Skill tampoco puede crear herramientas nuevas ni ejecutar scripts.

## 3. Arquitectura objetivo

```text
KATIA WEB / FUTURA APP
        |
        v
KATIA BRAIN (chat, identidad, planificación)
        |
        +---- SKILL ROUTER
        |        |
        |        v
        |    KATIA SKILLS
        |    catálogo + paquetes + instalaciones
        |
        +---- CODE ORCHESTRATOR
                 |
                 v
             TOOL GATEWAY
             permisos + validación + auditoría
                 |
                 v
             WORKSPACE RUNNER
             filesystem temporal + Git + pruebas
                 |
                 v
             DIFF / RESULTADOS
                 |
                 v
             confirmación del usuario
```

El Code Engine debe ser un servicio separado del Worker de chat. Un Cloudflare Worker puede autenticar, validar, orquestar y enrutar solicitudes, pero no debe tratarse como una terminal Linux ni ejecutar scripts de Skills.

## 4. Primer modo: GitHub Repository Mode

Es la primera entrega práctica y no requiere que el usuario tenga una laptop.

### Herramientas iniciales
- `repo.inspect`: consultar estructura, rama y metadatos.
- `file.read`: leer archivos del repositorio seleccionado.
- `git.status`: consultar el estado del workspace.
- `patch.preview`: producir un diff sin aplicarlo.
- `patch.apply`: aplicar un cambio aprobado en una rama de trabajo.
- `git.diff`: mostrar exactamente qué cambió.
- `ci.status`: consultar pruebas automáticas disponibles.

Las operaciones de escritura deben crear una rama de trabajo. Nunca escribir directamente en `main` por defecto. Antes de crear commits, abrir PR o publicar, mostrar el diff y pedir confirmación.

Este primer modo no debe afirmar que ejecutó pruebas locales si solo consultó CI o validó texto.

## 5. Segundo modo: Isolated Workspace Runner

Para acercarse al flujo de Claude Code, se necesita un runner separado con filesystem y terminal reales.

Requisitos mínimos:
- Un workspace temporal por tarea y por repositorio.
- Montaje exclusivo del proyecto seleccionado.
- Aislamiento entre tareas y usuarios.
- Sin acceso automático a secretos del entorno.
- Red deshabilitada por defecto; excepciones mediante lista permitida.
- Comandos permitidos por política, límites de tiempo, CPU, memoria y tamaño.
- Registro de comandos, archivos leídos y archivos modificados.
- Snapshot inicial y diff final.
- Destrucción del workspace temporal al finalizar o expirar.
- Confirmación antes de operaciones externas, destructivas o de publicación.

No ejecutar scripts descargados dentro del Worker de chat ni en el navegador. La ejecución de herramientas debe ocurrir únicamente en el runner aislado y bajo políticas del servidor.

## 6. Permisos propuestos

Permisos granulares, concedidos por separado y por workspace:

- `workspace.read`
- `workspace.write`
- `git.read`
- `git.write`
- `terminal.run`
- `tests.run`
- `network.read` (solo hosts permitidos)

Los permisos nuevos deben añadirse mediante una versión explícita del esquema y del validador. No reutilizar permisos de Plugins para conceder acceso a archivos o terminal.

Por defecto, una sesión empieza en modo lectura. La autorización para escribir no implica autorización para ejecutar comandos; son permisos diferentes.

## 7. Skills de programación

Crear primero una Skill declarativa `katia-code-assistant` que defina:
- inspección antes de editar;
- comprensión de la estructura y convenciones del proyecto;
- plan breve antes de cambios amplios;
- cambios pequeños y reversibles;
- diffs legibles;
- pruebas apropiadas y reporte honesto;
- prohibición de inventar archivos, resultados o pruebas.

Luego agregar capacidades al selector:
- `code.explain`
- `code.inspect`
- `code.modify`
- `code.test`
- `code.git`

La Skill solo orienta el procedimiento. El Code Engine y sus herramientas realizan las operaciones reales.

## 8. Interoperabilidad Agent Skills

El formato abierto Agent Skills utiliza una carpeta con `SKILL.md` y recursos opcionales como `scripts/`, `references/` y `assets/`.

Plan de compatibilidad:
1. Crear un importador que lea `SKILL.md` como instrucciones declarativas.
2. Convertir sus metadatos al manifiesto interno de Katia sin perder el archivo original.
3. Mantener el commit y el digest como identidad inmutable del paquete.
4. Rechazar scripts ejecutables en la primera versión.
5. Evaluar soporte de scripts únicamente después de tener el Runner, revisión de dependencias y políticas de ejecución.

Referencia: https://agentskills.io/specification

## 9. Fases de implementación

### Fase 0 — Auditoría
- [x] Identificar frontend principal, Brain, Skills Worker y Extensions API.
- [x] Confirmar el flujo real de catálogo, análisis, registro e instalación.
- [x] Identificar límites de capacidades y tipos de archivo.
- [x] Mantener producción intacta.

### Fase 1 — Contratos y compatibilidad
- [ ] Documentar contratos API y esquemas de permisos.
- [ ] Definir fuente única de verdad para el catálogo de Skills.
- [ ] Diseñar importador Agent Skills → formato interno.
- [ ] Agregar pruebas de regresión para chat, voz, memoria, Skills y Plugins.

### Fase 2 — Programación guiada
- [ ] Crear la Skill declarativa `katia-code-assistant`.
- [ ] Añadir capacidades de programación al selector sin habilitar ejecución.
- [ ] Probar selección automática, límites de contexto y tratamiento de instrucciones no confiables.

### Fase 3 — GitHub Repository Mode
- [ ] Añadir herramientas de lectura de repositorios.
- [ ] Añadir ramas de trabajo y previsualización de diffs.
- [ ] Aplicar cambios solo después de confirmación.
- [ ] Integrar estado de CI y reportes verificables.

### Fase 4 — Runner aislado
- [ ] Elegir proveedor/entorno de ejecución compatible con el presupuesto y la seguridad.
- [ ] Implementar workspace efímero, cuotas y aislamiento.
- [ ] Añadir terminal y pruebas con allowlist.
- [ ] Evaluar dependencias y bloquear comandos fuera de política.

### Fase 5 — Integración completa
- [ ] Conectar Skill Router, Code Engine y Runner.
- [ ] Mostrar plan, acciones, archivos y diffs en el registro visible de Katya.
- [ ] Probar fallos, cancelación, expiración y recuperación.
- [ ] Desplegar primero en staging; producción solo tras aprobación explícita.

## 10. Criterios de aceptación

La primera versión no se considera lista hasta demostrar:
- Una Skill externa se importa desde un commit fijado y se valida.
- Una Skill propia se crea, valida, instala y desinstala.
- El selector activa solo Skills habilitadas y compatibles.
- Katya inspecciona un repositorio sin escribir en él.
- Katya propone un diff y no lo aplica sin autorización.
- Los cambios se limitan a una rama de trabajo.
- Los resultados distinguen entre pruebas ejecutadas, CI consultado y comprobaciones no realizadas.
- Los errores del sistema de Skills no interrumpen el chat normal.
- Las pruebas de regresión confirman que voz, memoria, avatar, documentos y Plugins siguen funcionando.

## 11. Regla de despliegue

Todo el desarrollo de esta arquitectura se realiza primero en ramas y entornos de prueba. No modificar el Worker `katia-braine`, el Worker `katia-skills`, el Worker `katia-extensions-skills-api` ni la rama de producción hasta que los cambios estén revisados, probados y autorizados.
