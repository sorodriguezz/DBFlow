<p align="center"><img src="docs/imagenes/icono.png" width="96" alt=""></p>
<h1 align="center">DBFlow</h1>
<p align="center">Todas tus bases de datos en una app liviana, con un asistente que puede funcionar sin salir de tu equipo.</p>
<p align="center"><b><a href="https://github.com/sorodriguezz/DBFlow/releases/latest">Descargar DBFlow</a></b> · Mac · Windows</p>
<p align="center"><a href="README.md">English</a> · <b>Español</b></p>

![Una consulta con sus resultados](docs/imagenes/consola-es.png)

DBFlow es una aplicación de escritorio para mirar, consultar y editar datos. Se abre al instante, no pide cuenta y no envía tus datos a ninguna parte por su cuenta.

## Qué puedes hacer

- **Conectarte a casi cualquier base.** PostgreSQL, MySQL, MariaDB, SQL Server, SQLite, MongoDB, Redis, Oracle, InterSystems IRIS y decenas más. El catálogo trae 66 entradas; [aquí](docs/drivers.md) se ve cuáles están probadas contra un servidor real.
- **Escribir SQL con menos teclas.** La consola ofrece lo que sigue: tablas después de `FROM`, columnas después de `WHERE` y la condición completa de un `JOIN`.
- **Editar como en una planilla, sin sustos.** Cambias las celdas, revisas el SQL que se va a ejecutar y recién entonces lo aplicas.
- **Cuidar producción.** Marca una conexión como producción y pedirá confirmación antes de escribir. Márcala como solo lectura y no escribirá.
- **Abrir archivos como si fueran tablas.** CSV, Parquet y JSON, también combinados en una misma consulta. No se suben a internet.
- **Ver tus datos.** Gráficos, diagramas de tablas y comparación entre dos esquemas.
- **Llevar y traer.** Importa CSV, Excel o JSON, exporta a Excel, CSV, JSON o SQL y haz respaldos.
- **Mirar tus colas.** Kafka, Azure Event Hubs, RabbitMQ y NATS: lee mensajes, publícalos y mira cuánto le falta a cada consumidor, sin alterar lo que otros están leyendo.

![La consola ofreciendo la condición de un JOIN](docs/imagenes/autocompletado-es.png)

## Un asistente a tu manera

Pregunta con tus palabras y recibe el SQL listo para revisar. **Nunca lo ejecuta por ti.**

Tú eliges quién responde:

- **Un modelo en tu equipo.** Descarga uno pequeño, como Qwen o Gemma, desde la misma app, o usa Ollama. Nada sale de tu computador.
- **La herramienta que ya usas**: Claude Code, Codex o Antigravity, con tu propia cuenta.
- **Una clave de API**, si lo prefieres.

En todos eliges también qué modelo responde.

Viene apagado y pide permiso en cada conexión antes de enviar algo. Bajo la pregunta siempre ves a quién va; abre esa línea para ver qué se envía.

## A tu gusto

Claro u oscuro, con el color de acento que quieras. En inglés o en español. La primera vez se abre en inglés, con el modo de tu sistema y un acento neutro: negro sobre claro, blanco sobre oscuro.

![Un gráfico en modo oscuro](docs/imagenes/grafico-es.png)

## Liviana de verdad

| | |
| --- | --- |
| Descarga | 17 MB |
| Espacio instalada | 39 MB |
| En abrir | 0,3 a 0,5 segundos |
| Memoria en reposo | unos 150 MB, contando el motor que dibuja la ventana |
| Procesador en reposo | 0 % |
| Exportar un millón de filas | menos de 1 segundo a CSV, con 2 MB más de memoria |

Medido con la app instalada en un Mac con chip M4 y 16 GB. En Linux ocupa más memoria, porque el motor web es otro: unos 550 MB en la máquina virtual sin tarjeta gráfica donde se probó. En Windows aún no se ha medido.

Pesa poco porque usa el navegador que tu sistema ya trae, en vez de incluir uno propio. Al abrirla no arranca nada más: ni Java, ni servicios, ni conexiones a tus bases. Lo que algunas bases necesitan se descarga solo si lo pides:

| Solo si usas… | Se descarga |
| --- | --- |
| La sección Archivos (CSV, Parquet y JSON) | 19 MB |
| Oracle, IRIS y otras que se conectan con Java | El driver de esa base, en la versión que elijas, y, si no tienes Java, uno propio de la app |
| Un modelo en tu equipo | De 1,1 a 3,1 GB |

Un modelo local consume su propia memoria mientras responde: entre 1,6 y 3,5 GB los que ofrece la app. La libera tras 5 minutos sin uso.

## Instalar

Descarga el paquete de tu sistema desde la [última versión](https://github.com/sorodriguezz/DBFlow/releases/latest).

**Mac.** Abre el `.dmg` y arrastra DBFlow a Aplicaciones. La primera vez macOS avisará que no conoce al desarrollador: ve a **Ajustes del Sistema › Privacidad y seguridad** y elige **Abrir de todos modos**. Hay una versión para chip Apple (`arm64`) y otra para Intel (`x64`).

**Windows.** Ejecuta el instalador `.exe`. Si SmartScreen avisa, elige **Más información › Ejecutar de todas formas**.

**Linux.** Instala el `.deb` con doble clic o con `sudo apt install ./DBFlow_….deb`. También hay un AppImage: dale permiso de ejecución y ábrelo. Para guardar contraseñas necesita GNOME Keyring o KWallet. Los paquetes de Linux no van en las versiones: se [compilan a mano](docs/desarrollo.md).

**Se mantiene al día sola** en Mac y Windows. Cuando hay una versión nueva aparece un botón arriba a la derecha: púlsalo y la app la descarga, la instala y vuelve a abrirse, con tus datos como estaban. Solo acepta versiones firmadas por DBFlow.

## Empezar

1. Pulsa **Nueva conexión**, o **Abrir un archivo SQLite** si solo quieres probar.
2. Elige una tabla en el árbol, o abre una consola y escribe.
3. Ejecuta con `Ctrl` + `Enter`, o `⌘` + `Enter` en Mac.

¿Vienes de CodeFlow? [Trae tus conexiones](docs/migracion.md).

> Los instaladores aún no están firmados, y por eso aparecen esos avisos. Las versiones de Windows todavía no se han compilado ni probado: el estado de cada sistema está en [plataformas](docs/plataformas.md).

## Tus datos son tuyos

- Las contraseñas se guardan en el llavero de tu sistema, nunca en un archivo.
- No hay telemetría ni cuentas.
- Para entrar con Microsoft no hay que instalar nada: escribes tu cuenta y contraseña en la conexión. Solo si pide un segundo paso se abre el navegador.
- En Mac y Windows, la app consulta en GitHub si hay una versión nueva. No envía nada tuyo, y se puede apagar en Ajustes.
- Los respaldos de la app no llevan contraseñas.

## Más información

[Drivers](docs/drivers.md) · [Plataformas](docs/plataformas.md) · [Problemas frecuentes](docs/diagnostico.md) · [Venir desde CodeFlow](docs/migracion.md)

Para quien desarrolla: [compilar](docs/desarrollo.md) · [agregar un driver](docs/agregar-driver.md) · [firma](docs/firma.md) · [pruebas](docs/pruebas.md) · [paridad con CodeFlow](docs/paridad.md) · [licencias](docs/licencias.md)

DBFlow deriva de CodeFlow, © 2026 Sebastián Rodríguez Zapata, y conserva [su licencia](docs/LICENCIA-CodeFlow.txt). Aún no tiene una licencia de distribución propia.
