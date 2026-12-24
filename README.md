<p align="center"><img src="docs/imagenes/icono.png" width="96" alt=""></p>
<h1 align="center">DBFlow</h1>
<p align="center">All your databases in one light app, with an assistant that can run without leaving your computer.</p>
<p align="center"><b><a href="https://github.com/sorodriguezz/DBFlow/releases/latest">Download DBFlow</a></b> · Mac · Windows</p>
<p align="center"><b>English</b> · <a href="README.es.md">Español</a></p>

![A query and its results](docs/imagenes/consola-en.png)

DBFlow is a desktop app for browsing, querying and editing data. It opens instantly, asks for no account and never sends your data anywhere on its own.

## What you can do

- **Connect to almost any database.** PostgreSQL, MySQL, MariaDB, SQL Server, SQLite, MongoDB, Redis, Oracle, InterSystems IRIS and dozens more. The catalogue has 66 entries; [this list](docs/drivers.md) shows which ones were tested against a real server (in Spanish).
- **Write SQL with less typing.** The console offers what comes next: tables after `FROM`, columns after `WHERE`, and the whole condition of a `JOIN`.
- **Edit like a spreadsheet, without surprises.** Change the cells, review the SQL that will run, and only then apply it.
- **Take care of production.** Mark a connection as production and it asks before writing. Mark it read-only and it won't write.
- **Open files as if they were tables.** CSV, Parquet and JSON, even combined in one query. They are never uploaded.
- **See your data.** Charts, table diagrams and schema comparison.
- **Move data in and out.** Import CSV, Excel or JSON, export to Excel, CSV, JSON or SQL, and make backups.
- **Look into your queues.** Kafka, Azure Event Hubs, RabbitMQ and NATS: read messages, publish them and see how far behind each consumer is, without disturbing what others are reading.

![The console offering the condition of a JOIN](docs/imagenes/autocompletado-en.png)

## An assistant on your terms

Ask in your own words and get SQL ready to review. **It never runs it for you.**

You choose who answers:

- **A model on your computer.** Download a small one, such as Qwen or Gemma, from the app itself, or use Ollama. Nothing leaves your machine.
- **The tool you already use**: Claude Code, Codex or Antigravity, with your own account.
- **An API key**, if you prefer.

With any of them you also choose which model answers.

It starts switched off, and asks for permission on each connection before sending anything. Under the question you always see who it goes to; open that line to see what is sent.

## Your look

Light or dark, with any accent colour you like. In English or Spanish. It first opens in English, in your system's mode and with a neutral accent: black on light, white on dark.

![A chart in dark mode](docs/imagenes/grafico-en.png)

## Actually light

| | |
| --- | --- |
| Download | 17 MB |
| Installed size | 39 MB |
| Time to open | 0.3 to 0.5 seconds |
| Memory when idle | about 150 MB, including the engine that draws the window |
| Processor when idle | 0% |
| Exporting a million rows | under 1 second to CSV, using 2 MB more memory |

Measured with the installed app on a Mac with an M4 chip and 16 GB. On Linux it takes more memory, because the web engine is a different one: about 550 MB in the virtual machine without a graphics card where it was tested. Windows hasn't been measured yet.

It stays small because it uses the browser engine your system already has instead of bundling one. Opening it starts nothing else: no Java, no services, no connections to your databases. What some databases need is downloaded only when you ask for it:

| Only if you use… | It downloads |
| --- | --- |
| The Files section (CSV, Parquet and JSON) | 19 MB |
| Oracle, IRIS and others that connect through Java | That database's driver, in the version you choose, and, if you have no Java, one just for the app |
| A model on your computer | 1.1 to 3.1 GB |

A local model uses its own memory while it answers: between 1.6 and 3.5 GB for the ones the app offers. It is freed after 5 minutes without use.

## Install

Download the package for your system from the [latest version](https://github.com/sorodriguezz/DBFlow/releases/latest).

**Mac.** Open the `.dmg` and drag DBFlow to Applications. The first time, macOS will say it doesn't know the developer: go to **System Settings › Privacy & Security** and choose **Open Anyway**. There is one version for Apple chips (`arm64`) and one for Intel (`x64`).

**Windows.** Run the `.exe` installer. If SmartScreen warns you, choose **More info › Run anyway**.

**Linux.** Install the `.deb` by double-clicking it or with `sudo apt install ./DBFlow_….deb`. There is also an AppImage: make it executable and open it. Saving passwords needs GNOME Keyring or KWallet. Linux packages are not in the releases: they are [built by hand](docs/desarrollo.md) (in Spanish).

**It keeps itself up to date** on Mac and Windows. When there is a new version, a button shows at the top right: press it and the app downloads it, installs it and opens again, with your data as it was. It only accepts versions signed by DBFlow.

## Getting started

1. Press **New connection**, or **Open a SQLite file** if you just want to try it.
2. Pick a table in the tree, or open a console and type.
3. Run with `Ctrl` + `Enter`, or `⌘` + `Enter` on a Mac.

Coming from CodeFlow? [Bring your connections](docs/migracion.md) (in Spanish).

> The installers aren't signed yet, which is why those warnings appear. The Windows versions haven't been built or tested yet: the state of each system is in [platforms](docs/plataformas.md) (in Spanish).

## Your data is yours

- Passwords live in your system's credential store, never in a file.
- No telemetry and no accounts.
- Signing in with Microsoft needs nothing installed: you type your account and password in the connection. The browser opens only if it asks for a second step.
- On Mac and Windows, the app asks GitHub whether there is a new version. It sends nothing of yours, and you can turn it off in Settings.
- The app's backups carry no passwords.

## More

The guides are in Spanish: [drivers](docs/drivers.md) · [platforms](docs/plataformas.md) · [troubleshooting](docs/diagnostico.md) · [coming from CodeFlow](docs/migracion.md)

For developers: [building](docs/desarrollo.md) · [adding a driver](docs/agregar-driver.md) · [signing](docs/firma.md) · [tests](docs/pruebas.md) · [parity with CodeFlow](docs/paridad.md) · [licences](docs/licencias.md)

DBFlow derives from CodeFlow, © 2026 Sebastián Rodríguez Zapata, and keeps [its licence](docs/LICENCIA-CodeFlow.txt). It has no distribution licence of its own yet.
