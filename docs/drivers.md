<!-- Generado con `pnpm docs:drivers` desde src/lib/db/driverCatalog.json. No se edita a mano. -->

# Catálogo de drivers

El catálogo tiene **66 identificadores**: 20 `complete` y 46 `basic`. Son entradas para elegir, no motores distintos: los atienden **11 módulos de sesión**, y 46 de ellas pasan por el mismo puente JDBC.

`complete` y `basic` son el nivel **declarado**. Lo que se ha comprobado contra un servidor real está en la última columna: 10 identificadores tienen prueba y el resto está pendiente. Que una entrada comparta motor con una probada no la da por probada.

Los drivers JDBC corren en Java 21. La app descarga ese entorno la primera vez que hace falta y comprueba su huella; nada de esto ocurre al abrirla. Los de instalación manual no se descargan: el archivo se elige en **Orígenes de datos › Drivers**.

## Módulos de sesión

| Motor | Módulo | Identificadores | Qué hace |
| --- | --- | --- | --- |
| `postgres` | `datasource/postgres.rs` | 5 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación, respaldo local |
| `supabase` | `datasource/postgres.rs` | 1 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación, respaldo local |
| `mysql` | `datasource/mysql.rs` | 4 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación, respaldo local |
| `mariadb` | `datasource/mysql.rs` | 1 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación, respaldo local |
| `sqlserver` | `datasource/mssql.rs` | 3 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación; el respaldo se hace en el servidor |
| `sqlite` | `datasource/sqlite.rs` | 1 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación, respaldo local |
| `mongodb` | `datasource/mongo.rs` | 2 | consola propia, documentos, edición, índices, exportación, respaldo local |
| `redis` | `datasource/redis.rs` | 1 | comandos, claves y valores, exportación |
| `oracle` | `datasource/oracle.rs` | 1 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación; el respaldo se hace en el servidor |
| `iris` | `datasource/iris.rs` | 1 | consola, explorador, edición, DDL, claves, diagrama, CSV, exportación; el respaldo se hace en su portal |
| `jdbc` | `datasource/jdbc.rs` | 46 | consola, explorador, edición con clave primaria, claves, diagrama y exportación, según lo que informe el driver |

## Entradas con nivel `complete`

| Identificador | Nombre | Motor | Nivel | Formas de entrar | Instalación | Dependencia | Plataformas | Prueba real más reciente |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `postgresql` | PostgreSQL | `postgres` | complete | Usuario y contraseña<br>Archivo de contraseñas (pgpass)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | 2026-12-23 · PostgreSQL 19.0, nativo macOS ARM64 · postgres_* (consolas, cancelación, valores, corte, recorrido, respaldo y restauración) |
| `supabase` | Supabase | `supabase` | complete | Usuario y contraseña | ninguna | incluida en la app | todas | pendiente |
| `aurora-postgresql` | Amazon Aurora PostgreSQL | `postgres` | complete | Usuario y contraseña<br>Archivo de contraseñas (pgpass)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `cockroachdb` | CockroachDB | `postgres` | complete | Usuario y contraseña<br>Archivo de contraseñas (pgpass)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `greenplum` | Greenplum | `postgres` | complete | Usuario y contraseña<br>Archivo de contraseñas (pgpass)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `yugabytedb` | YugabyteDB | `postgres` | complete | Usuario y contraseña<br>Archivo de contraseñas (pgpass)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `mysql` | MySQL | `mysql` | complete | Usuario y contraseña<br>LDAP: cuenta del directorio<br>Microsoft Entra ID | ninguna | incluida en la app | todas | 2026-12-23 · MySQL 8.4.3, nativo macOS ARM64 · mysql_* (consolas, cancelación, valores, corte, recorrido, respaldo y restauración) |
| `aurora-mysql` | Amazon Aurora MySQL | `mysql` | complete | Usuario y contraseña<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `tidb` | TiDB | `mysql` | complete | Usuario y contraseña<br>LDAP: cuenta del directorio<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `singlestore-mysql` | SingleStore (MySQL driver) | `mysql` | complete | Usuario y contraseña<br>LDAP: cuenta del directorio<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `mariadb` | MariaDB | `mariadb` | complete | Usuario y contraseña<br>LDAP: cuenta del directorio | ninguna | incluida en la app | todas | 2026-12-23 · MariaDB 11.4, contenedor Linux ARM64 · mariadb_* (consolas, cancelación, valores, recorrido) |
| `sqlserver` | Microsoft SQL Server | `sqlserver` | complete | Usuario y contraseña<br>Cuenta de Windows (dominio)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | 2026-12-23 · SQL Server 2022 Developer, contenedor x64 bajo Rosetta (emulado) · mssql_* (consolas, cancelación, valores, corte, recorrido) |
| `azure-sql` | Azure SQL Database | `sqlserver` | complete | Usuario y contraseña<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `azure-synapse` | Azure Synapse Analytics | `sqlserver` | complete | Usuario y contraseña<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `sqlite` | SQLite | `sqlite` | complete | Usuario y contraseña | ninguna | incluida en la app | todas | 2026-12-23 · SQLite incluido en la app · sqlite_* y la app en uso |
| `mongodb` | MongoDB | `mongodb` | complete | Usuario y contraseña<br>LDAP: cuenta del directorio<br>Certificado de cliente (X.509)<br>Microsoft Entra ID | ninguna | incluida en la app | todas | 2026-12-23 · MongoDB 8.0.4, nativo macOS ARM64 · mongodb_journey |
| `documentdb` | Amazon DocumentDB | `mongodb` | complete | Usuario y contraseña<br>Microsoft Entra ID | ninguna | incluida en la app | todas | pendiente |
| `redis` | Redis | `redis` | complete | Usuario y contraseña<br>Microsoft Entra ID | ninguna | incluida en la app | todas | 2026-12-23 · Redis 7.4.2, nativo macOS ARM64 · redis_journey |
| `oracle` | Oracle | `oracle` | complete | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.oracle.database.jdbc:ojdbc11:23.26.3.0.0` (7.4 MB) | todas | 2026-12-23 · Oracle Free (imagen latest-lite), contenedor Linux ARM64 · oracle_journey y oracle::against_a_live_server |
| `iris` | InterSystems IRIS | `iris` | complete | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.intersystems:intersystems-jdbc:3.11.0` (0.6 MB) | todas | 2026-12-23 · InterSystems IRIS Community 2026.1, contenedor Linux ARM64 · iris_journey, iris_consoles_and_grid |

## Entradas con nivel `basic`

| Identificador | Nombre | Motor | Nivel | Formas de entrar | Instalación | Dependencia | Plataformas | Prueba real más reciente |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `oracle-legacy` | Oracle 10g–11g (legacy) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.oracle.database.jdbc:ojdbc6:11.2.0.4` (2.6 MB) | todas | pendiente |
| `redshift` | Amazon Redshift | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.amazon.redshift:redshift-jdbc42:2.2.9` (1.1 MB) | todas | pendiente |
| `athena` | Amazon Athena | `jdbc` | basic | Claves de acceso<br>Perfil de AWS<br>Credenciales de este equipo | descarga al conectar, con SHA-256 | `athena-jdbc-3.6.0-with-dependencies.jar` (31.1 MB) | todas | pendiente |
| `dynamodb` | Amazon DynamoDB | `jdbc` | basic | Claves de acceso<br>Credenciales de este equipo | descarga al conectar, con SHA-256 | `com.dbvis:dynamodb-jdbc:1.6` (19.5 MB) | todas | pendiente |
| `cassandra` | Apache Cassandra | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `cassandra-jdbc-wrapper-5.0.3-bundle.jar` (34.4 MB) | todas | pendiente |
| `derby-embedded` | Apache Derby (Embedded) | `jdbc` | basic | ninguna | descarga al conectar, con SHA-256 | `org.apache.derby:derby:10.17.1.0`<br>`org.apache.derby:derbyshared:10.17.1.0`<br>`org.apache.derby:derbytools:10.17.1.0` (3.7 MB) | todas | pendiente |
| `derby-remote` | Apache Derby (Remote) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.apache.derby:derbyclient:10.17.1.0`<br>`org.apache.derby:derbyshared:10.17.1.0`<br>`org.apache.derby:derbytools:10.17.1.0` (0.9 MB) | todas | pendiente |
| `hive` | Apache Hive | `jdbc` | basic | Usuario y contraseña<br>Sin autenticación (noSasl) | descarga al conectar, con SHA-256 | `org.apache.hive:hive-jdbc:4.2.1:standalone` (46.3 MB) | todas | pendiente |
| `spark` | Apache Spark | `jdbc` | basic | Usuario y contraseña<br>Sin autenticación (noSasl) | descarga al conectar, con SHA-256 | `org.apache.hive:hive-jdbc:4.2.1:standalone` (46.3 MB) | todas | pendiente |
| `clickhouse` | ClickHouse | `jdbc` | basic | Usuario y contraseña<br>Token de acceso | descarga al conectar, con SHA-256 | `com.clickhouse:clickhouse-jdbc:0.10.0:all` (11.7 MB) | todas | pendiente |
| `couchbase` | Couchbase Server | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.couchbase.client:couchbase-jdbc-driver:1.1.1` (42.9 MB) | todas | pendiente |
| `exasol` | Exasol | `jdbc` | basic | Usuario y contraseña<br>Token de acceso | descarga al conectar, con SHA-256 | `com.exasol:exasol-jdbc:26.2.9` (11.9 MB) | todas | pendiente |
| `bigquery` | Google BigQuery | `jdbc` | basic | Archivo de clave de cuenta de servicio<br>Token de acceso<br>Credenciales de este equipo | descarga al conectar, con SHA-256 | `com.google.cloud:google-cloud-bigquery-jdbc:1.6.0:all` (64.8 MB) | todas | pendiente |
| `h2` | H2 | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.h2database:h2:2.5.252` (2.6 MB) | todas | 2026-12-23 · H2 2.5.252 en memoria, por el puente JDBC · jdbc_h2_through_the_bridge |
| `hsqldb-local` | HSQLDB (Local) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.hsqldb:hsqldb:2.7.4` (1.6 MB) | todas | pendiente |
| `hsqldb-remote` | HSQLDB (Remote) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.hsqldb:hsqldb:2.7.4` (1.6 MB) | todas | pendiente |
| `db2` | IBM Db2 for LUW (11.x, 12.x) | `jdbc` | basic | Usuario y contraseña<br>Clave de API | descarga al conectar, con SHA-256 | `com.ibm.db2:jcc:12.1.5.0` (6.3 MB) | todas | pendiente |
| `db2-legacy` | IBM Db2 for 9.x, 10.x | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.ibm.db2:jcc:11.5.9.0` (6.2 MB) | todas | pendiente |
| `db2-jtopen` | IBM Db2 for i (JTOpen) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `net.sf.jt400:jt400:21.0.7` (6.1 MB) | todas | pendiente |
| `informix` | IBM Informix | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.ibm.informix:jdbc:15.0.1.4`<br>`org.mongodb:bson:5.13.0` (1.6 MB) | todas | pendiente |
| `sqlserver-jdbc` | Microsoft SQL Server (JDBC) | `jdbc` | basic | Usuario y contraseña<br>Cuenta de Windows (dominio)<br>Microsoft Entra ID | descarga al conectar, con SHA-256 | `com.microsoft.sqlserver:mssql-jdbc:13.6.0.jre11` (1.5 MB) | todas | pendiente |
| `sqlserver-jtds` | Microsoft SQL Server (jTDS) | `jdbc` | basic | Usuario y contraseña<br>Cuenta de Windows (dominio) | descarga al conectar, con SHA-256 | `net.sourceforge.jtds:jtds:1.3.1` (0.3 MB) | todas | pendiente |
| `sqlserver-localdb` | Microsoft SQL Server LocalDB | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `net.sourceforge.jtds:jtds:1.3.1` (0.3 MB) | windows | pendiente |
| `snowflake` | Snowflake | `jdbc` | basic | Usuario y contraseña<br>Par de claves (archivo de clave privada)<br>Token de acceso<br>Token OAuth<br>Con el navegador (SSO) | descarga al conectar, con SHA-256 | `net.snowflake:snowflake-jdbc:4.4.0` (94.0 MB) | todas | pendiente |
| `sybase-jtds` | Sybase ASE (jTDS) | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `net.sourceforge.jtds:jtds:1.3.1` (0.3 MB) | todas | pendiente |
| `sybase-jconnect` | Sybase ASE (jConnect) | `jdbc` | basic | Usuario y contraseña | manual | [archivo del fabricante](https://help.sap.com/docs/SAP_ASE_SDK) | todas | pendiente |
| `vertica` | Vertica | `jdbc` | basic | Usuario y contraseña<br>Token de acceso | descarga al conectar, con SHA-256 | `com.vertica.jdbc:vertica-jdbc:25.3.0-0` (1.8 MB) | todas | pendiente |
| `trino` | Trino | `jdbc` | basic | Solo usuario, sin contraseña<br>Usuario y contraseña<br>Token de acceso<br>Con el navegador (SSO) | descarga al conectar, con SHA-256 | `io.trino:trino-jdbc:483` (10.0 MB) | todas | pendiente |
| `presto` | Presto | `jdbc` | basic | Solo usuario, sin contraseña<br>Usuario y contraseña<br>Token de acceso | descarga al conectar, con SHA-256 | `com.facebook.presto:presto-jdbc:0.299` (14.8 MB) | todas | pendiente |
| `databricks` | Databricks | `jdbc` | basic | Token de acceso<br>Aplicación (ID y secreto)<br>Con el navegador (SSO) | descarga al conectar, con SHA-256 | `com.databricks:databricks-jdbc:3.4.3` (39.6 MB) | todas | pendiente |
| `ignite` | Apache Ignite | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.apache.ignite:ignite-core:2.18.0`<br>`javax.cache:cache-api:1.1.1` (13.8 MB) | todas | pendiente |
| `phoenix` | Apache Phoenix | `jdbc` | basic | Sin inicio de sesión | descarga al conectar, con SHA-256 | `org.apache.phoenix:phoenix-client-embedded-hbase-2.5:5.3.2` (160.2 MB) | todas | pendiente |
| `phoenix-thin` | Apache Phoenix Thin | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.apache.phoenix:phoenix-queryserver-client:6.0.0` (6.0 MB) | todas | pendiente |
| `denodo` | Denodo | `jdbc` | basic | Usuario y contraseña | manual | [archivo del fabricante](https://community.denodo.com/drivers/jdbc) | todas | pendiente |
| `duckdb` | DuckDB | `jdbc` | basic | ninguna | descarga al conectar, con SHA-256 | `org.duckdb:duckdb_jdbc:1.5.6.0` (81.2 MB) | todas | pendiente |
| `elasticsearch` | Elasticsearch | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.elasticsearch.plugin:x-pack-sql-jdbc:8.19.5` (0.8 MB) | todas | pendiente |
| `firebird` | Firebird | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.firebirdsql.jdbc:jaybird:6.0.6` (1.5 MB) | todas | pendiente |
| `spanner` | Google Cloud Spanner | `jdbc` | basic | Archivo de clave de cuenta de servicio<br>Credenciales de este equipo | descarga al conectar, con SHA-256 | `com.google.cloud:google-cloud-spanner-jdbc:2.46.0:single-jar-with-dependencies` (64.4 MB) | todas | pendiente |
| `influxdb` | InfluxDB | `jdbc` | basic | Token de acceso | descarga al conectar, con SHA-256 | `org.apache.arrow:flight-sql-jdbc-driver:19.0.0` (45.1 MB) | todas | pendiente |
| `mimer` | Mimer SQL | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.mimer.jdbc:mimjdbc:3.42.3` (0.2 MB) | todas | pendiente |
| `openedge` | OpenEdge | `jdbc` | basic | Usuario y contraseña | manual | [archivo del fabricante](https://docs.progress.com/category/openedge-sql-jdbc) | todas | pendiente |
| `saphana` | SAP HANA | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.sap.cloud.db.jdbc:ngdbc:2.30.11` (1.5 MB) | todas | pendiente |
| `singlestore` | SingleStore | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `com.singlestore:singlestore-jdbc-client:1.2.12` (0.7 MB) | todas | pendiente |
| `tarantool` | Tarantool | `jdbc` | basic | Usuario y contraseña | descarga al conectar, con SHA-256 | `org.tarantool:connector:1.9.4` (0.2 MB) | todas | pendiente |
| `teradata` | Teradata Vantage | `jdbc` | basic | Usuario y contraseña<br>LDAP: cuenta del directorio<br>Con el navegador (SSO) | descarga al conectar, con SHA-256 | `com.teradata.jdbc:terajdbc:20.00.00.60` (1.2 MB) | todas | pendiente |
| `tibero` | Tibero | `jdbc` | basic | Usuario y contraseña | manual | [archivo del fabricante](https://technet.tmaxsoft.com/) | todas | pendiente |

## Licencias de terceros con condiciones propias

- **Oracle**: https://www.oracle.com/downloads/licenses/oracle-free-license.html
- **InterSystems IRIS**: https://www.intersystems.com/IERTU/
- **Oracle 10g–11g (legacy)**: https://www.oracle.com/downloads/licenses/oracle-free-license.html
- **Elasticsearch**: https://www.elastic.co/licensing/elastic-license

La app muestra estas condiciones antes de descargar el driver y no lo redistribuye.
