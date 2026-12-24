# Pruebas

Resultados del 24 de diciembre de 2026. Los de Linux, DuckDB, IRIS y rendimiento son del 23, antes de los últimos cambios.

| Conjunto | Resultado |
| --- | --- |
| Interfaz (Vitest) | 621 pasan |
| Rust, macOS ARM64 | 396 pasan, 53 requieren un servidor o una descarga |
| Rust, Linux ARM64 con GNOME Keyring | 369 pasan |
| DuckDB real | 12 de 12 |
| TypeScript, Clippy sin avisos, formato | Correcto |

## Motores reales

PostgreSQL 19, MySQL 8.4.13, MariaDB 11.4, SQL Server 2022 (emulado), MongoDB 8.0.40, Redis 7.4.12, Oracle Database Free 23.26, InterSystems IRIS Community 2026.1, SQLite, H2 por JDBC, Kafka 3.9, RabbitMQ 4.4.2, NATS 2.15.4 y el emulador de Azure Event Hubs. El detalle por driver está en [drivers.md](drivers.md).

Todos fueron servidores desechables con datos inventados. No se probaron servicios en la nube (Supabase, Azure SQL, Aurora y demás) ni el inicio de sesión con Microsoft Entra.

El 24 de diciembre también se recorrió la interfaz con el programa real contra esos servidores, salvo IRIS: crear, probar y guardar la conexión (menos en H2), abrir tablas y colecciones, editar una fila y comprobarla en el servidor. En PostgreSQL, además: consola, plan, gráfico, transacciones, exportación, diseñador, datos de prueba, comparación de esquemas, respaldo y restauración, y solo lectura.

### Colas

El 24 de diciembre se probó cada forma de entrar con el programa real, en contenedores: conectar, listar, publicar, leer lo publicado y ver los consumidores.

| Broker | Formas de entrar |
| --- | --- |
| Kafka | Sin clave, PLAIN, SCRAM-SHA-256 y SCRAM-SHA-512, cada una con y sin TLS, y certificado de cliente |
| Azure Event Hubs | Cadena de conexión, contra el emulador de Microsoft. Contra Azure no se ha probado |
| NATS | Sin clave, usuario, token, NKey, archivo `.creds`, usuario con TLS y certificado de cliente |
| RabbitMQ | Usuario y virtual host, por HTTP y por HTTPS con una CA propia |

También se probaron 22 conexiones mal configuradas (clave, certificado, puerto, TLS o virtual host equivocados): cada una dice qué falla.

### Actualización

El 24 de diciembre se ensayó en macOS con una versión falsa, una clave desechable y el `latest.json` que escribe `scripts/release.mjs`: el botón aparece solo, y la app descarga, instala y vuelve a abrirse en la versión nueva. Rechazó una firma ajena y un `latest.json` alterado. Fue con un paquete de depuración servido desde el mismo equipo, no con una versión de GitHub.

### Repetirlas

Cada prueba lee su servidor de una variable y se omite si falta. Usa solo servidores desechables: crean y borran tablas.

```
DBFLOW_TEST_POSTGRES='{"kind":"postgres","host":"127.0.0.1","port":5432,"user":"postgres","password":"…","database":"prueba"}' \
  cargo test --lib postgres -- --ignored
```

Las demás variables son `DBFLOW_TEST_` seguido de `MYSQL`, `MYSQL_JSON`, `MARIADB`, `MSSQL`, `ORACLE`, `IRIS`, `MONGODB`, `REDIS_SPEC`, `KAFKA`, `RABBIT` y `NATS`. Para JDBC, `DBFLOW_HOME` debe apuntar a una carpeta desechable. Para probar el puente de una instalación, `DBFLOW_TEST_RESOURCES` indica la carpeta que contiene `jdbc/`. Para DuckDB, `DBFLOW_DUCKDB` indica el programa.

## Los doce casos

| Caso | Cómo se comprobó | Resultado |
| --- | --- | --- |
| Dos consolas y una grilla | `consoles_and_grid` en SQLite, PostgreSQL, MySQL, SQL Server, H2 y otros; `transactions_are_told_apart_by_console…` por IPC | La grilla no confirma la transacción de la consola A. La barra de la consola muestra cuál está abierta |
| Cancelación | `cancel` por motor; `a_cancelled_write…` por IPC | La consulta siguiente funciona y no recibe resultados de la anterior |
| Corte durante una escritura | `cut_during_a_write`: el servidor mata la sesión a mitad de la operación | Se informa «resultado desconocido» y no se reintenta |
| Integridad de valores | `values_survive`, `journey` y `row_written_back` en SQLite, PostgreSQL, MySQL y SQL Server | NULL, vacío, enteros de 64 bits, decimales de 30 dígitos, fechas con zona y fracción, Unicode y binarios vuelven idénticos |
| Solo lectura y producción | `production_and_read_only_hold_without_the_interface`, `sqlite_read_only` | El bloqueo también rige sin pasar por la interfaz |
| Credenciales | `secrets::roundtrip`, `a_credential_store_that_fails_leaves_nothing_behind`, `a_backup_travels_without_credentials…` | Se guardan en el llavero. Si falla, no queda nada en claro |
| JDBC instalado | Puente del `.dmg` y del `.deb`; en la app: descarga cortada y repetida, Java inexistente, cierre de la JVM | Correcto. La JVM termina un segundo después de la última desconexión |
| Archivos | Las 12 pruebas de DuckDB; recorrido en la app | Parquet y CSV se combinan, se perfilan, se exportan y se releen iguales |
| Migración | Copia sintética de CodeFlow importada dos veces en la app | La segunda vez, 0 importadas y 3 omitidas. El archivo original no cambió |
| Asistente | `a_local_model_gets_the_schema…`, `a_cancelled_question_stops_waiting`; en la app con Ollama, Claude Code y Codex. Claude, Codex y Antigravity respondieron el 24 de diciembre, desde la terminal, con las mismas opciones que usa la app | La sugerencia llega al editor y no se ejecuta |
| Rendimiento | Tabla siguiente | Medido en la versión final |
| Independencia | Compilado desde una copia limpia; instalado en Ubuntu sin herramientas de desarrollo | Abre y consulta. CodeFlow y AIApiClient no cambiaron |

Un archivo JAR agregado por el usuario que no sea un JAR válido no se rechaza al elegirlo. Si el driver del catálogo está descargado, la conexión funciona con ese; si no, falla al conectar. Las descargas de la app sí se rechazan cuando la huella no coincide.

## Modelos descargados

`own_model` descargó llama.cpp y dos modelos con el código de la app, en un Mac M4 con 16 GB, y les pidió SQL.

| Medida | Qwen2.5 Coder 1.5B y Gemma 4 E2B |
| --- | --- |
| Primera respuesta, con la carga | 8 a 14 s |
| Las siguientes | 0,7 a 1,8 s |
| Memoria | 1,75 GB y 3,4 GB |
| Al terminar | No quedó ningún proceso |

Con «países sin ningún pedido», ninguno de los dos dio una consulta del todo correcta. Los dos Qwen3.5 no se han probado aquí: su consumo es el medido en APIFlow.

## Rendimiento

Versión final instalada en un Mac M4 con 16 GB, macOS 27.3, con otras aplicaciones abiertas.

| Medida | Resultado |
| --- | --- |
| Abrir, hasta ver la ventana ya dibujada | 0,25 a 0,51 s, en más de 70 aperturas, casi todas con el procesador saturado |
| Memoria en reposo a los 30 s | 150 MiB: 27 del proceso propio y 122 del motor web del sistema |
| Con una sesión restaurada, a los 10 s | 197 MiB |
| Procesos hijos y conexiones de red al abrir | Ninguno. Desde el 24 de diciembre, a los 5 s consulta en GitHub si hay una versión nueva |
| Exportar 1.000.000 de filas a CSV (40 MiB) | 0,74 s, unas 1.340.000 filas por segundo |
| Exportar 1.000.000 de filas a JSON (88 MiB) | 1,73 s |
| Memoria extra durante la exportación | 2 MiB |
| Primeras 2.000 filas | 3 a 5 ms |
| Cancelar | Menos de 1 ms |

La exportación se midió sobre SQLite, con `sqlite_million_rows_measured`:

```
cargo test --release --lib sqlite_million_rows_measured -- --ignored --nocapture
```

La primera apertura tras instalar puede tardar más: macOS revisa el programa. En las pruebas fue de 0,3 a 0,7 s, y una vez de 12,8 s con el equipo muy cargado. El arranque en frío tras reiniciar no se midió.

Antes la ventana se mostraba vacía y, con el procesador saturado, macOS la retenía entre 4 y 5 s en alrededor de 1 de cada 20 aperturas. Ahora aparece cuando la interfaz está dibujada, con un límite de 3 s, y no volvió a ocurrir.

## Sin comprobar

- Windows, en cualquier arquitectura.
- Linux en Wayland y en un equipo físico.
- Inicio de sesión con Microsoft contra un servidor real: hace falta un directorio de Entra.
- Las demás formas de entrar (claves, tokens, aplicaciones, SSO, cuenta de Windows, LDAP, X.509, TNS) contra un servidor real. Los nombres de las opciones se comprobaron dentro de los drivers oficiales; `LDAP` de Teradata sale de su documentación.
- Los flujos de GitHub, y una actualización desde una versión publicada ahí. En Windows, ninguna.
- Respaldo de MongoDB (requiere `mongodump`).
- Los 46 drivers básicos, salvo H2. Muchos necesitan un servicio de pago.
- El diálogo del sistema para elegir dónde guardar: las exportaciones se probaron con una carpeta fija.
