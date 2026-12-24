# Diagnóstico

## Java y drivers JDBC

- **Pide descargar un driver.** Es la primera conexión con ese motor. Se baja el driver y, si no hay Java 17 o posterior, un Java 21 propio de la app. Nada de eso ocurre al abrirla.
- **La huella no coincide.** La descarga quedó cortada o la red la modificó (un proxy corporativo, por ejemplo). El archivo se descarta; se puede reintentar o elegir el JAR a mano en **Drivers**.
- **Falta el puente JDBC.** En una instalación, reinstala. En desarrollo, `pnpm jdbc:bridge` con un JDK 21.
- **El servidor es más antiguo o más nuevo que el driver.** En **Drivers**, elige otra **Versión**. Vale para todas las conexiones que usan ese driver. Las listas salen de Maven Central y la descarga se comprueba con la huella publicada ahí. Los drivers que no están en Maven no ofrecen la opción.
- La máquina virtual de Java se cierra sola al cerrar la última conexión que la usa.

## Cuenta de Microsoft (Entra ID)

- No hace falta instalar Azure CLI. En **Autenticación** elige **cuenta y contraseña** y escríbelas en el formulario: no se abre ninguna página.
- **Pide algo más que la contraseña.** Tu organización exige un segundo paso (MFA), un equipo autorizado o su propia página de acceso. Microsoft solo lo permite en el navegador: elige **con segundo paso (MFA)**. Se hace una vez y la sesión queda en el llavero.
- **En PostgreSQL o MySQL entras con el rol de un grupo.** Ponlo en la opción `entra_role`, en **Avanzado**.
- **Microsoft dice que la aplicación está bloqueada o pide aprobación.** La app se presenta como «Azure CLI», y tu organización puede no permitirla. Pide el ID de una aplicación propia, de tipo público y con `http://localhost` como dirección de respuesta, y ponlo en **Directorio y aplicación…**.
- **Entra, pero el servidor te rechaza.** La cuenta existe y no tiene permiso en esa base: lo da quien la administra. Si el servidor está en un directorio donde eres invitado, indícalo en **Directorio y aplicación…**.

## Formas de entrar

En **General › Autenticación** se elige cómo entrar, y debajo aparece solo lo que esa forma pide. La lista de cada motor está en [drivers.md](drivers.md).

- **SQL Server con cuenta de Windows.** Usa el driver JDBC de Microsoft, con el usuario, la contraseña y el dominio que escribas. Ese driver se descarga una vez y su explorador es más simple. Entrar con la sesión de Windows ya abierta, sin escribir la contraseña, no está disponible.
- **pgpass.** Debe haber una línea para ese servidor, puerto, base y usuario, y solo tu usuario puede leer el archivo (`chmod 600 ~/.pgpass`).
- **LDAP y certificados** van siempre por TLS, aunque la conexión no lo pida.
- **Oracle con wallet (`cwallet.sso`).** Indica la carpeta en **Nombre TNS** y añade el archivo `oraclepki.jar` de Oracle en **Drivers**: el driver no lo trae.
- **«Credenciales de este equipo»** usa lo que ya configuraron las herramientas de Google o AWS. Si no las tienes, elige un archivo de clave o unas claves de acceso.
- **Redshift, RDS y Aurora con IAM** y **Kerberos** no están en el formulario.

## Túnel SSH

- **La clave del servidor no es conocida.** La app muestra su huella y espera. Compárala con la que te dé quien administra el servidor.
- **La clave cambió.** Se corta la conexión a propósito. Puede ser una reinstalación o una suplantación: confírmalo antes de aceptar la nueva.
- El túnel usa el `ssh` del sistema. Si `ssh usuario@servidor` falla en la terminal, fallará aquí. En Windows, instala el cliente OpenSSH desde las características opcionales.
- El certificado de la base se sigue comprobando aunque haya túnel.

## DuckDB (archivos)

- Si hay un `duckdb` 1.2.0 o posterior en el `PATH`, se usa ese. Si no, la app ofrece descargarlo y comprueba su SHA-256.
- **Permission Error al leer un archivo.** Las consultas solo alcanzan los archivos y carpetas que abriste; es intencionado.

## Modelo descargado

- **Se equivoca más que uno grande.** Es lo esperable: revisa el SQL antes de ejecutarlo. Si el equipo tiene memoria, usa Qwen3.5 4B.
- **La primera respuesta tarda.** El modelo se carga al preguntar, y se descarga de la memoria tras 5 minutos sin uso.
- **La descarga se cortó.** Vuelve a pulsar **Descargar**. Nada se usa hasta comprobar su huella.

## Colas

- **«It has to announce an address this computer can reach».** El broker de Kafka responde, pero envía a la app a otra dirección que no se alcanza. Es habitual en contenedores: revisa `advertised.listeners`.
- **«signed by an authority this computer does not know».** Elige el certificado de la CA en la conexión.
- **«There is no virtual host named…».** En RabbitMQ, escribe el virtual host tal como está en el servidor; vacío es `/`.
- **Emulador de Event Hubs.** Pega su cadena de conexión, con `UseDevelopmentEmulator=true`, y deja vacío el namespace: usa el puerto 9092.

## Actualizaciones

- La app busca una versión nueva al abrir y cada seis horas. Con `pnpm tauri dev` esa sección no aparece: solo se actualiza una app instalada. Se apaga en **Ajustes › Acerca de**.
- **«The download is not signed by DBFlow».** El archivo no es de quien publica la app, o llegó alterado. No se instaló nada.
- **macOS pide permiso para el llavero.** Ocurre una sola vez al pasar de una versión anterior, que guardaba las contraseñas de otra forma: escribe la contraseña de tu Mac y no vuelve a preguntar.
- En Linux no hay actualización automática: instala el paquete nuevo encima.

## Contraseñas

- **No se puede usar el almacén de credenciales.** El llavero está bloqueado o, en Linux, no hay un servicio Secret Service (GNOME Keyring o KWallet) en marcha. La app no guarda la contraseña en claro como alternativa: ofrece usarla solo hasta cerrar.

## «La conexión se cortó antes de la respuesta»

La escritura pudo aplicarse o no, y nadie puede saberlo desde aquí. No se repite sola: consulta los datos antes de volver a ejecutarla.

## Respaldos

PostgreSQL, MySQL, MariaDB y MongoDB usan las herramientas de su fabricante (`pg_dump`, `mysqldump`, `mongodump`), que hay que tener instaladas. SQLite no necesita nada. SQL Server, Oracle e IRIS hacen su respaldo en el servidor.
