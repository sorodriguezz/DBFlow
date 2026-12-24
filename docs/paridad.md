# Mapa de paridad con CodeFlow

Referencia: CodeFlow `959bda659170bedcd5218ee61c762da804d0f646` (3.0.27), leído sin modificarlo.

La función de base de datos se portó completa: los 87 comandos `db_*`, `datafiles_*` y `messaging_*` del origen existen aquí con el mismo nombre. Lo que se quitó está en [Lo que cambia para quien usa la app](#lo-que-cambia-para-quien-usa-la-app).

**Qué significa cada prueba**

- **IPC**: `src-tauri/src/ipc_tests.rs` llama al comando como lo hace la ventana, sobre un perfil temporal.
- **motor real**: se ejecutó la función contra un servidor o programa de verdad. Qué motores, en [drivers.md](drivers.md) y [pruebas.md](pruebas.md).
- **unidad**: una prueba automática cubre la parte que decide el resultado, no el comando entero.
- **app real**: se usó en la aplicación abierta.
- **Implementado** (sin prueba propia): el código está portado y conectado, pero nadie lo ha ejercitado aquí.

## Lo que cambia para quien usa la app

| En CodeFlow | Aquí | Efecto |
| --- | --- | --- |
| Elegir un secreto de la bóveda como contraseña | Retirado | La contraseña se escribe una vez y queda en el llavero del sistema |
| Dictado por voz en el asistente | Retirado | Se escribe, o se usa el dictado del sistema operativo |
| Continuar la respuesta del asistente en el chat general | Retirado | La conversación sigue dentro del panel del asistente |
| Enviar un esquema a la app Diagramas | Retirado | El diagrama se ve aquí y se exporta como DBML, SVG o PNG |
| Archivos de datos del repositorio abierto | Carpetas elegidas por el usuario | No hay repositorios: se agrega la carpeta que se quiera |
| Separar la base de datos en otra ventana | Retirado | Todo ocurre en una ventana; los paneles se pueden mover y ocultar |
| Interruptor «Acceso de IA» y permisos por conexión para agentes | Retirado | Ningún agente externo alcanza las conexiones. El asistente se activa por conexión |
| Autocompletado con IA mientras se escribe | Retirado | El autocompletado de tablas, columnas y snippets se mantiene |
| Selector global de cuentas de IA | Asistente propio | Modelo descargado, servidor local, CLI instalada o clave de API, con su modelo, en Ajustes |
| Efectos animados del tema | Claro u oscuro con acento a elección | Interfaz más sobria |
| Enlaces `codeflow://` | `dbflow://` propio | Los de CodeFlow se pegan a mano; el sistema sigue abriéndolos con CodeFlow |
| Actualización automática | Propia, desde las versiones de DBFlow | La app avisa y se actualiza sola en macOS y Windows; en Linux se instala encima |
| Repositorios, PR, historias, terminal, agentes, API Client y control remoto | Fuera del alcance | Siguen en CodeFlow |

## Lo que se agregó

- Cada consola puede tener su propia sesión, y el final de las pestañas muestra siempre la conexión y su entorno, y si es de solo lectura. La transacción abierta se ve en la barra de la consola.
- La exigencia de confirmar en producción y el solo lectura se comprueban también en Rust.
- Una escritura cortada se informa como de resultado desconocido y no se repite.
- Importación desde una copia de CodeFlow, con vista previa y sin duplicar, y respaldo propio sin contraseñas.
- Inicio de sesión con Microsoft sin instalar Azure CLI: con cuenta y contraseña en el formulario, o en el navegador si hay segundo paso. Con la aplicación y el directorio a elección.
- Versión de cada driver JDBC a elección, entre las publicadas.
- Modelos pequeños que se descargan y corren en el equipo con llama.cpp.
- Los menús del navegador incrustado y el inspector no están al alcance de quien usa la app.

Comandos propios: `ai_cancel`, `ai_detect`, `ai_models`, `ai_own_bring`, `ai_own_models`, `ai_own_remove`, `ai_own_stop`, `ai_set_key`, `ai_settings_get`, `ai_settings_set`, `ai_test`, `app_drawn`, `app_info`, `app_quit`, `app_ready`, `backup_export`, `db_close_console_session`, `db_driver_pin_version`, `db_driver_versions`, `db_entra_accounts`, `db_entra_cancel`, `db_entra_sign_in`, `db_entra_sign_out`, `db_open_transactions`, `db_shares_of`, `import_preview`, `import_run`, `reveal_path`, `save_binary_file`, `save_text_file`, `settings_all`, `settings_set`, `update_check`, `update_download`, `update_install`, `workspace_create`, `workspace_delete`, `workspace_update`, `workspaces_list`.

### Defectos heredados que se corrigieron

- Una exportación cortada dejaba un archivo a medias con el nombre definitivo. Ahora se escribe aparte y se renombra al terminar.
- «Copiar como INSERT» y «Exportar como SQL» usaban comillas de PostgreSQL en todos los motores. Ahora usan las de cada uno.
- SQL Server perdía caracteres fuera de su página de códigos al editar: faltaba el prefijo `N`.
- SQL Server rechazaba los valores binarios editados en la grilla, y «Copiar como INSERT» los convertía en texto.
- `mysqldump` 8.4 rechazaba una opción del respaldo.
- Redis no respetaba el límite de filas en cero, e IRIS no reconocía algunas claves primarias.
- Tras cambiar una tabla en el diseñador, el árbol y las grillas abiertas seguían mostrando la forma anterior.

## Comandos de base de datos

| Comando | Origen | Destino | Prueba | Estado |
| --- | --- | --- | --- | --- |
| `db_load_tree` | `commands/db_cmd.rs:34` | `commands/db_cmd.rs:32` | IPC, app real, motor real | Probado |
| `db_create_connection` | `commands/db_cmd.rs:40` | `commands/db_cmd.rs:38` | IPC, app real, motor real | Probado |
| `db_update_connection` | `commands/db_cmd.rs:66` | `commands/db_cmd.rs:64` | IPC | Probado |
| `db_delete_connection` | `commands/db_cmd.rs:83` | `commands/db_cmd.rs:81` | IPC | Probado |
| `db_duplicate_connection` | `commands/db_cmd.rs:94` | `commands/db_cmd.rs:88` | IPC | Probado |
| `db_reorder_connections` | `commands/db_cmd.rs:100` | `commands/db_cmd.rs:94` | IPC | Probado |
| `db_reorder_groups` | `commands/db_cmd.rs:111` | `commands/db_cmd.rs:105` | IPC | Probado |
| `db_create_group` | `commands/db_cmd.rs:117` | `commands/db_cmd.rs:111` | IPC | Probado |
| `db_rename_group` | `commands/db_cmd.rs:127` | `commands/db_cmd.rs:117` | IPC | Probado |
| `db_delete_group` | `commands/db_cmd.rs:140` | `commands/db_cmd.rs:125` | IPC | Probado |
| `db_set_connection_group` | `commands/db_cmd.rs:154` | `commands/db_cmd.rs:135` | IPC | Probado |
| `db_set_connection_scope` | `commands/db_cmd.rs:168` | `commands/db_cmd.rs:145` | IPC | Probado |
| `db_move_connection_to_workspace` | `commands/db_cmd.rs:180` | `commands/db_cmd.rs:164` | IPC | Probado |
| `db_set_group_scope` | `commands/db_cmd.rs:191` | `commands/db_cmd.rs:171` | IPC | Probado |
| `db_move_group_to_workspace` | `commands/db_cmd.rs:205` | `commands/db_cmd.rs:185` | IPC | Probado |
| `db_set_password` | `commands/db_cmd.rs:225` | `commands/db_cmd.rs:202` | IPC | Probado |
| `db_has_password` | `commands/db_cmd.rs:244` | `commands/db_cmd.rs:224` | IPC | Probado |
| `db_copy_share_link_with_password` | `commands/db_cmd.rs:288` | `commands/db_cmd.rs:257` | unidad | Probado |
| `db_take_shared_credential_link` | `commands/db_cmd.rs:323` | `commands/db_cmd.rs:286` | sin prueba propia | Implementado |
| `db_create_console` | `commands/db_cmd.rs:332` | `commands/db_cmd.rs:295` | IPC, app real, motor real | Probado |
| `db_update_console` | `commands/db_cmd.rs:353` | `commands/db_cmd.rs:309` | IPC, app real, motor real | Probado |
| `db_delete_console` | `commands/db_cmd.rs:359` | `commands/db_cmd.rs:315` | IPC | Probado |
| `db_list_history` | `commands/db_cmd.rs:369` | `commands/db_cmd.rs:325` | IPC | Probado |
| `db_add_history` | `commands/db_cmd.rs:379` | `commands/db_cmd.rs:331` | IPC | Probado |
| `db_delete_history` | `commands/db_cmd.rs:388` | `commands/db_cmd.rs:337` | IPC | Probado |
| `db_clear_history` | `commands/db_cmd.rs:394` | `commands/db_cmd.rs:343` | IPC | Probado |
| `db_connect` | `commands/db_cmd.rs:437` | `commands/db_cmd.rs:390` | IPC, app real, motor real | Probado |
| `db_disconnect` | `commands/db_cmd.rs:480` | `commands/db_cmd.rs:433` | IPC, motor real | Probado |
| `db_connected` | `commands/db_cmd.rs:487` | `commands/db_cmd.rs:440` | IPC | Probado |
| `db_children` | `commands/db_cmd.rs:496` | `commands/db_cmd.rs:449` | IPC, app real, motor real | Probado |
| `db_schema_catalog` | `commands/db_cmd.rs:537` | `commands/db_cmd.rs:490` | IPC, app real, motor real | Probado |
| `db_execute` | `commands/db_cmd.rs:600` | `commands/db_cmd.rs:572` | IPC, app real, motor real | Probado |
| `db_transaction_state` | `commands/db_cmd.rs:639` | `commands/db_cmd.rs:631` | IPC, motor real | Probado |
| `db_explain` | `commands/db_cmd.rs:649` | `commands/db_cmd.rs:671` | IPC, motor real | Probado |
| `db_table_data` | `commands/db_cmd.rs:670` | `commands/db_cmd.rs:696` | IPC, app real, motor real | Probado |
| `db_row_count` | `commands/db_cmd.rs:691` | `commands/db_cmd.rs:715` | IPC, app real, motor real | Probado |
| `db_foreign_keys` | `commands/db_cmd.rs:713` | `commands/db_cmd.rs:735` | IPC, motor real | Probado |
| `db_schema_objects` | `commands/db_cmd.rs:743` | `commands/db_cmd.rs:765` | IPC, app real, motor real | Probado |
| `db_schema_diagram` | `commands/db_cmd.rs:759` | `commands/db_cmd.rs:779` | IPC, motor real | Probado |
| `db_preview_edits` | `commands/db_cmd.rs:777` | `commands/db_cmd.rs:795` | IPC, app real, motor real | Probado |
| `db_apply_edits` | `commands/db_cmd.rs:790` | `commands/db_cmd.rs:808` | IPC, app real, motor real | Probado |
| `db_object_ddl` | `commands/db_cmd.rs:803` | `commands/db_cmd.rs:832` | IPC, motor real | Probado |
| `db_export_rows` | `commands/db_cmd.rs:848` | `commands/db_cmd.rs:882` | app real | Probado |
| `db_csv_inspect` | `commands/db_cmd.rs:932` | `commands/db_cmd.rs:968` | IPC, app real | Probado |
| `db_import_csv` | `commands/db_cmd.rs:957` | `commands/db_cmd.rs:993` | app real | Probado |
| `db_cancel` | `commands/db_cmd.rs:1002` | `commands/db_cmd.rs:1046` | motor real | Probado |
| `db_save_xlsx` | `commands/db_cmd.rs:1010` | `commands/db_cmd.rs:1054` | app real | Probado |
| `db_statement_writes` | `commands/db_cmd.rs:1035` | `commands/db_cmd.rs:1071` | IPC | Probado |
| `db_ai_assist` | `commands/db_cmd.rs:1186` | `commands/db_cmd.rs:1217` | IPC, app real | Probado |
| `db_ai_filter` | `commands/db_cmd.rs:1297` | `commands/db_cmd.rs:1316` | IPC | Probado |
| `db_drivers_overview` | `commands/db_cmd.rs:1363` | `commands/db_cmd.rs:1381` | motor real | Probado |
| `db_drivers_reveal` | `commands/db_cmd.rs:1372` | `commands/db_cmd.rs:1388` | sin prueba propia | Implementado |
| `db_driver_download` | `commands/db_cmd.rs:1381` | `commands/db_cmd.rs:1397` | motor real | Probado |
| `db_driver_delete_files` | `commands/db_cmd.rs:1388` | `commands/db_cmd.rs:1404` | app real | Probado |
| `db_driver_delete_runtime` | `commands/db_cmd.rs:1394` | `commands/db_cmd.rs:1410` | app real | Probado |
| `db_driver_settings` | `commands/db_cmd.rs:1400` | `commands/db_cmd.rs:1416` | app real | Probado |
| `db_driver_save_settings` | `commands/db_cmd.rs:1405` | `commands/db_cmd.rs:1421` | app real | Probado |
| `db_driver_delete_settings` | `commands/db_cmd.rs:1411` | `commands/db_cmd.rs:1427` | app real | Probado |
| `db_backup_check` | `commands/db_cmd.rs:1426` | `commands/db_cmd.rs:1442` | app real | Probado |
| `db_backup_run` | `commands/db_cmd.rs:1436` | `commands/db_cmd.rs:1452` | app real | Probado |
| `db_restore_run` | `commands/db_cmd.rs:1461` | `commands/db_cmd.rs:1477` | motor real | Probado |
| `db_backup_cancel` | `commands/db_cmd.rs:1487` | `commands/db_cmd.rs:1505` | sin prueba propia | Implementado |

Las rutas son relativas a `src-tauri/src/`.

## Comandos de archivos (DuckDB)

| Comando | Origen | Destino | Prueba | Estado |
| --- | --- | --- | --- | --- |
| `datafiles_status` | `commands/datafiles_cmd.rs:32` | `commands/datafiles_cmd.rs:21` | app real, motor real | Probado |
| `datafiles_install` | `commands/datafiles_cmd.rs:41` | `commands/datafiles_cmd.rs:30` | app real, motor real | Probado |
| `datafiles_install_cancel` | `commands/datafiles_cmd.rs:47` | `commands/datafiles_cmd.rs:36` | app real | Probado |
| `datafiles_uninstall` | `commands/datafiles_cmd.rs:53` | `commands/datafiles_cmd.rs:42` | app real | Probado |
| `datafiles_inspect` | `commands/datafiles_cmd.rs:59` | `commands/datafiles_cmd.rs:48` | motor real | Probado |
| `datafiles_find` | `commands/datafiles_cmd.rs:65` | `commands/datafiles_cmd.rs:54` | app real, motor real | Probado |
| `datafiles_describe` | `commands/datafiles_cmd.rs:71` | `commands/datafiles_cmd.rs:60` | motor real | Probado |
| `datafiles_query` | `commands/datafiles_cmd.rs:87` | `commands/datafiles_cmd.rs:76` | app real, motor real | Probado |
| `datafiles_execute` | `commands/datafiles_cmd.rs:101` | `commands/datafiles_cmd.rs:90` | app real, motor real | Probado |
| `datafiles_profile` | `commands/datafiles_cmd.rs:115` | `commands/datafiles_cmd.rs:104` | motor real | Probado |
| `datafiles_cancel` | `commands/datafiles_cmd.rs:134` | `commands/datafiles_cmd.rs:123` | motor real | Probado |
| `datafiles_export` | `commands/datafiles_cmd.rs:142` | `commands/datafiles_cmd.rs:131` | motor real | Probado |

## Comandos de mensajería

| Comando | Origen | Destino | Prueba | Estado |
| --- | --- | --- | --- | --- |
| `messaging_list_connections` | `commands/messaging_cmd.rs:31` | `commands/messaging_cmd.rs:27` | app real | Probado |
| `messaging_save_connection` | `commands/messaging_cmd.rs:39` | `commands/messaging_cmd.rs:35` | app real | Probado |
| `messaging_delete_connection` | `commands/messaging_cmd.rs:51` | `commands/messaging_cmd.rs:47` | app real | Probado |
| `messaging_set_secret` | `commands/messaging_cmd.rs:62` | `commands/messaging_cmd.rs:59` | app real | Probado |
| `messaging_has_secret` | `commands/messaging_cmd.rs:74` | `commands/messaging_cmd.rs:73` | app real | Probado |
| `messaging_get_overview` | `commands/messaging_cmd.rs:80` | `commands/messaging_cmd.rs:79` | motor real | Probado |
| `messaging_list_channels` | `commands/messaging_cmd.rs:87` | `commands/messaging_cmd.rs:86` | motor real | Probado |
| `messaging_list_messages` | `commands/messaging_cmd.rs:95` | `commands/messaging_cmd.rs:94` | motor real | Probado |
| `messaging_list_groups` | `commands/messaging_cmd.rs:102` | `commands/messaging_cmd.rs:116` | motor real | Probado |
| `messaging_list_consumer_groups` | `commands/messaging_cmd.rs:114` | `commands/messaging_cmd.rs:132` | motor real | Probado |
| `messaging_get_consumer_group` | `commands/messaging_cmd.rs:122` | `commands/messaging_cmd.rs:143` | motor real | Probado |
| `messaging_publish` | `commands/messaging_cmd.rs:130` | `commands/messaging_cmd.rs:155` | motor real | Probado |
| `messaging_purge_channel` | `commands/messaging_cmd.rs:137` | `commands/messaging_cmd.rs:166` | motor real | Probado |

## Motores y backend

Cada archivo conserva su ruta. El puente Java pasó de `com.codeflow.jdbc` a `dev.sorodriguezz.dbflow.jdbc`.

| Archivo | Decisión | Pruebas en el archivo |
| --- | --- | --- |
| `src-tauri/src/datasource/backup.rs` | Portado y adaptado | 16 pruebas |
| `src-tauri/src/datasource/catalog.rs` | Portado y adaptado | 6 pruebas |
| `src-tauri/src/datasource/csv_import.rs` | Portado y adaptado | 9 pruebas |
| `src-tauri/src/datasource/drivers.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/datasource/driver_versions.rs` | Nuevo | 6 pruebas |
| `src-tauri/src/datasource/entra.rs` | Portado y adaptado | 2 pruebas |
| `src-tauri/src/datasource/entra_account.rs` | Nuevo | 2 pruebas |
| `src-tauri/src/datasource/export.rs` | Portado y adaptado | 5 pruebas |
| `src-tauri/src/datasource/iris.rs` | Portado y adaptado | 7 pruebas |
| `src-tauri/src/datasource/jdbc.rs` | Portado y adaptado | 6 pruebas |
| `src-tauri/src/datasource/jvm.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/datasource/mod.rs` | Portado y adaptado | 39 pruebas |
| `src-tauri/src/datasource/mongo.rs` | Portado y adaptado | 19 pruebas |
| `src-tauri/src/datasource/mssql.rs` | Portado y adaptado | 6 pruebas |
| `src-tauri/src/datasource/mysql.rs` | Portado y adaptado | 7 pruebas |
| `src-tauri/src/datasource/oracle.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/datasource/pgpass.rs` | Nuevo | 1 prueba |
| `src-tauri/src/datasource/postgres.rs` | Portado y adaptado | 10 pruebas |
| `src-tauri/src/datasource/redis.rs` | Portado y adaptado | 38 pruebas |
| `src-tauri/src/datasource/sqlgen.rs` | Portado y adaptado | 13 pruebas |
| `src-tauri/src/datasource/sqlite.rs` | Portado y adaptado | 10 pruebas |
| `src-tauri/src/datasource/srv.rs` | Portado y adaptado | 5 pruebas |
| `src-tauri/src/datasource/tabular.rs` | Portado y adaptado | 3 pruebas |
| `src-tauri/src/datasource/tunnel.rs` | Portado y adaptado | 5 pruebas |
| `src-tauri/src/datasource/datafiles/engine.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/datasource/datafiles/mod.rs` | Portado y adaptado | — |
| `src-tauri/src/datasource/datafiles/output.rs` | Portado y adaptado | 15 pruebas |
| `src-tauri/src/datasource/datafiles/profile.rs` | Portado y adaptado | 10 pruebas |
| `src-tauri/src/datasource/datafiles/run.rs` | Portado y adaptado | 2 pruebas |
| `src-tauri/src/datasource/datafiles/sql.rs` | Portado y adaptado | 14 pruebas |
| `src-tauri/src/datasource/datafiles/tests.rs` | Portado y adaptado | 17 pruebas |
| `src-tauri/src/messaging/kafka.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/messaging/kafka_groups.rs` | Portado y adaptado | 8 pruebas |
| `src-tauri/src/messaging/kafka_wire.rs` | Portado y adaptado | 9 pruebas |
| `src-tauri/src/messaging/mod.rs` | Portado y adaptado | 3 pruebas |
| `src-tauri/src/messaging/nats.rs` | Portado y adaptado | 7 pruebas |
| `src-tauri/src/messaging/nats_auth.rs` | Nuevo | 3 pruebas |
| `src-tauri/src/messaging/rabbit.rs` | Portado y adaptado | 4 pruebas |
| `src-tauri/src/messaging/store.rs` | Portado y adaptado | 2 pruebas |

Las pruebas contra motores están aparte, en `datasource/live_tests.rs`.

## Interfaz

| Archivo | Decisión | Prueba junto al archivo |
| --- | --- | --- |
| `src/components/db/AiFilterButton.tsx` | Portado y adaptado | — |
| `src/components/db/BackupModal.tsx` | Portado y adaptado | — |
| `src/components/db/CellModal.tsx` | Portado y adaptado | — |
| `src/components/db/ConnectionFailure.tsx` | Portado sin cambios | — |
| `src/components/db/ConnectionModal.tsx` | Portado y adaptado | — |
| `src/components/db/ConnectionSignIn.tsx` | Nuevo | — |
| `src/components/db/DriverGallery.tsx` | Nuevo | drivers.test.ts |
| `src/components/db/FileRow.tsx` | Nuevo | — |
| `src/components/db/ConnectionShareDialogs.tsx` | Portado y adaptado | — |
| `src/components/db/ConsoleModals.tsx` | Portado y adaptado | — |
| `src/components/db/DataPartSwitch.tsx` | Retirado | — |
| `src/components/db/DataTabPanel.tsx` | Portado y adaptado | — |
| `src/components/db/DatabaseView.tsx` | Portado y adaptado | — |
| `src/components/db/DbExplorer.tsx` | Portado y adaptado | — |
| `src/components/db/DbHistoryPanel.tsx` | Portado y adaptado: une `DbHistoryList` y el registro de sentencias | dbImprovements.test.ts |
| `src/components/db/DbLogo.tsx` | Portado y adaptado | — |
| `src/components/db/DdlPanel.tsx` | Portado sin cambios | — |
| `src/components/db/DiagramPanel.tsx` | Portado y adaptado | — |
| `src/components/db/DocumentEditorModal.tsx` | Portado y adaptado | — |
| `src/components/db/DocumentList.tsx` | Portado sin cambios | — |
| `src/components/db/DocumentsView.tsx` | Portado sin cambios | — |
| `src/components/db/DriverDownloadDialog.tsx` | Portado sin cambios | — |
| `src/components/db/DriverMenu.tsx` | Portado y adaptado | — |
| `src/components/db/DriversView.tsx` | Portado y adaptado | DriversView.test.tsx |
| `src/components/db/EnvironmentChip.tsx` | Portado y adaptado | — |
| `src/components/db/ExplorerSearch.tsx` | Portado sin cambios | — |
| `src/components/db/FakeDataModal.tsx` | Portado y adaptado | — |
| `src/components/db/ImportCsvModal.tsx` | Portado y adaptado | — |
| `src/components/db/ObjectSearchModal.tsx` | Portado sin cambios | — |
| `src/components/db/PlanView.tsx` | Portado y adaptado | — |
| `src/components/db/QueryError.tsx` | Portado y adaptado | — |
| `src/components/db/QueryOptionsPanel.tsx` | Portado y adaptado | — |
| `src/components/db/RecordGrid.tsx` | Portado y adaptado | — |
| `src/components/db/RecordsModal.tsx` | Portado y adaptado | — |
| `src/components/db/ResultChart.tsx` | Portado sin cambios | — |
| `src/components/db/ResultGrid.tsx` | Portado y adaptado | — |
| `src/components/db/ReviewModals.tsx` | Portado y adaptado | — |
| `src/components/db/SchemaCompareModal.tsx` | Portado y adaptado | — |
| `src/components/db/SchemaPanel.tsx` | Portado sin cambios | — |
| `src/components/db/ScopePicker.tsx` | Portado y adaptado | — |
| `src/components/db/SessionsModal.tsx` | Portado y adaptado | — |
| `src/components/db/SqlConsolePanel.tsx` | Portado y adaptado | — |
| `src/components/db/TableDesignerModal.tsx` | Portado y adaptado | — |
| `src/components/db/TableFilterModal.tsx` | Portado y adaptado | — |
| `src/components/db/cellMenu.ts` | Portado y adaptado | — |
| `src/components/db/dbChrome.tsx` | Portado y adaptado | — |
| `src/components/db/filterMenu.tsx` | Portado sin cambios | — |
| `src/components/db/resultCopy.ts` | Portado y adaptado | — |
| `src/components/db/shortcutTargets.ts` | Portado sin cambios | — |
| `src/components/db/datafiles/DataFileConsole.tsx` | Portado sin cambios | — |
| `src/components/db/datafiles/DataFileErrorBox.tsx` | Portado sin cambios | — |
| `src/components/db/datafiles/DataFilesPanel.tsx` | Portado y adaptado | — |
| `src/components/db/datafiles/DataFilesSidebar.tsx` | Portado y adaptado | — |
| `src/components/db/datafiles/EngineSetup.tsx` | Portado sin cambios | — |
| `src/components/db/datafiles/ProfileView.tsx` | Portado y adaptado | ProfileView.test.tsx |
| `src/components/messaging/ConnectionDialog.tsx` | Portado y adaptado | — |
| `src/components/messaging/ConsumerGroups.tsx` | Portado y adaptado | — |
| `src/components/messaging/MessagingView.tsx` | Portado y adaptado | — |
| `src/components/messaging/PublishDialog.tsx` | Portado y adaptado | — |
| `src/components/messaging/useConsumerGroups.ts` | Portado y adaptado | — |
| `src/lib/db/affectedRows.ts` | Portado y adaptado | — |
| `src/lib/db/backup.ts` | Portado sin cambios | backup.test.ts |
| `src/lib/db/binaryValue.ts` | Portado sin cambios | binaryValue.test.ts |
| `src/lib/db/cellJson.ts` | Portado sin cambios | — |
| `src/lib/db/chartData.ts` | Portado sin cambios | chartData.test.ts |
| `src/lib/db/connectionFailure.ts` | Portado sin cambios | — |
| `src/lib/db/connectionSecrets.ts` | Portado sin cambios | connectionSecrets.test.ts |
| `src/lib/db/connectionShare.ts` | Portado y adaptado | connectionShare.test.ts |
| `src/lib/db/connectionText.ts` | Portado sin cambios | connectionText.test.ts |
| `src/lib/db/connectionUrl.ts` | Portado sin cambios | — |
| `src/lib/db/csvMapping.ts` | Portado sin cambios | csvMapping.test.ts |
| `src/lib/db/driverCatalog.json` | Portado y adaptado | — |
| `src/lib/db/drivers.ts` | Portado y adaptado | drivers.test.ts |
| `src/lib/db/logins.ts` | Nuevo | drivers.test.ts |
| `src/lib/db/dropObject.ts` | Portado sin cambios | — |
| `src/lib/db/engineModel.ts` | Portado sin cambios | — |
| `src/lib/db/erLayout.ts` | Portado sin cambios | erLayout.test.ts |
| `src/lib/db/errorLocation.ts` | Portado sin cambios | errorLocation.test.ts |
| `src/lib/db/explorerSearch.ts` | Portado sin cambios | — |
| `src/lib/db/fakeData.ts` | Portado sin cambios | fakeData.test.ts |
| `src/lib/db/gridColumns.ts` | Portado sin cambios | gridColumns.test.ts |
| `src/lib/db/historyGroups.ts` | Portado y adaptado | dbImprovements.test.ts |
| `src/lib/db/logos.ts` | Portado y adaptado | logos.test.ts |
| `src/lib/db/mongoDocument.ts` | Portado sin cambios | — |
| `src/lib/db/mongoGuards.ts` | Portado sin cambios | mongoGuards.test.ts |
| `src/lib/db/objectFilter.ts` | Portado sin cambios | — |
| `src/lib/db/objectSearch.ts` | Portado sin cambios | — |
| `src/lib/db/planTree.ts` | Portado sin cambios | planTree.test.ts |
| `src/lib/db/queryErrors.ts` | Portado sin cambios | — |
| `src/lib/db/queryParams.ts` | Portado sin cambios | queryParams.test.ts |
| `src/lib/db/redisGuards.ts` | Portado sin cambios | redisGuards.test.ts |
| `src/lib/db/resultExport.ts` | Portado y adaptado | resultExport.test.ts |
| `src/lib/db/resultNames.ts` | Portado sin cambios | — |
| `src/lib/db/resultsLayout.ts` | Portado sin cambios | — |
| `src/lib/db/schemaDiff.ts` | Portado sin cambios | schemaDiff.test.ts |
| `src/lib/db/sessionQueries.ts` | Portado sin cambios | sessionQueries.test.ts |
| `src/lib/db/shareLinks.ts` | Retirado | — |
| `src/lib/db/snippetCompletion.ts` | Portado y adaptado | snippetCompletion.test.ts |
| `src/lib/db/snippets.ts` | Portado sin cambios | snippets.test.ts |
| `src/lib/db/sqlCompletion.ts` | Portado y adaptado | sqlCompletion.test.ts |
| `src/lib/db/sqlSlot.ts` | Nuevo | sqlSlot.test.ts |
| `src/lib/db/sqlFormat.ts` | Portado sin cambios | sqlFormat.test.ts |
| `src/lib/db/sqlGuards.ts` | Portado sin cambios | sqlGuards.test.ts |
| `src/lib/db/sqlTemplates.ts` | Portado sin cambios | — |
| `src/lib/db/stagedChanges.ts` | Portado sin cambios | — |
| `src/lib/db/statements.ts` | Portado sin cambios | statements.test.ts |
| `src/lib/db/tableDesign.ts` | Portado sin cambios | tableDesign.test.ts |
| `src/lib/db/valueFilter.ts` | Portado y adaptado | — |
| `src/lib/datafiles/completion.ts` | Portado sin cambios | completion.test.ts |
| `src/lib/datafiles/errors.ts` | Portado sin cambios | errors.test.ts |
| `src/lib/datafiles/profileView.ts` | Portado sin cambios | profileView.test.ts |
| `src/lib/datafiles/session.ts` | Portado y adaptado | session.test.ts |
| `src/lib/messaging/lag.ts` | Portado sin cambios | lag.test.ts |
| `src/lib/messaging/model.ts` | Portado y adaptado | model.test.ts |
| `src/lib/dbml/fromSchema.ts` | Portado y adaptado | — |
| `src/lib/tauri/dbCommands.ts` | Portado y adaptado | — |
| `src/lib/tauri/dataFilesCommands.ts` | Portado sin cambios | — |
| `src/lib/tauri/messagingCommands.ts` | Portado y adaptado | — |
| `src/state/dbCommandStore.ts` | Portado y adaptado | — |
| `src/state/dbDragStore.ts` | Portado sin cambios | — |
| `src/state/dbModalStore.ts` | Portado sin cambios | — |
| `src/state/dbObjectDragStore.ts` | Portado sin cambios | — |
| `src/state/dbPrefsStore.ts` | Portado y adaptado | — |
| `src/state/dbStore.ts` | Portado y adaptado | dbStore.test.ts |
| `src/state/driverStore.ts` | Portado sin cambios | — |
| `src/state/dataFilesStore.ts` | Portado y adaptado | — |
| `src/types/database.ts` | Portado y adaptado | — |

`DataPartSwitch.tsx` se reemplazó por el carril de la izquierda, y `shareLinks.ts` por el manejo de enlaces en `shell/App.tsx`.

## Servicios compartidos

| Servicio | Aquí |
| --- | --- |
| Tablas `db_*`, brokers y espacios de la base de CodeFlow | `src-tauri/src/db/`, con base y migraciones propias |
| Llavero | `secrets.rs`, con otro nombre de servicio |
| Claves de servidores SSH | `known_hosts.rs` |
| Carpetas, descargas y procesos | `paths.rs`, `download.rs`, `proc.rs`, `tools.rs` |
| Marco de la ventana, ajustes y paleta de comandos | `src/components/shell/`, nuevo |
| Traducciones | `src/lib/i18n/`: español e inglés, solo las claves que se usan |
| Atajos | `src/lib/shortcuts.ts`, solo los de datos |
