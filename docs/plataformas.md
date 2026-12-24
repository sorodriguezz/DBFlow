# Plataformas

Estado al 23 de diciembre de 2026, versión 0.1.0. Ningún instalador está firmado con una identidad de desarrollador.

- **Sí**: se hizo y funcionó en esa arquitectura.
- **Emulado**: funcionó, pero bajo Rosetta en un Mac con chip Apple. Falta repetirlo en un equipo con esa arquitectura.
- **Pendiente**: no se ha hecho.

| Paso | macOS ARM64 | macOS x64 | Linux ARM64 | Linux x64 | Windows ARM64 | Windows x64 |
| --- | --- | --- | --- | --- | --- | --- |
| Compilar | Sí | Sí, cruzado desde ARM64 | Sí | Sí, emulado | Pendiente | Pendiente ⁱ |
| Arquitectura del ejecutable | `arm64` | `x86_64` | AArch64 | x86-64 | Pendiente | Pendiente |
| Empaquetar | `.dmg` | `.dmg` | `.deb` y AppImage | `.deb` y AppImage | Pendiente | Pendiente |
| Instalar en una ruta con espacios y ñ | Sí | Sí | No aplica (`.deb`) | No aplica (`.deb`) | Pendiente | Pendiente |
| Abrir | Sí | Emulado | Sí | Emulado | Pendiente | Pendiente |
| Leer una tabla SQLite | Sí | Emulado | Sí | Emulado | Pendiente | Pendiente |
| Guardar y releer en el llavero ⁱⁱ | Sí | Pendiente | Sí, GNOME Keyring | Pendiente | Pendiente | Pendiente |
| JDBC con el puente del paquete ⁱⁱ | Sí | Pendiente | Sí | Pendiente | Pendiente | Pendiente |
| DuckDB ⁱⁱ | Sí | Pendiente | Sí | Pendiente | Pendiente | Pendiente |
| Cerrar sin dejar procesos | Sí | Emulado | Sí | Emulado | Pendiente | Pendiente |
| Desinstalar | Borrar la app | Borrar la app | Sí | Emulado | Pendiente | Pendiente |

ⁱ El código para Windows x64 pasa la comprobación de Rust (`cargo check --all-targets --target x86_64-pc-windows-gnu`). Eso descarta errores de compilación propios de Windows, pero no produce el programa final ni prueba que funcione.

ⁱⁱ Comprobado con las pruebas de Rust en ese sistema, que usan el mismo código que la app. En JDBC, con el puente que viene dentro del paquete instalado.

Linux se probó en Ubuntu 24.04 limpio, sin Node, Rust ni Java, con pantalla virtual X11. Wayland está pendiente. El AppImage x64 se abrió con una copia a la que se le quitó la marca de la cabecera (3 bytes), porque Rosetta no la reconoce; el archivo entregado la conserva.

## Tamaño y consumo

| | macOS ARM64 | macOS x64 | Linux ARM64 `.deb` | Linux ARM64 AppImage |
| --- | --- | --- | --- | --- |
| Descarga ⁱᵛ | 17,1 MB | 18,5 MB | 19,6 MB | 94 MB (incluye el motor web) |
| Abrir | 0,3 a 0,5 s | — | 0,2 a 0,3 s | 0,4 a 0,9 s |
| Instalada | 39 MB | — | 43 MB | — |
| Memoria en reposo | 150 MB | — | 550 MB ⁱⁱⁱ | 555 MB ⁱⁱⁱ |

ⁱⁱⁱ En una máquina virtual sin tarjeta gráfica, donde el motor web dibuja con el procesador. Con `WEBKIT_DISABLE_DMABUF_RENDERER=1` bajó a 330 MB. Falta medirlo en un equipo Linux con gráficos.

ⁱᵛ En Linux x64: 20,7 MB el `.deb` y 97 MB el AppImage.

## Qué necesita cada sistema

| Sistema | Requisito |
| --- | --- |
| macOS | 13.3 o posterior: la interfaz usa funciones del motor web de Safari 16.4. Probado en 27.3 |
| Linux | glibc 2.35 (Ubuntu 22.04, Debian 12 o posterior), WebKitGTK 4.1 y GTK 3, que el `.deb` instala. Secret Service (GNOME Keyring o KWallet) para guardar contraseñas |
| Windows | 10 u 11 de 64 bits. WebView2: viene en Windows 11 y el instalador lo descarga si falta |

Solo si se usan: Java 17 o posterior para JDBC y DuckDB para archivos (la app ofrece descargarlos), `ssh` para túneles y las herramientas de cada motor para respaldos. Microsoft Entra no necesita nada: la cuenta y la contraseña se escriben en la conexión. BigQuery puede usar un archivo de clave en vez de la sesión de `gcloud`.

Los modelos que descarga el asistente usan entre 1,6 y 3,5 GB de memoria mientras responden, y de 1,1 a 3,1 GB de disco. Hay versión de llama.cpp para los seis destinos; solo se ha probado en macOS ARM64.

El paquete de Linux se llama `db-flow`: se quita con `sudo apt remove db-flow`. Los datos del usuario quedan en su carpeta.

## Cómo completar lo pendiente

1. Subir el proyecto a un repositorio de GitHub.
2. En **Actions**, ejecutar a mano **Empaquetar**. Usa máquinas de las seis arquitecturas. En macOS y Windows, además instala el paquete, lo abre y comprueba que cierra bien; en Windows también lo desinstala.
3. Descargar los artefactos y repetir la tabla de arriba en un equipo Windows de cada arquitectura.

Los flujos están escritos y revisados, pero nunca se han ejecutado. Cómo publicar una versión está en [desarrollo](desarrollo.md#publicar-una-versión).
