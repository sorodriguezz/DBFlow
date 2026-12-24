// Writes docs/drivers.md from the catalogue the app itself reads. `--check` only says whether it is current.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const { drivers, runtime } = read("src/lib/db/driverCatalog.json");
const evidence = read("docs/drivers-evidencia.json");
const DOC = join(ROOT, "docs", "drivers.md");

const unknown = Object.keys(evidence).filter((id) => id !== "$comment" && !drivers.some((driver) => driver.id === id));
if (unknown.length) throw new Error(`docs/drivers-evidencia.json names drivers the catalogue doesn't have: ${unknown.join(", ")}`);

const SQL = "consola, explorador, edición, DDL, claves, diagrama, CSV, exportación";
/** What each session does, as its module in `src-tauri/src/datasource/` implements it. */
const CAN = {
  postgres: `${SQL}, respaldo local`,
  supabase: `${SQL}, respaldo local`,
  mysql: `${SQL}, respaldo local`,
  mariadb: `${SQL}, respaldo local`,
  sqlite: `${SQL}, respaldo local`,
  sqlserver: `${SQL}; el respaldo se hace en el servidor`,
  oracle: `${SQL}; el respaldo se hace en el servidor`,
  iris: `${SQL}; el respaldo se hace en su portal`,
  mongodb: "consola propia, documentos, edición, índices, exportación, respaldo local",
  redis: "comandos, claves y valores, exportación",
  jdbc: "consola, explorador, edición con clave primaria, claves, diagrama y exportación, según lo que informe el driver",
};
const MODULE = { supabase: "postgres.rs", mariadb: "mysql.rs", sqlserver: "mssql.rs", mongodb: "mongo.rs" };
const size = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

const dependency = (driver) => {
  if (driver.manual) return `[archivo del fabricante](${driver.manual})`;
  if (!driver.files?.length) return "incluida en la app";
  return driver.files.map((file) => `\`${file.maven ?? file.name}\``).join("<br>") + ` (${size(driver.files.reduce((sum, file) => sum + (file.size ?? 0), 0))})`;
};
const install = (driver) => (driver.manual ? "manual" : driver.files?.length ? "descarga al conectar, con SHA-256" : "ninguna");
/** What the form calls each way of signing in, from the form's own texts. */
const texts = readFileSync(join(ROOT, "src/lib/i18n/es.ts"), "utf8");
const said = (key) => texts.match(new RegExp(`"db\\.${key}": "(.*)",`))?.[1];
const ENTRA = [...readFileSync(join(ROOT, "src/components/db/ConnectionModal.tsx"), "utf8").match(/ENTRA_KINDS[^=]*= \[(.*?)\]/s)[1].matchAll(/"(\w+)"/g)].map(([, kind]) => kind);
const signIn = (driver) => {
  const names = (driver.logins ?? [{ id: "password" }]).map(({ id }) => said(`login.${id}`) ?? said("authPassword"));
  if (driver.file && !driver.defaultUser) return "ninguna";
  if (ENTRA.includes(driver.engine) || driver.id === "sqlserver-jdbc") names.push("Microsoft Entra ID");
  return names.join("<br>");
};
const platforms = (driver) => driver.platforms?.join(", ") ?? "todas";
const proof = (driver) => {
  const found = evidence[driver.id];
  return found ? `${found.fecha} · ${found.contra} · ${found.pruebas}` : "pendiente";
};

const complete = drivers.filter((driver) => driver.support === "complete");
const engines = [...new Set(drivers.map((driver) => driver.engine))];
const row = (cells) => `| ${cells.join(" | ")} |`;
const table = (list) => [
  row(["Identificador", "Nombre", "Motor", "Nivel", "Formas de entrar", "Instalación", "Dependencia", "Plataformas", "Prueba real más reciente"]),
  row(Array(9).fill("---")),
  ...list.map((driver) => row([`\`${driver.id}\``, driver.name, `\`${driver.engine}\``, driver.support, signIn(driver), install(driver), dependency(driver), platforms(driver), proof(driver)])),
];

const text = `<!-- Generado con \`pnpm docs:drivers\` desde src/lib/db/driverCatalog.json. No se edita a mano. -->

# Catálogo de drivers

El catálogo tiene **${drivers.length} identificadores**: ${complete.length} \`complete\` y ${drivers.length - complete.length} \`basic\`. Son entradas para elegir, no motores distintos: los atienden **${engines.length} módulos de sesión**, y ${drivers.filter((driver) => driver.engine === "jdbc").length} de ellas pasan por el mismo puente JDBC.

\`complete\` y \`basic\` son el nivel **declarado**. Lo que se ha comprobado contra un servidor real está en la última columna: ${Object.keys(evidence).length - 1} identificadores tienen prueba y el resto está pendiente. Que una entrada comparta motor con una probada no la da por probada.

Los drivers JDBC corren en Java ${runtime.java}. La app descarga ese entorno la primera vez que hace falta y comprueba su huella; nada de esto ocurre al abrirla. Los de instalación manual no se descargan: el archivo se elige en **Orígenes de datos › Drivers**.

## Módulos de sesión

${[row(["Motor", "Módulo", "Identificadores", "Qué hace"]), row(Array(4).fill("---")), ...engines.map((engine) => row([`\`${engine}\``, `\`datasource/${MODULE[engine] ?? `${engine}.rs`}\``, drivers.filter((driver) => driver.engine === engine).length, CAN[engine] ?? "sin describir"]))].join("\n")}

## Entradas con nivel \`complete\`

${table(complete).join("\n")}

## Entradas con nivel \`basic\`

${table(drivers.filter((driver) => driver.support !== "complete")).join("\n")}

## Licencias de terceros con condiciones propias

${drivers.filter((driver) => driver.license).map((driver) => `- **${driver.name}**: ${driver.license}`).join("\n")}

La app muestra estas condiciones antes de descargar el driver y no lo redistribuye.
`;

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(DOC, "utf8");
  } catch {
    // Reported below.
  }
  if (current !== text) {
    console.error("docs/drivers.md is out of date: run `pnpm docs:drivers`.");
    process.exit(1);
  }
} else {
  writeFileSync(DOC, text);
  console.log(`docs/drivers.md: ${drivers.length} drivers, ${Object.keys(evidence).length - 1} with a real test`);
}
