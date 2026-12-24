# Licencias y atribuciones

DBFlow parte del cliente de bases de datos de CodeFlow (© 2026 Sebastián Rodríguez Zapata), en el commit `959bda659170bedcd5218ee61c762da804d0f646`. La licencia de ese origen está copiada en [`LICENCIA-CodeFlow.txt`](LICENCIA-CodeFlow.txt): es de código visible y no permite obras derivadas a terceros. **A DBFlow no se le ha asignado una licencia de distribución**; decidirla le corresponde a quien posee los derechos, y conviene hacerlo antes de publicar.

## Lo que se incluye en la aplicación

- Tipografías Onest y JetBrains Mono, SIL Open Font License 1.1.
- Editor Monaco, MIT.
- Puente JDBC propio (`src-tauri/java`), sin dependencias.
- Logotipos de los proveedores de IA, de `gilbarbara/logos`, CC0 1.0. Las marcas son de sus dueños y solo identifican a cada uno.

## Lo que se descarga solo si se pide

| Componente | Licencia |
| --- | --- |
| Entorno Java 21 (Eclipse Temurin) | GPL-2.0 con Classpath Exception |
| DuckDB CLI 2.0.1 | MIT |
| llama.cpp | MIT |
| Modelos Qwen3.5 4B y 2B, Qwen2.5 Coder 1.5B y Gemma 4 E2B | Apache-2.0 |
| Drivers JDBC | la de cada fabricante; algunos, como el de Oracle o el de IRIS, son propietarios. La app los baja de su origen y no los redistribuye |

## Paquetes npm que llegan a la app (49)

**(MPL-2.0 OR Apache-2.0)**: dompurify 3.5.2.

**Apache-2.0 OR MIT**: @tauri-apps/api 2.13.0.

**BSD-3-Clause**: d3-ease 3.0.2, moo 0.5.3.

**CC0-1.0**: railroad-diagrams 1.0.0.

**ISC**: d3-color 3.1.1, d3-dispatch 3.0.2, d3-drag 3.0.1, d3-interpolate 3.0.2, d3-selection 3.0.1, d3-timer 3.0.2, d3-transition 3.0.2, d3-zoom 3.0.1, lucide-react 1.95.0.

**MIT**: @monaco-editor/loader 1.7.0, @monaco-editor/react 4.7.0, @types/d3-color 3.1.3, @types/d3-drag 3.0.7, @types/d3-interpolate 3.0.4, @types/d3-selection 3.0.14, @types/d3-transition 3.0.9, @types/d3-zoom 3.0.9, @types/react 19.3.4, @types/react-dom 19.3.0, @types/trusted-types 2.0.7, @vscode/diff 0.0.2-145, @xyflow/react 13.1.0, @xyflow/system 1.0.2, classcat 5.0.5, commander 2.20.3, csstype 3.2.4, discontinuous-range 1.0.0, marked 14.0.0, 18.4.4, monaco-editor 0.58.0, nearley 2.20.1, randexp 0.4.6, react 19.3.1, react-compiler-runtime 1.0.0, react-dom 19.3.1, ret 0.1.15, scheduler 0.28.0, sql-formatter 15.10.1, state-local 1.0.7, zustand 5.1.1.

**MIT OR Apache-2.0**: @tauri-apps/plugin-dialog 2.9.0, @tauri-apps/plugin-opener 2.7.3.

**OFL-1.1**: @fontsource-variable/jetbrains-mono 5.3.0, @fontsource-variable/onest 5.3.2.

**Python-2.0**: argparse 2.0.1.

## Crates de Rust (718, contando las de otras plataformas y las de compilación)

| Licencia | Cantidad |
| --- | --- |
| MIT OR Apache-2.0 | 353 |
| MIT | 163 |
| Apache-2.0 OR MIT | 74 |
| Zlib OR Apache-2.0 OR MIT | 20 |
| Unicode-3.0 | 18 |
| Unlicense OR MIT | 17 |
| Apache-2.0 | 12 |
| BSD-3-Clause | 6 |
| Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | 6 |
| MPL-2.0 | 5 |
| Apache-2.0 OR ISC OR MIT | 4 |
| ISC | 3 |
| MIT OR Apache-2.0 OR Zlib | 3 |
| (MIT OR Apache-2.0) AND Unicode-3.0 | 3 |
| CC0-1.0 OR MIT-0 OR Apache-2.0 | 2 |
| Zlib | 2 |
| MIT OR Zlib OR Apache-2.0 | 2 |
| BSD-3-Clause OR MIT OR Apache-2.0 | 2 |
| MIT OR Apache-2.0 OR LGPL-2.1-or-later | 2 |
| Apache-2.0 OR BSL-1.0 OR MIT | 2 |
| CDLA-Permissive-2.0 | 2 |
| BSD-2-Clause OR Apache-2.0 OR MIT | 2 |
| 0BSD OR MIT OR Apache-2.0 | 1 |
| Apache-2.0 OR MIT OR Zlib | 1 |
| ISC AND (Apache-2.0 OR ISC) | 1 |
| ISC AND (Apache-2.0 OR ISC) AND Apache-2.0 AND MIT AND BSD-3-Clause AND (Apache-2.0 OR ISC OR MIT) AND (Apache-2.0 OR ISC OR MIT-0) | 1 |
| BSD-3-Clause AND MIT | 1 |
| BSD-3-Clause OR MIT | 1 |
| Apache-2.0 AND MIT | 1 |
| (Apache-2.0 OR MIT) AND BSD-3-Clause | 1 |
| MIT OR Apache-2.0 OR BSD-1-Clause | 1 |
| (MIT OR Apache-2.0) AND Apache-2.0 | 1 |
| Apache-2.0 AND ISC | 1 |
| Apache-2.0 OR BSL-1.0 | 1 |
| Apache-2.0 WITH LLVM-exception | 1 |
| CC0-1.0 | 1 |
| BSL-1.0 | 1 |

Las que piden atención por no ser permisivas del todo o no declararse:

- **MPL-2.0**: cssparser 0.38.0, cssparser-macros 0.7.1, dtoa-short 0.3.5, option-ext 0.2.0, selectors 0.41.0
- **CC0-1.0**: tiny-keccak 2.0.2
- **CDLA-Permissive-2.0**: webpki-root-certs 1.0.12, webpki-roots 1.0.12
- **BSL-1.0**: xxhash-rust 0.8.21

Inventario sacado de `cargo metadata --locked` y `pnpm licenses list --prod`.
