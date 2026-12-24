# Cómo agregar un driver

## Uno que habla JDBC

Basta una entrada en `src/lib/db/driverCatalog.json`. Copia la del motor más parecido y ajusta:

1. `id` nuevo y estable: se guarda en cada conexión.
2. Nombre, puerto y plantilla de la dirección. `{campo}` es obligatorio, `{campo::valor}` tiene valor por defecto y lo que va entre `[ ]` desaparece si falta alguno de sus campos.
3. Los archivos, con su dirección y su huella (`sha1` de Maven Central o `sha256`). Una descarga cuya huella no coincide se rechaza.
4. Si no entra solo con usuario y contraseña, sus formas de entrar en `logins`: qué casillas pide cada una (`user`, `password`, `fields`) y qué propiedades del driver fija. La primera es la de una conexión nueva. Usa los nombres de la documentación del fabricante y compruébalos en el JAR.
5. Nivel `basic` hasta que tenga prueba contra un servidor real.

Después:

```
pnpm test
cd src-tauri && cargo test --lib datasource && cd ..
pnpm docs:drivers
```

Las pruebas revisan que las dos mitades lean el catálogo igual. `docs/drivers.md` se genera; la evidencia de una prueba real se anota en `docs/drivers-evidencia.json`.

## Uno con protocolo propio

1. Módulo en `src-tauri/src/datasource/`, con las mismas operaciones que `postgres.rs`.
2. Su variante en `DbKind` y en `Session` (`datasource/mod.rs`). El compilador señala cada lugar que falta.
3. Su dialecto en `sqlgen.rs` y sus reglas de solo lectura en `mod.rs`.
4. Su entrada en `src/types/database.ts` y en el catálogo.
5. En `live_tests.rs`, los mismos recorridos que ya usan los demás: consolas y grilla, cancelación, valores, corte y recorrido completo.

## Un JAR que el usuario ya tiene

No requiere cambios: **Orígenes de datos › Drivers** permite elegirlo. Una importación nunca lo hace por su cuenta.
