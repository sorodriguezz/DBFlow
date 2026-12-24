# Compilar y desarrollar

## Requisitos

| Sistema | Qué instalar |
| --- | --- |
| Todos | Node 22 o posterior, pnpm 11.5.0, Rust 1.99.1, un JDK 21 (compila el puente JDBC) |
| macOS | Herramientas de línea de comandos de Xcode |
| Linux (Ubuntu 22.04+) | `libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev patchelf xdg-utils file build-essential` |
| Windows | Visual Studio Build Tools con C++ y WebView2 (ya viene en Windows 11) |

## Arrancar

Los mismos comandos sirven en los tres sistemas; ninguno depende de Bash.

```
pnpm install --frozen-lockfile
pnpm tauri dev
```

## Empaquetar

```
pnpm tauri build --bundles app,dmg          # macOS
pnpm tauri build --bundles deb,appimage     # Linux
pnpm tauri build --bundles nsis             # Windows
node scripts/collect-artifacts.mjs --target <target de Rust> --out artefactos
```

El último paso lee la cabecera del ejecutable para comprobar la arquitectura, exige que el puente JDBC esté dentro y escribe los SHA-256. Si algo no cuadra, falla.

Los instaladores **no están firmados** con una identidad de desarrollador ([firma](firma.md)). En macOS llevan firma ad hoc: la primera vez hay que autorizarlos en Ajustes del Sistema › Privacidad y seguridad. En Windows, SmartScreen avisará.

## Comprobar

```
pnpm typecheck
pnpm test
pnpm docs:drivers --check
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --lib
```

Las pruebas contra motores reales están en [pruebas.md](pruebas.md).

## Integración continua

- `verificar.yml`: versión, tipos, pruebas, Clippy y motores en contenedores. Corre en cada PR y antes de publicar.
- `empaquetar.yml`: compila, instala, abre y desinstala. A mano, los seis destinos, y deja los instaladores como artefactos.
- `publicar.yml`: en cada subida a `main`. Si trae una versión nueva, publica macOS y Windows, en ARM64 y x64.
- `reintentar.yml`: relanza la publicación cuando GitHub no tenía una máquina libre.

Ninguno se ha ejecutado todavía.

## Publicar una versión

El repositorio `sorodriguezz/DBFlow` debe seguir siendo **público**: la app busca ahí las versiones, sin cuenta. La clave de las actualizaciones ya está puesta como secreto ([firma](firma.md)).

La primera subida a `main` publica la versión que traiga `package.json`. Las siguientes, cuando la cambies:

```
pnpm release 0.2.0     # escribe la versión en los tres archivos que la llevan
```

Súbelo a `main` y el resto es automático. La versión se publica al final y de una vez: si algo falla antes, no queda nada a medias. Las apps instaladas la ofrecen arriba a la derecha.

Linux no se publica ni se actualiza solo: sus paquetes salen de lanzar **Empaquetar** a mano.

## Cómo está organizado

- `src/`: la interfaz. Decide la intención y muestra SQL y cambios.
- `src-tauri/src/`: permisos, credenciales, sesiones, disco, drivers y ejecución. Lo que protege los datos se valida aquí, no solo en pantalla.
- `src-tauri/java/`: el puente JDBC.
- `src/lib/db/driverCatalog.json`: el catálogo que comparten ambas mitades.

## Aislar los datos de prueba

`DBFLOW_HOME` lleva la app a otra carpeta. Mueve también las credenciales a un servicio propio del llavero, así que un perfil de prueba no lee ni escribe las contraseñas del real.

```
DBFLOW_HOME=/ruta/desechable pnpm tauri dev               # macOS y Linux
$env:DBFLOW_HOME = "C:\ruta\desechable"; pnpm tauri dev   # PowerShell
```

Con `DBFLOW_HOME` puede haber dos copias abiertas a la vez.

## Otras variables

| Variable | Cuándo | Para qué |
| --- | --- | --- |
| `DBFLOW_ENTRA_CLIENT_ID` | Al compilar | La aplicación con que se inicia sesión en Microsoft. Sin ella se usa la pública de Azure CLI |
| `DBFLOW_UPDATES` | Al ejecutar, solo en depuración | `"<dirección> <clave pública>"`: otro lugar donde buscar versiones, para probar la actualización |

`DBFLOW_SAVE_DIR` existe solo en compilaciones de depuración: guarda las exportaciones en esa carpeta sin abrir el diálogo, para recorridos automáticos.
