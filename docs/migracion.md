# Traer conexiones desde CodeFlow

DBFlow no abre el perfil de CodeFlow ni lo modifica. Hay dos caminos.

## Todas a la vez

1. **Cierra CodeFlow.** Así su archivo queda completo.
2. **Copia `codeflow.db`** a otra carpeta. Si junto a él hay archivos `-wal` y `-shm`, cópialos también. Está en la carpeta `CodeFlow` de los datos de tu usuario: `~/Library/Application Support` en macOS, `%LOCALAPPDATA%` en Windows, `~/.local/share` en Linux.
3. En DBFlow, **Ajustes › Importar y exportar › Elegir archivo…** y elige la copia. Si eliges el archivo en uso, la app lo rechaza.
4. Revisa la vista previa. Cada fila dice qué se omite y si ya existe.
5. **Importar.**

La copia se abre en solo lectura. La importación entra entera o no entra.

### Qué viene y qué no

| Viene | No viene |
| --- | --- |
| Conexiones, grupos, espacios y lo que compartían | Contraseñas guardadas en el llavero: cada conexión pide la suya la primera vez |
| Consolas guardadas | Scripts de inicio y opciones del driver que podrían ejecutar algo |
| Brokers | Drivers personalizados, JAR y opciones de Java |
| Historial, solo si marcas la casilla | Rutas a certificados y claves, salvo que marques conservarlas |
| | Permisos y cuentas de IA |

Una contraseña que estuviera escrita dentro de la dirección pasa al llavero de tu sistema y sale de la dirección.

Importar de nuevo la misma copia no duplica: lo que ya existe se omite. **Importar una copia** crea otra con distinto nombre.

## Una sola conexión

Pega el enlace `codeflow://connection?d=…` al crear una conexión, o al importar una. DBFlow no registra ese enlace en el sistema, así que CodeFlow sigue abriendo los suyos.

## Respaldo propio

**Exportar un respaldo** guarda conexiones, grupos, consolas, brokers, snippets y preferencias en un JSON. Quedan fuera las contraseñas, el historial y los resultados. Se importa por el mismo camino.
